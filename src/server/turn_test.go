// Owner: B (Lara Doğan). TURN credential tests (WBS-11.2).

package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"testing"
	"time"
)

func TestTURNCredentials(t *testing.T) {
	now := time.Unix(1700000000, 0)
	secret := "test-secret"

	username, password := generateTURNCredentials(
		secret, "listener", now,
	)

	if username != "1700003600:listener" {
		t.Fatalf("unexpected username: %s", username)
	}

	mac := hmac.New(sha1.New, []byte(secret))
	mac.Write([]byte(username))
	expected := base64.StdEncoding.EncodeToString(mac.Sum(nil))

	if password != expected {
		t.Fatal("incorrect TURN credential")
	}
}

func TestTURNCredentialsDifferentUsers(t *testing.T) {
	now := time.Unix(1700000000, 0)

	_, first := generateTURNCredentials("test-secret", "user1", now)
	_, second := generateTURNCredentials("test-secret", "user2", now)

	if first == second {
		t.Fatal("different users must receive different credentials")
	}
}
