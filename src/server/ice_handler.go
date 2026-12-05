// Owner: B (Lara Doğan). Authenticated ICE endpoint (WBS-11.2).

package main

import (
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

type BrowserICEServer struct {
	URLs       []string `json:"urls"`
	Username   string   `json:"username,omitempty"`
	Credential string   `json:"credential,omitempty"`
}

func loadBrowserICEServers(identity string, now time.Time) ([]BrowserICEServer, error) {
	stunURL := strings.TrimSpace(os.Getenv("MEDIA_STUN_URL"))
	if stunURL == "" {
		stunURL = defaultSTUNURL
	}

	servers := []BrowserICEServer{
		{URLs: []string{stunURL}},
	}

	turnURLs := strings.TrimSpace(os.Getenv("MEDIA_PUBLIC_TURN_URLS"))
	secret := os.Getenv("MEDIA_TURN_SHARED_SECRET")

	if turnURLs == "" && secret == "" {
		return servers, nil
	}

	if turnURLs == "" || len(secret) < 32 {
		return nil, fmt.Errorf("invalid TURN configuration")
	}

	urls := []string{}
	for _, value := range strings.Split(turnURLs, ",") {
		value = strings.TrimSpace(value)
		if !strings.HasPrefix(value, "turn:") &&
			!strings.HasPrefix(value, "turns:") {
			return nil, fmt.Errorf("invalid TURN URL")
		}
		urls = append(urls, value)
	}

	username, password := generateTURNCredentials(
		secret, identity, now,
	)

	return append(servers, BrowserICEServer{
		URLs:       urls,
		Username:   username,
		Credential: password,
	}), nil
}

func (s *server) handleICEConfig(w http.ResponseWriter, req *http.Request) {
	w.Header().Set("Cache-Control", "no-store")

	id, err := strconv.Atoi(req.PathValue("room"))
	if err != nil || id <= 0 {
		http.NotFound(w, req)
		return
	}

	who, status := s.auth.check(req, id)
	if status != 0 {
		http.Error(w, http.StatusText(status), status)
		return
	}

	identity := fmt.Sprintf("%d:%s", id, who.Name)

	servers, err := loadBrowserICEServers(identity, time.Now())
	if err != nil {
		http.Error(w, "ICE configuration unavailable", 500)
		return
	}

	if len(servers) > 1 && len(s.auth.secret) == 0 {
		http.Error(w, "TURN requires authentication", 403)
		return
	}

	writeJSON(w, servers)
}
