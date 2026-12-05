// Owner: B (Lara Doğan). ICE deployment configuration (WBS-11.2).

package main

import (
	"fmt"
	"os"
	"strings"

	"github.com/pion/webrtc/v4"
)

const defaultSTUNURL = "stun:stun.l.google.com:19302"

func loadICEServers() ([]webrtc.ICEServer, error) {
	stunURL := strings.TrimSpace(os.Getenv("MEDIA_STUN_URL"))
	if stunURL == "" {
		stunURL = defaultSTUNURL
	}

	servers := []webrtc.ICEServer{
		{URLs: []string{stunURL}},
	}

	turnURL := strings.TrimSpace(os.Getenv("MEDIA_TURN_URL"))
	if turnURL == "" {
		return servers, nil
	}

	username := os.Getenv("MEDIA_TURN_USERNAME")
	password := os.Getenv("MEDIA_TURN_PASSWORD")

	if username == "" || password == "" {
		return nil, fmt.Errorf("TURN credentials are required")
	}

	servers = append(servers, webrtc.ICEServer{
		URLs:       []string{turnURL},
		Username:   username,
		Credential: password,
	})

	return servers, nil
}
