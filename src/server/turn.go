// Owner: B (Lara Doğan). Temporary TURN credentials (WBS-11.2).

package main

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"time"
)

const turnCredentialTTL = time.Hour

func generateTURNCredentials(
	secret string,
	identity string,
	now time.Time,
) (string, string) {
	username := fmt.Sprintf(
		"%d:%s",
		now.Add(turnCredentialTTL).Unix(),
		identity,
	)

	mac := hmac.New(sha1.New, []byte(secret))
	mac.Write([]byte(username))

	password := base64.StdEncoding.EncodeToString(mac.Sum(nil))

	return username, password
}
