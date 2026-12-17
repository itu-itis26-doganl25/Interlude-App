package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/pion/interceptor"
	"github.com/pion/webrtc/v4"
)

// Opus at 48 kHz stereo. stereo=1 tells the browser to decode in stereo
// instead of folding the music down to mono (the default for voice calls).
var opusCodec = webrtc.RTPCodecCapability{
	MimeType:    webrtc.MimeTypeOpus,
	ClockRate:   48000,
	Channels:    2,
	SDPFmtpLine: "minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1",
}

var iceServers = []webrtc.ICEServer{{URLs: []string{defaultSTUNURL}}}

// Drift alignment: every listener buffers up to the same total delay (the room
// target), so fast listeners wait for the slowest one.
const (
	targetMarginMs = 20  // headroom above the slowest listener's need
	targetMaxMs    = 500 // never delay anyone more than this (NFR-09 budget)
	targetBandMs   = 30  // ignore small drops, to avoid constant retuning
	targetStepMs   = 25  // lower the target by at most this per broadcast (50 ms/s)
)

// Room is one listening room: a single audio track shared by every listener,
// plus the playback state the host controls. Rooms (rooms.go) keeps one per room id.
type Room struct {
	api      *webrtc.API
	track    *webrtc.TrackLocalStaticSample // encoded once, sent to every listener
	source   string                         // what ffmpeg reads: a stream URL from Django, or a file in -dev mode
	duration time.Duration                  // of the source
	song     *Song                          // the room's song as Django described it; nil in -dev mode

	control sync.Mutex // serializes play/pause/seek so they never overlap

	mu       sync.Mutex // guards everything below
	playing  bool
	position time.Duration      // how far into the track the server has sent
	stop     context.CancelFunc // stops the running stream
	done     chan struct{}      // closed when the running stream has exited
	peers    map[*Peer]struct{}
	id       int          // Django room id
	revoked  *Revocations // users removed by the host (WBS-10.5), shared by all rooms
	nextID   int
	targetMs float64 // shared delay every listener aligns to; 0 until someone reports
}

// Peer is one connected listener.
type Peer struct {
	id      int
	name    string // username from the media token
	user    string // user id (the token's sub); empty in -dev mode
	pc      *webrtc.PeerConnection
	dc      *webrtc.DataChannel // set once the listener's data channel opens
	delayMs *float64            // how far behind the server this listener hears now
	needMs  *float64            // the smallest delay it could manage by itself
}

// Song identifies the room's current song (Django's id and title).
type Song struct {
	ID    int    `json:"id"`
	Title string `json:"title"`
}

// NewRoom opens a room streaming trackPath, or with nothing loaded if it is "".
func NewRoom(trackPath string) (*Room, error) {
	if trackPath == "" {
		return newRoom("", 0)
	}
	duration, err := probeDuration(trackPath)
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", trackPath, err)
	}
	return newRoom(trackPath, duration)
}

func newRoom(trackPath string, duration time.Duration) (*Room, error) {
	// Register only our stereo Opus codec, plus Pion's default interceptors
	// (RTCP reports, NACK) so the browser gets the usual feedback.
	media := &webrtc.MediaEngine{}
	if err := media.RegisterCodec(
		webrtc.RTPCodecParameters{RTPCodecCapability: opusCodec, PayloadType: 111},
		webrtc.RTPCodecTypeAudio,
	); err != nil {
		return nil, err
	}
	registry := &interceptor.Registry{}
	if err := webrtc.RegisterDefaultInterceptors(media, registry); err != nil {
		return nil, err
	}

	track, err := webrtc.NewTrackLocalStaticSample(opusCodec, "audio", "interlude-room")
	if err != nil {
		return nil, err
	}

	return &Room{
		api: webrtc.NewAPI(
			webrtc.WithMediaEngine(media),
			webrtc.WithInterceptorRegistry(registry),
			webrtc.WithSettingEngine(mediaSettingEngine),
		),
		track:    track,
		source:   trackPath,
		duration: duration,
		peers:    map[*Peer]struct{}{},
		revoked:  newRevocations(),
	}, nil
}

