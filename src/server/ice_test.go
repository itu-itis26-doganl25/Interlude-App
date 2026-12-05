// Owner: B (Lara Doğan). ICE configuration tests (WBS-11.2).

package main

import "testing"

func clearICEEnv(t *testing.T) {
	t.Helper()
	t.Setenv("MEDIA_STUN_URL", "")
	t.Setenv("MEDIA_TURN_URL", "")
	t.Setenv("MEDIA_TURN_USERNAME", "")
	t.Setenv("MEDIA_TURN_PASSWORD", "")
}

func TestDefaultSTUN(t *testing.T) {
	clearICEEnv(t)

	servers, err := loadICEServers()
	if err != nil {
		t.Fatal(err)
	}

	if len(servers) != 1 || servers[0].URLs[0] != defaultSTUNURL {
		t.Fatal("expected default STUN server")
	}
}

func TestCustomSTUN(t *testing.T) {
	clearICEEnv(t)
	t.Setenv("MEDIA_STUN_URL", "stun:example.com:3478")

	servers, err := loadICEServers()
	if err != nil {
		t.Fatal(err)
	}

	if servers[0].URLs[0] != "stun:example.com:3478" {
		t.Fatal("expected custom STUN server")
	}
}

func TestTURNConfiguration(t *testing.T) {
	clearICEEnv(t)
	t.Setenv("MEDIA_TURN_URL", "turn:example.com:3478")
	t.Setenv("MEDIA_TURN_USERNAME", "test-user")
	t.Setenv("MEDIA_TURN_PASSWORD", "test-password")

	servers, err := loadICEServers()
	if err != nil {
		t.Fatal(err)
	}

	if len(servers) != 2 {
		t.Fatal("expected STUN and TURN servers")
	}

	turn := servers[1]
	if turn.URLs[0] != "turn:example.com:3478" ||
		turn.Username != "test-user" ||
		turn.Credential != "test-password" {
		t.Fatal("incorrect TURN configuration")
	}
}

func TestTURNMissingCredentials(t *testing.T) {
	clearICEEnv(t)
	t.Setenv("MEDIA_TURN_URL", "turn:example.com:3478")

	if _, err := loadICEServers(); err == nil {
		t.Fatal("expected missing credentials error")
	}
}
