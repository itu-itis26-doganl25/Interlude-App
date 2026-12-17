package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/golang-jwt/jwt/v5"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
)

// testListener is a Go WebRTC client that joins the room like a browser does.
type testListener struct {
	pc      *webrtc.PeerConnection
	packets atomic.Int64 // RTP audio packets received
	state   chan State   // playback state pushed over the data channel
}

// joinRoom joins room `room` on the server with a valid media token.
func joinRoom(t *testing.T, serverURL string, room int) *testListener {
	t.Helper()
	l, status := joinWith(t, serverURL, room, claimsFor(room))
	if status != http.StatusOK {
		t.Fatalf("POST offer: status %d", status)
	}
	return l
}

// joinWith joins with a token carrying these claims; it returns the HTTP
// status of the offer (the listener is only connected on 200).
func joinWith(t *testing.T, serverURL string, room int, claims jwt.MapClaims) (*testListener, int) {
	t.Helper()
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })

	l := &testListener{pc: pc, state: make(chan State, 16)}
	if _, err := pc.AddTransceiverFromKind(webrtc.RTPCodecTypeAudio,
		webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly}); err != nil {
		t.Fatal(err)
	}
	pc.OnTrack(func(track *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
		if track.Codec().MimeType != webrtc.MimeTypeOpus {
			t.Errorf("codec = %s, want Opus", track.Codec().MimeType)
		}
		for {
			if _, _, err := track.ReadRTP(); err != nil {
				return
			}
			l.packets.Add(1)
		}
	})
	dc, err := pc.CreateDataChannel("state", nil)
	if err != nil {
		t.Fatal(err)
	}
	dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var s State
		if json.Unmarshal(msg.Data, &s) == nil {
			select {
			case l.state <- s:
			default: // test isn't reading; drop
			}
		}
	})

	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	gathered := webrtc.GatheringCompletePromise(pc)
	if err := pc.SetLocalDescription(offer); err != nil {
		t.Fatal(err)
	}
	<-gathered

	body, _ := json.Marshal(pc.LocalDescription())
	req, _ := http.NewRequest(http.MethodPost, fmt.Sprintf("%s/rooms/%d/offer", serverURL, room), bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+sign(t, testSecret, claims))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, res.StatusCode
	}
	var answer webrtc.SessionDescription
	if err := json.NewDecoder(res.Body).Decode(&answer); err != nil {
		t.Fatal(err)
	}
	if err := pc.SetRemoteDescription(answer); err != nil {
		t.Fatal(err)
	}
	return l, http.StatusOK
}

// waitForPackets waits until the listener has received at least n audio packets.
func (l *testListener) waitForPackets(t *testing.T, n int64, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for l.packets.Load() < n {
		if time.Now().After(deadline) {
			t.Fatalf("received %d audio packets, want at least %d", l.packets.Load(), n)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// TestListenersReceiveRoomAudio covers FR-32 (audio over WebRTC, everyone
// follows the host) and FR-33 (a late joiner gets the current audio).
func TestListenersReceiveRoomAudio(t *testing.T) {
	rooms, srv := newTestServer(t)
	room, _ := rooms.Get(1)

	first := joinRoom(t, srv.URL, 1)
	room.Play()
	first.waitForPackets(t, 25, 5*time.Second) // 25 × 20 ms = half a second of audio

	late := joinRoom(t, srv.URL, 1) // joins mid-track
	late.waitForPackets(t, 25, 5*time.Second)

	// The data channel tells listeners the room is playing.
	deadline := time.After(3 * time.Second)
	for playing := false; !playing; {
		select {
		case s := <-late.state:
			playing = s.Playing && s.Position > 0
		case <-deadline:
			t.Fatal("no playing state received over the data channel")
		}
	}

	// Pause stops the audio for everyone.
	room.Pause()
	time.Sleep(200 * time.Millisecond) // let in-flight packets arrive
	a, b := first.packets.Load(), late.packets.Load()
	time.Sleep(400 * time.Millisecond)
	if first.packets.Load() != a || late.packets.Load() != b {
		t.Errorf("audio kept flowing after pause: %d -> %d and %d -> %d packets",
			a, first.packets.Load(), b, late.packets.Load())
	}
}

// TestRoomsStreamSeparately: playing one room sends nothing to another room's listeners.
func TestRoomsStreamSeparately(t *testing.T) {
	rooms, srv := newTestServer(t)
	one, _ := rooms.Get(1)

	inOne := joinRoom(t, srv.URL, 1)
	inTwo := joinRoom(t, srv.URL, 2)
	one.Play()
	inOne.waitForPackets(t, 25, 5*time.Second)
	if n := inTwo.packets.Load(); n != 0 {
		t.Errorf("room 2 listener received %d packets from room 1", n)
	}
}

func newTestServer(t *testing.T) (*Rooms, *httptest.Server) {
	t.Helper()
	rooms, err := NewRooms(testTrack(t, 10*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	go rooms.Run(ctx, 100*time.Millisecond, time.Minute)
	srv := httptest.NewServer(newMux(rooms, &Auth{secret: []byte(testSecret)}))
	t.Cleanup(func() { srv.Close(); cancel(); rooms.CloseAll() })
	return rooms, srv
}
