package main

// Host control from Django (WBS-11.2, FR-34). Written before the code.
//
// Django checks who the host is and which song may be played, then sends the
// command here with a short-lived token whose role is "control". Listener
// tokens (what browsers and phones hold) can no longer control playback.

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// djangoControlToken was signed by PyJWT the way apps/rooms/media.py signs
// control tokens (room 3, expires in 2100).
const djangoControlToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJkamFuZ28iLCJyb2xlIjoiY29udHJvbCIsInJvb20iOjMsImF1ZCI6ImludGVybHVkZS1tZWRpYSIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.besE_XLhP3EzHHr3yfC__51akJQKbChhtRF3spqgotU"

func controlClaimsFor(room int) jwt.MapClaims {
	c := claimsFor(room)
	c["sub"], c["role"] = "django", "control"
	delete(c, "name")
	return c
}

// control POSTs a command to the room's control endpoint and decodes the reply.
func control(t *testing.T, serverURL string, room int, token string, cmd any) (int, State) {
	t.Helper()
	body, _ := json.Marshal(cmd)
	req, _ := http.NewRequest("POST", serverURL+"/rooms/"+itoa(room)+"/control", bytes.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var s State
	if res.StatusCode == http.StatusOK {
		if err := json.NewDecoder(res.Body).Decode(&s); err != nil {
			t.Fatal(err)
		}
	}
	return res.StatusCode, s
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

// serveTrack serves a generated tone over HTTP, like a stream URL from Django.
func serveTrack(t *testing.T, length time.Duration) string {
	t.Helper()
	path := testTrack(t, length)
	files := httptest.NewServer(http.FileServer(http.Dir(filepath.Dir(path))))
	t.Cleanup(files.Close)
	return files.URL + "/" + filepath.Base(path)
}

// emptyServer is a media server whose rooms start with nothing loaded (production).
func emptyServer(t *testing.T, auth *Auth) *httptest.Server {
	t.Helper()
	rooms := &Rooms{rooms: map[int]*roomEntry{}}
	ctx, cancel := context.WithCancel(context.Background())
	go rooms.Run(ctx, 100*time.Millisecond, time.Minute) // pushes state over the data channel
	srv := httptest.NewServer(newMux(rooms, auth))
	t.Cleanup(func() { srv.Close(); cancel(); rooms.CloseAll() })
	return srv
}

var withSecret = &Auth{secret: []byte(testSecret)}

func TestVerifyAcceptsDjangoControlToken(t *testing.T) {
	who, err := withSecret.Verify(djangoControlToken)
	if err != nil {
		t.Fatal(err)
	}
	if who.Room != 3 || who.Role != "control" {
		t.Errorf("claims = room %d role %q, want room 3 role control", who.Room, who.Role)
	}
}

// These checks run before any audio is touched, so they need no ffmpeg.
func TestControlNeedsAControlTokenForThatRoom(t *testing.T) {
	srv := emptyServer(t, withSecret)
	pause := map[string]any{"action": "pause"}

	tests := []struct {
		name  string
		token string
		want  int
	}{
		{"no token", "", http.StatusUnauthorized},
		{"listener token (a browser)", sign(t, testSecret, claimsFor(1)), http.StatusForbidden},
		{"control token for another room", sign(t, testSecret, controlClaimsFor(2)), http.StatusForbidden},
		{"other role", sign(t, testSecret, func() jwt.MapClaims {
			c := controlClaimsFor(1)
			c["role"] = "host"
			return c
		}()), http.StatusForbidden},
		{"control token", sign(t, testSecret, controlClaimsFor(1)), http.StatusOK},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got, _ := control(t, srv.URL, 1, tt.token, pause); got != tt.want {
				t.Errorf("status %d, want %d", got, tt.want)
			}
		})
	}
}

func TestDevModeAllowsControlWithoutToken(t *testing.T) {
	srv := emptyServer(t, &Auth{})
	if got, _ := control(t, srv.URL, 1, "", map[string]any{"action": "pause"}); got != http.StatusOK {
		t.Errorf("status %d, want 200", got)
	}
}

func TestBadCommands(t *testing.T) {
	srv := emptyServer(t, withSecret)
	token := sign(t, testSecret, controlClaimsFor(1))

	tests := []struct {
		name string
		cmd  any
		want int
	}{
		{"not JSON", "play", http.StatusBadRequest},
		{"unknown action", map[string]any{"action": "dance"}, http.StatusBadRequest},
		{"load without url", map[string]any{"action": "load", "song": map[string]any{"id": 1}}, http.StatusBadRequest},
		{"load with a non-http url", map[string]any{"action": "load", "url": "/etc/passwd"}, http.StatusBadRequest},
		{"play with nothing loaded", map[string]any{"action": "play"}, http.StatusConflict},
		{"seek with nothing loaded", map[string]any{"action": "seek", "position": 3}, http.StatusConflict},
		{"pause with nothing loaded is harmless", map[string]any{"action": "pause"}, http.StatusOK},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got, _ := control(t, srv.URL, 1, token, tt.cmd); got != tt.want {
				t.Errorf("status %d, want %d", got, tt.want)
			}
		})
	}
}

func TestEmptyRoomReportsNoSong(t *testing.T) {
	srv := emptyServer(t, withSecret)
	_, s := control(t, srv.URL, 1, sign(t, testSecret, controlClaimsFor(1)), map[string]any{"action": "pause"})
	if s.Song != nil || s.Playing {
		t.Errorf("state = song %v playing %v, want nothing loaded", s.Song, s.Playing)
	}
}

