// Owner: B (Lara Doğan). ICE endpoint tests (WBS-11.2).

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func clearBrowserICEEnv(t *testing.T) {
	t.Helper()
	t.Setenv("MEDIA_STUN_URL", "")
	t.Setenv("MEDIA_PUBLIC_TURN_URLS", "")
	t.Setenv("MEDIA_TURN_SHARED_SECRET", "")
}

func TestBrowserICEDefault(t *testing.T) {
	clearBrowserICEEnv(t)

	servers, err := loadBrowserICEServers("user1", time.Now())
	if err != nil {
		t.Fatal(err)
	}

	if len(servers) != 1 ||
		servers[0].URLs[0] != defaultSTUNURL {
		t.Fatal("expected default STUN configuration")
	}
}

func TestBrowserICETURN(t *testing.T) {
	clearBrowserICEEnv(t)

	secret := strings.Repeat("x", 32)
	now := time.Unix(1700000000, 0)

	t.Setenv("MEDIA_PUBLIC_TURN_URLS",
		"turn:example.com:3478,turns:example.com:443")
	t.Setenv("MEDIA_TURN_SHARED_SECRET", secret)

	servers, err := loadBrowserICEServers("user1", now)
	if err != nil {
		t.Fatal(err)
	}

	if len(servers) != 2 || len(servers[1].URLs) != 2 {
		t.Fatal("expected STUN and two TURN URLs")
	}

	username, password := generateTURNCredentials(
		secret, "user1", now,
	)

	if servers[1].Username != username ||
		servers[1].Credential != password {
		t.Fatal("incorrect temporary credentials")
	}
}

func TestBrowserICEInvalidConfig(t *testing.T) {
	clearBrowserICEEnv(t)
	t.Setenv("MEDIA_PUBLIC_TURN_URLS", "turn:example.com:3478")

	if _, err := loadBrowserICEServers(
		"user1", time.Now(),
	); err == nil {
		t.Fatal("expected missing secret error")
	}

	t.Setenv("MEDIA_TURN_SHARED_SECRET", strings.Repeat("x", 32))
	t.Setenv("MEDIA_PUBLIC_TURN_URLS", "https://example.com")

	if _, err := loadBrowserICEServers(
		"user1", time.Now(),
	); err == nil {
		t.Fatal("expected invalid URL error")
	}
}

func TestICEEndpointAuthentication(t *testing.T) {
	clearBrowserICEEnv(t)

	secret := []byte(strings.Repeat("x", 32))
	mux := newMux(nil, &Auth{secret: secret})

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub":  "1",
		"name": "listener",
		"room": 1,
		"aud":  "interlude-media",
		"iat":  time.Now().Unix(),
		"exp":  time.Now().Add(time.Minute).Unix(),
	})

	signed, err := token.SignedString(secret)
	if err != nil {
		t.Fatal(err)
	}

	tests := []struct {
		name  string
		path  string
		token string
		want  int
	}{
		{"anonymous", "/rooms/1/ice", "", 401},
		{"invalid token", "/rooms/1/ice", "invalid", 401},
		{"wrong room", "/rooms/2/ice", signed, 403},
		{"invalid room", "/rooms/0/ice", signed, 404},
		{"authorized", "/rooms/1/ice", signed, 200},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(
				http.MethodGet, tt.path, nil,
			)

			if tt.token != "" {
				req.Header.Set(
					"Authorization", "Bearer "+tt.token,
				)
			}

			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)

			if rec.Code != tt.want {
				t.Fatalf("expected %d, got %d",
					tt.want, rec.Code)
			}

			if rec.Code == 200 {
				var servers []BrowserICEServer

				if err := json.Unmarshal(
					rec.Body.Bytes(), &servers,
				); err != nil {
					t.Fatal(err)
				}

				if len(servers) != 1 {
					t.Fatal("expected STUN server")
				}

				if rec.Header().Get("Cache-Control") != "no-store" {
					t.Fatal("ICE response must not be cached")
				}
			}
		})
	}
}
