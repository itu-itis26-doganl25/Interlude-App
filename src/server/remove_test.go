package main

// Removing a listener (WBS-10.5, FR-62). Written before the code.
//
// When the host kicks or bans someone, Django sends {"action": "remove",
// "user": "<id>"}. Their audio connections close at once, and media tokens
// issued to them before the removal stop working, so a kicked or banned user
// cannot keep listening with a token they already had. A token issued after
// the removal (a kicked user who joined again) works.

import (
	"net/http"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func claimsAs(room int, user, name string, issued time.Time) jwt.MapClaims {
	c := claimsFor(room)
	c["sub"], c["name"] = user, name
	c["iat"], c["exp"] = issued.Unix(), issued.Add(2*time.Minute).Unix()
	return c
}

func controlToken(t *testing.T, room int) string {
	return sign(t, testSecret, controlClaimsFor(room))
}

func listenerNames(r *Room) map[string]bool {
	names := map[string]bool{}
	for _, l := range r.State().Listeners {
		names[l.Name] = true
	}
	return names
}

func TestRemoveDisconnectsOnlyThatUser(t *testing.T) {
	rooms, srv := newTestServer(t)
	room, _ := rooms.Get(1)
	now := time.Now().Add(-2 * time.Second)

	kicked, status := joinWith(t, srv.URL, 1, claimsAs(1, "7", "ayse", now))
	if status != http.StatusOK {
		t.Fatalf("join: %d", status)
	}
	stays, _ := joinWith(t, srv.URL, 1, claimsAs(1, "8", "mert", now))
	room.Play()
	kicked.waitForPackets(t, 10, 5*time.Second)
	stays.waitForPackets(t, 10, 5*time.Second)

	code, _ := control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove", "user": "7"})
	if code != http.StatusOK {
		t.Fatalf("remove: status %d", code)
	}

	deadline := time.Now().Add(3 * time.Second)
	for listenerNames(room)["ayse"] {
		if time.Now().After(deadline) {
			t.Fatal("the removed listener is still connected")
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !listenerNames(room)["mert"] {
		t.Error("the other listener was disconnected too")
	}
	before := stays.packets.Load()
	stays.waitForPackets(t, before+10, 3*time.Second)
}

func TestRemovedUsersOlderTokenIsRefused(t *testing.T) {
	_, srv := newTestServer(t)
	issued := time.Now().Add(-5 * time.Second) // before the removal

	control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove", "user": "7"})
	if _, status := joinWith(t, srv.URL, 1, claimsAs(1, "7", "ayse", issued)); status != http.StatusForbidden {
		t.Errorf("old token after removal: status %d, want 403", status)
	}
	// Someone else's token is not affected.
	if _, status := joinWith(t, srv.URL, 1, claimsAs(1, "8", "mert", issued)); status != http.StatusOK {
		t.Errorf("other user: status %d, want 200", status)
	}
}

func TestTokenIssuedAfterRemovalWorks(t *testing.T) {
	_, srv := newTestServer(t)

	control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove", "user": "7"})
	later := time.Now().Add(2 * time.Second) // a kicked user who joined again
	if _, status := joinWith(t, srv.URL, 1, claimsAs(1, "7", "ayse", later)); status != http.StatusOK {
		t.Errorf("new token: status %d, want 200", status)
	}
}

func TestRemovalIsPerRoom(t *testing.T) {
	_, srv := newTestServer(t)
	issued := time.Now().Add(-5 * time.Second)

	control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove", "user": "7"})
	if _, status := joinWith(t, srv.URL, 2, claimsAs(2, "7", "ayse", issued)); status != http.StatusOK {
		t.Errorf("other room: status %d, want 200", status)
	}
}

func TestRemoveNeedsAUser(t *testing.T) {
	_, srv := newTestServer(t)
	code, _ := control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove"})
	if code != http.StatusBadRequest {
		t.Errorf("status %d, want 400", code)
	}
}

func TestListenersCannotRemoveOthers(t *testing.T) {
	_, srv := newTestServer(t)
	listener := sign(t, testSecret, claimsFor(1))
	code, _ := control(t, srv.URL, 1, listener, map[string]any{"action": "remove", "user": "8"})
	if code != http.StatusForbidden {
		t.Errorf("status %d, want 403", code)
	}
}

// Review on #156: revocation must be atomic with joining, outlive an empty
// room, and last until the tokens it covers have expired.

func TestRevocationOutlivesAnEmptyRoom(t *testing.T) {
	rooms, srv := newTestServer(t)
	issued := time.Now().Add(-5 * time.Second)

	control(t, srv.URL, 1, controlToken(t, 1), map[string]any{"action": "remove", "user": "7"})
	rooms.reap(time.Now().Add(2*time.Minute), time.Minute) // nobody listening: room 1 closes
	if _, status := joinWith(t, srv.URL, 1, claimsAs(1, "7", "ayse", issued)); status != http.StatusForbidden {
		t.Errorf("old token after the room reopened: status %d, want 403", status)
	}
}

func TestRevocationsAreKeptUntilTheTokensExpire(t *testing.T) {
	rev := newRevocations()
	removed := time.Now()
	old := &Claims{Room: 1}
	old.Subject = "7"
	old.IssuedAt = jwt.NewNumericDate(removed.Add(-time.Second))

	rev.Revoke(1, "7", removed)
	rev.prune(removed.Add(maxTokenLifetime))
	if !rev.Revoked(1, old) {
		t.Error("revocation dropped while the token could still be valid")
	}
	rev.prune(removed.Add(revocationRetention + time.Second))
	if rev.Revoked(1, old) {
		t.Error("revocation kept after every token it covers has expired")
	}
}

func TestRemoveAndJoinCannotInterleave(t *testing.T) {
	rooms, srv := newTestServer(t)
	room, _ := rooms.Get(1)
	issued := time.Now().Add(-5 * time.Second)

	// Joins with a token from before the removal race the removal itself.
	// Whatever the order, nobody may end up connected with that old token.
	done := make(chan struct{})
	for range 6 {
		go func() {
			defer func() { done <- struct{}{} }()
			joinWith(t, srv.URL, 1, claimsAs(1, "7", "ayse", issued))
		}()
	}
	time.Sleep(5 * time.Millisecond)
	room.Remove("7")
	for range 6 {
		<-done
	}
	if listenerNames(room)["ayse"] {
		t.Error("a join with a revoked token slipped in during the removal")
	}
}
