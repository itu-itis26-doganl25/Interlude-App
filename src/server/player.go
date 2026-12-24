package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"time"

	"github.com/pion/webrtc/v4/pkg/media"
	"github.com/pion/webrtc/v4/pkg/media/oggreader"
)

var errNothingLoaded = errors.New("nothing loaded")

// Load replaces the room's song and rewinds to the start. A zero duration is
// measured with ffprobe. With play, it starts streaming right away.
func (r *Room) Load(src string, duration time.Duration, song *Song, play bool) error {
	if duration <= 0 {
		d, err := probeDuration(src)
		if err != nil {
			return fmt.Errorf("measuring song: %w", err)
		}
		duration = d
	}
	r.control.Lock()
	defer r.control.Unlock()
	r.stopStream()

	r.mu.Lock()
	defer r.mu.Unlock()
	r.source, r.duration, r.song, r.position = src, duration, song, 0
	if play {
		r.startLocked(0)
	}
	return nil
}

// setSource swaps in a fresh URL for the same song; the next stream uses it.
func (r *Room) setSource(src string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.source = src
}

func (r *Room) loaded() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.source != ""
}

// Play starts streaming from the current position. Does nothing if already playing.
func (r *Room) Play() error {
	r.control.Lock()
	defer r.control.Unlock()

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.source == "" {
		return errNothingLoaded
	}
	if !r.playing {
		r.startLocked(r.position)
	}
	return nil
}

// Pause stops the stream and keeps the position.
func (r *Room) Pause() {
	r.control.Lock()
	defer r.control.Unlock()
	r.stopStream()
}

// Seek moves to a new position; playback continues if it was playing.
func (r *Room) Seek(to time.Duration) {
	r.control.Lock()
	defer r.control.Unlock()

	to = max(0, min(to, r.duration))
	wasPlaying := r.stopStream()

	r.mu.Lock()
	defer r.mu.Unlock()
	r.position = to
	if wasPlaying {
		r.startLocked(to)
	}
}

// stopStream stops the running stream and waits for it to exit.
// Returns whether something was playing. Caller holds r.control.
func (r *Room) stopStream() bool {
	r.mu.Lock()
	if !r.playing {
		r.mu.Unlock()
		return false
	}
	r.playing = false
	stop, done := r.stop, r.done
	r.mu.Unlock()

	stop() // kills ffmpeg
	<-done // the stream goroutine updates r.position, so wait without holding r.mu
	return true
}

// startLocked launches the stream goroutine. Caller holds r.mu.
func (r *Room) startLocked(from time.Duration) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	r.playing, r.stop, r.done = true, cancel, done
	src := r.source
	go func() {
		defer close(done)
		r.stream(ctx, src, from)
	}()
}

// stream runs ffmpeg to turn src into 20 ms Opus frames starting at `from`,
// and writes them to the shared track in real time.
func (r *Room) stream(ctx context.Context, src string, from time.Duration) {
	args := []string{"-hide_banner", "-loglevel", "error"}
	if isHTTP(src) {
		// Ride out short network hiccups while reading a stream URL.
		args = append(args, "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "2")
	}
	args = append(args, "-ss", fmt.Sprintf("%.3f", from.Seconds()), "-i", src)
	cmd := exec.CommandContext(ctx, "ffmpeg", append(args,
		"-vn", "-ac", "2", "-ar", "48000",
		"-c:a", "libopus", "-b:a", "128k", "-application", "audio", "-frame_duration", "20",
		"-page_duration", "20000", // one Opus frame per Ogg page
		"-f", "ogg", "pipe:1")...)
	cmd.Stderr = os.Stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		log.Printf("ffmpeg: %v", err)
		return
	}
	if err := cmd.Start(); err != nil {
		log.Printf("ffmpeg: %v", err)
		return
	}
	defer cmd.Wait() //nolint:errcheck // exit status after a kill is expected

	ogg, _, err := oggreader.NewWith(stdout) // also reads the OpusHead header page
	if err != nil {
		log.Printf("reading ffmpeg output: %v", err)
		return
	}

	start := time.Now()
	var sent time.Duration // audio sent so far
	var lastGranule uint64 // Ogg granule = samples so far, at 48 kHz

	for {
		page, header, err := ogg.ParseNextPage()
		if err != nil {
			break // end of track, or ffmpeg was killed by Pause/Seek
		}
		if bytes.HasPrefix(page, []byte("OpusTags")) {
			continue // metadata page, not audio
		}
		frame := time.Duration(header.GranulePosition-lastGranule) * time.Second / 48000
		lastGranule = header.GranulePosition

		// Pace by the wall clock: never send audio earlier than it should play.
		if wait := time.Until(start.Add(sent)); wait > 0 {
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
		}
		if err := r.track.WriteSample(media.Sample{Data: page, Duration: frame}); err != nil {
			log.Printf("write sample: %v", err)
		}
		sent += frame

		r.mu.Lock()
		r.position = from + sent
		r.mu.Unlock()
	}

	if ctx.Err() == nil { // reached the end on its own, not stopped by the host
		log.Printf("track finished")
		r.mu.Lock()
		r.playing = false
		r.position = 0
		r.mu.Unlock()
	}
}