// TestLoadStreamsTheRoomsSong: the host's song reaches listeners, and the
// data channel says which song it is.
func TestLoadStreamsTheRoomsSong(t *testing.T) {
	url := serveTrack(t, 10*time.Second)
	srv := emptyServer(t, withSecret)
	listener := joinRoom(t, srv.URL, 1)

	status, s := control(t, srv.URL, 1, sign(t, testSecret, controlClaimsFor(1)), map[string]any{
		"action": "load", "url": url, "song": map[string]any{"id": 3, "title": "Night Shift"},
		"duration": 10, "play": true,
	})
	if status != http.StatusOK {
		t.Fatalf("load: status %d", status)
	}
	if !s.Playing || s.Song == nil || s.Song.ID != 3 || s.Song.Title != "Night Shift" {
		t.Errorf("state after load = %+v", s)
	}
	listener.waitForPackets(t, 25, 5*time.Second)

	deadline := time.After(3 * time.Second)
	for {
		select {
		case got := <-listener.state:
			if got.Song != nil && got.Song.ID == 3 && got.Playing {
				return
			}
		case <-deadline:
			t.Fatal("data channel never reported song 3 playing")
		}
	}
}

func TestLoadWithoutPlayWaits(t *testing.T) {
	url := serveTrack(t, 5*time.Second)
	srv := emptyServer(t, withSecret)
	_, s := control(t, srv.URL, 1, sign(t, testSecret, controlClaimsFor(1)), map[string]any{
		"action": "load", "url": url, "song": map[string]any{"id": 3, "title": "x"}, "duration": 5,
	})
	if s.Playing || s.Position != 0 || s.Song == nil {
		t.Errorf("state = %+v, want loaded but paused at 0", s)
	}
}

func TestUnknownDurationIsMeasured(t *testing.T) {
	url := serveTrack(t, 4*time.Second)
	srv := emptyServer(t, withSecret)
	_, s := control(t, srv.URL, 1, sign(t, testSecret, controlClaimsFor(1)), map[string]any{
		"action": "load", "url": url, "song": map[string]any{"id": 3, "title": "x"}, "duration": 0,
	})
	if s.Duration < 3.5 || s.Duration > 4.5 {
		t.Errorf("duration = %.2f s, want about 4", s.Duration)
	}
}

// TestLoadReplacesTheSong: loading another song starts it from the beginning.
func TestLoadReplacesTheSong(t *testing.T) {
	first, second := serveTrack(t, 10*time.Second), serveTrack(t, 10*time.Second)
	srv := emptyServer(t, withSecret)
	token := sign(t, testSecret, controlClaimsFor(1))

	control(t, srv.URL, 1, token, map[string]any{
		"action": "load", "url": first, "song": map[string]any{"id": 1, "title": "a"}, "duration": 10, "play": true,
	})
	time.Sleep(700 * time.Millisecond)
	_, s := control(t, srv.URL, 1, token, map[string]any{
		"action": "load", "url": second, "song": map[string]any{"id": 2, "title": "b"}, "duration": 10,
	})
	if s.Song == nil || s.Song.ID != 2 || s.Playing || s.Position != 0 {
		t.Errorf("state = %+v, want song 2 paused at 0", s)
	}
}

// TestPlayWithFreshURLResumesWhereItPaused: Django sends a new stream URL with
// every play and seek (old ones expire); the position is kept.
func TestPlayWithFreshURLResumesWhereItPaused(t *testing.T) {
	first, fresh := serveTrack(t, 10*time.Second), serveTrack(t, 10*time.Second)
	srv := emptyServer(t, withSecret)
	token := sign(t, testSecret, controlClaimsFor(1))

	control(t, srv.URL, 1, token, map[string]any{
		"action": "load", "url": first, "song": map[string]any{"id": 1, "title": "a"}, "duration": 10, "play": true,
	})
	time.Sleep(800 * time.Millisecond)
	_, paused := control(t, srv.URL, 1, token, map[string]any{"action": "pause"})
	if paused.Position < 0.5 {
		t.Fatalf("paused at %.2f s, want at least 0.5", paused.Position)
	}

	status, s := control(t, srv.URL, 1, token, map[string]any{"action": "play", "url": fresh})
	if status != http.StatusOK || !s.Playing {
		t.Fatalf("play: status %d, state %+v", status, s)
	}
	if s.Position < paused.Position-0.05 {
		t.Errorf("resumed at %.2f s, want from %.2f s", s.Position, paused.Position)
	}
}

func TestSeekWithFreshURL(t *testing.T) {
	first, fresh := serveTrack(t, 10*time.Second), serveTrack(t, 10*time.Second)
	srv := emptyServer(t, withSecret)
	token := sign(t, testSecret, controlClaimsFor(1))
	control(t, srv.URL, 1, token, map[string]any{
		"action": "load", "url": first, "song": map[string]any{"id": 1, "title": "a"}, "duration": 10, "play": true,
	})
	status, s := control(t, srv.URL, 1, token, map[string]any{"action": "seek", "position": 6, "url": fresh})
	if status != http.StatusOK || s.Position < 6 || s.Position > 6.5 {
		t.Errorf("seek: status %d, position %.2f, want about 6", status, s.Position)
	}
}