// HandleOffer is the WebRTC handshake: the browser POSTs its offer, we attach
// the shared room track to a new peer connection and reply with our answer.
// `who` is the listener, from their media token.
func (r *Room) HandleOffer(w http.ResponseWriter, req *http.Request, who *Claims) {
	var offer webrtc.SessionDescription
	if err := json.NewDecoder(req.Body).Decode(&offer); err != nil {
		http.Error(w, "invalid offer", http.StatusBadRequest)
		return
	}
	answer, err := r.addPeer(offer, who)
	if errors.Is(err, errRemoved) {
		http.Error(w, "removed from this room", http.StatusForbidden)
		return
	}
	if err != nil {
		log.Printf("offer failed: %v", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, answer)
}

// errRemoved: the host removed this user, and their token is from before that.
var errRemoved = errors.New("removed from this room")

func (r *Room) addPeer(offer webrtc.SessionDescription, who *Claims) (*webrtc.SessionDescription, error) {
	if r.revoked.Revoked(r.id, who) {
		return nil, errRemoved // refuse early, before any WebRTC work
	}
	pc, err := r.api.NewPeerConnection(webrtc.Configuration{ICEServers: iceServers})
	if err != nil {
		return nil, err
	}

	sender, err := pc.AddTrack(r.track)
	if err != nil {
		pc.Close()
		return nil, err
	}
	// Pion needs incoming RTCP (receiver reports) to be read, or it backs up.
	go func() {
		buf := make([]byte, 1500)
		for {
			if _, _, err := sender.Read(buf); err != nil {
				return
			}
		}
	}()

	// Check again while holding the lock Remove holds: a removal that happened
	// since the first check either sees this peer (and closes it) or this
	// check sees the removal. Nobody slips in between.
	r.mu.Lock()
	if r.revoked.Revoked(r.id, who) {
		r.mu.Unlock()
		pc.Close()
		return nil, errRemoved
	}
	r.nextID++
	p := &Peer{id: r.nextID, name: who.Name, user: who.Subject, pc: pc}
	r.peers[p] = struct{}{}
	r.mu.Unlock()

	// The browser opens a data channel; we push playback state over it and it
	// sends back its measured delay.
	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		dc.OnOpen(func() {
			r.mu.Lock()
			p.dc = dc
			r.mu.Unlock()
		})
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			var report struct {
				DelayMs *float64 `json:"delayMs"`
				NeedMs  *float64 `json:"needMs"` // null while the listener warms up
			}
			if json.Unmarshal(msg.Data, &report) == nil {
				r.mu.Lock()
				p.delayMs, p.needMs = report.DelayMs, report.NeedMs
				r.mu.Unlock()
			}
		})
	})

	pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		log.Printf("listener %d (%s): %s", p.id, p.name, s)
		if s == webrtc.PeerConnectionStateFailed || s == webrtc.PeerConnectionStateClosed {
			r.removePeer(p)
		}
	})

	if err := pc.SetRemoteDescription(offer); err != nil {
		r.removePeer(p)
		return nil, err
	}
	answer, err := pc.CreateAnswer(nil)
	if err != nil {
		r.removePeer(p)
		return nil, err
	}
	// Wait until all our network candidates are in the answer, so one
	// request/response is enough (no trickle ICE needed for the spike).
	gathered := webrtc.GatheringCompletePromise(pc)
	if err := pc.SetLocalDescription(answer); err != nil {
		r.removePeer(p)
		return nil, err
	}
	<-gathered
	return pc.LocalDescription(), nil
}

func (r *Room) removePeer(p *Peer) {
	r.mu.Lock()
	_, present := r.peers[p]
	delete(r.peers, p)
	r.mu.Unlock()
	if present {
		go p.pc.Close() // closing inside a Pion callback can deadlock, so do it separately
	}
}

// Remove disconnects every listener of this user and refuses the media tokens
// they were given until now (WBS-10.5: the host kicked or banned them). A token
// issued later, after a kicked user joined again, still works. Recording the
// removal and collecting the peers happen under r.mu, like adding a peer.
func (r *Room) Remove(user string) {
	r.mu.Lock()
	r.revoked.Revoke(r.id, user, time.Now())
	var gone []*Peer
	for p := range r.peers {
		if p.user == user {
			gone = append(gone, p)
		}
	}
	r.mu.Unlock()
	for _, p := range gone {
		r.removePeer(p)
	}
}

// HandleControl applies a host command: {"action": "play" | "pause" | "seek", "position": seconds}.
// HandleControl runs a playback command from Django (or the -dev host page).
// Commands that open the audio may carry a fresh stream URL, because Django's
// stream URLs expire.
func (r *Room) HandleControl(w http.ResponseWriter, req *http.Request) {
	var cmd struct {
		Action   string  `json:"action"`
		Position float64 `json:"position"` // seconds, for seek
		URL      string  `json:"url"`      // stream URL: required for load, optional for play/seek
		Song     *Song   `json:"song"`     // load
		Duration float64 `json:"duration"` // load: seconds, 0 if unknown
		Play     bool    `json:"play"`     // load: start right away
		User     string  `json:"user"`     // remove: the user id to disconnect
	}
	if err := json.NewDecoder(req.Body).Decode(&cmd); err != nil {
		http.Error(w, "invalid command", http.StatusBadRequest)
		return
	}
	if cmd.URL != "" && !isHTTP(cmd.URL) {
		http.Error(w, "url must be http(s)", http.StatusBadRequest)
		return
	}
	switch cmd.Action {
	case "load":
		if cmd.URL == "" {
			http.Error(w, "load needs a url", http.StatusBadRequest)
			return
		}
		duration := time.Duration(cmd.Duration * float64(time.Second))
		if err := r.Load(cmd.URL, duration, cmd.Song, cmd.Play); err != nil {
			log.Printf("load: %v", err)
			http.Error(w, "could not open the song", http.StatusBadGateway)
			return
		}
	case "play", "seek":
		if !r.loaded() {
			http.Error(w, "nothing loaded", http.StatusConflict)
			return
		}
		if cmd.URL != "" {
			r.setSource(cmd.URL)
		}
		if cmd.Action == "play" {
			r.Play() //nolint:errcheck // loaded() was checked above
		} else {
			r.Seek(time.Duration(cmd.Position * float64(time.Second)))
		}
	case "pause":
		r.Pause()
	case "remove":
		if cmd.User == "" {
			http.Error(w, "remove needs a user", http.StatusBadRequest)
			return
		}
		r.Remove(cmd.User)
	default:
		http.Error(w, "unknown action", http.StatusBadRequest)
		return
	}
	log.Printf("control: %s", cmd.Action)
	writeJSON(w, r.State())
}

