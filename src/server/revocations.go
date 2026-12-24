package main

import (
	"sync"
	"time"
)

// maxTokenLifetime is the longest a listener's media token can be valid:
// Django's MEDIA_TOKEN_TTL_SECONDS (120 s) plus the clock leeway in auth.go.
const maxTokenLifetime = 2*time.Minute + 5*time.Second

// revocationRetention is how long a removal is remembered. It must be longer
// than maxTokenLifetime: after that, every token issued before the removal
// has expired anyway, so the record can go.
const revocationRetention = 10 * time.Minute

// Revocations remembers which users the host removed from which rooms
// (WBS-10.5), so media tokens issued to them before the removal are refused.
// It is shared by all rooms and outlives a room that closes while empty.
type Revocations struct {
	mu      sync.Mutex
	removed map[revocationKey]time.Time
}

type revocationKey struct {
	room int
	user string
}

func newRevocations() *Revocations {
	return &Revocations{removed: map[revocationKey]time.Time{}}
}

// Revoke records that `user` was removed from `room` at `at`.
func (rv *Revocations) Revoke(room int, user string, at time.Time) {
	rv.mu.Lock()
	defer rv.mu.Unlock()
	rv.removed[revocationKey{room, user}] = at
}

// Revoked reports whether this token was issued before its user was removed
// from the room. Token times are whole seconds, so a token from the same
// second counts as old.
func (rv *Revocations) Revoked(room int, who *Claims) bool {
	if who.Subject == "" {
		return false // -dev mode
	}
	rv.mu.Lock()
	at, ok := rv.removed[revocationKey{room, who.Subject}]
	rv.mu.Unlock()
	if !ok {
		return false
	}
	return who.IssuedAt == nil || !who.IssuedAt.After(at.Truncate(time.Second))
}

// prune forgets removals older than revocationRetention.
func (rv *Revocations) prune(now time.Time) {
	rv.mu.Lock()
	defer rv.mu.Unlock()
	for key, at := range rv.removed {
		if now.Sub(at) > revocationRetention {
			delete(rv.removed, key)
		}
	}
}