func isHTTP(s string) bool {
	return strings.HasPrefix(s, "https://") || strings.HasPrefix(s, "http://")
}

// trackName is shown to listeners: the song title, or the file name in -dev
// mode. Never the stream URL, which carries a signature. Caller holds r.mu.
func (r *Room) trackName() string {
	switch {
	case r.song != nil:
		return r.song.Title
	case r.source == "" || isHTTP(r.source):
		return ""
	default:
		return filepath.Base(r.source)
	}
}

type ListenerInfo struct {
	ID      int      `json:"id"`
	Name    string   `json:"name"`
	State   string   `json:"state"`
	DelayMs *float64 `json:"delayMs"`
	NeedMs  *float64 `json:"needMs"`
}

type State struct {
	Playing    bool           `json:"playing"`
	Position   float64        `json:"position"` // seconds
	Duration   float64        `json:"duration"` // seconds
	Track      string         `json:"track"`
	Song       *Song          `json:"song"` // null until Django loads a song (and in -dev mode)
	Listeners  []ListenerInfo `json:"listeners"`
	MaxDriftMs *float64       `json:"maxDriftMs"` // spread between the slowest and fastest listener
	TargetMs   float64        `json:"targetMs"`   // delay every listener aligns to
}

func (r *Room) State() State {
	r.mu.Lock()
	defer r.mu.Unlock()
	s := State{
		Playing:   r.playing,
		Position:  r.position.Seconds(),
		Duration:  r.duration.Seconds(),
		Track:     r.trackName(),
		Song:      r.song,
		Listeners: []ListenerInfo{},
		TargetMs:  r.targetMs,
	}
	var lo, hi float64
	measured := 0
	for p := range r.peers {
		s.Listeners = append(s.Listeners, ListenerInfo{
			ID: p.id, Name: p.name, State: p.pc.ConnectionState().String(), DelayMs: p.delayMs, NeedMs: p.needMs,
		})
		if p.delayMs != nil {
			if measured == 0 || *p.delayMs < lo {
				lo = *p.delayMs
			}
			if measured == 0 || *p.delayMs > hi {
				hi = *p.delayMs
			}
			measured++
		}
	}
	if measured >= 2 {
		drift := hi - lo
		s.MaxDriftMs = &drift
	}
	return s
}

// Broadcast retunes the shared delay and pushes the room state to every
// listener's data channel. Rooms.Run calls it twice a second.
func (r *Room) Broadcast() {
	r.updateTarget()
	msg, _ := json.Marshal(r.State())
	r.mu.Lock()
	var channels []*webrtc.DataChannel
	for p := range r.peers {
		if p.dc != nil {
			channels = append(channels, p.dc)
		}
	}
	r.mu.Unlock()
	for _, dc := range channels {
		_ = dc.SendText(string(msg)) // a closed channel just fails; the peer is removed separately
	}
}

// Close stops the stream and disconnects everyone.
func (r *Room) Close() {
	r.Pause()
	r.mu.Lock()
	peers := r.peers
	r.peers = map[*Peer]struct{}{}
	r.mu.Unlock()
	for p := range peers {
		if p.pc != nil {
			go p.pc.Close()
		}
	}
}

func (r *Room) listenerCount() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.peers)
}

// updateTarget sets the room's shared delay from the slowest listener's need.
// It rises at once (so nobody runs out of buffered audio) and falls slowly.
func (r *Room) updateTarget() {
	r.mu.Lock()
	defer r.mu.Unlock()
	var slowest float64
	reported := false
	for p := range r.peers {
		if p.needMs != nil {
			slowest = max(slowest, *p.needMs)
			reported = true
		}
	}
	if !reported {
		r.targetMs = 0
		return
	}
	want := min(slowest+targetMarginMs, targetMaxMs)
	switch {
	case want > r.targetMs:
		r.targetMs = want
	case want < r.targetMs-targetBandMs:
		r.targetMs -= targetStepMs
	}
}

func probeDuration(path string) (time.Duration, error) {
	out, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1", path).Output()
	if err != nil {
		return 0, err
	}
	secs, err := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if err != nil {
		return 0, err
	}
	return time.Duration(secs * float64(time.Second)), nil
}
