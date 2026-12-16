// Owner: B (Lara Doğan). Network configuration tests (WBS-11.2).

package main

import "testing"

func TestUDPPortRange(t *testing.T) {
	tests := []struct {
		name    string
		min     string
		max     string
		wantMin uint16
		wantMax uint16
		wantErr bool
	}{
		{"default", "", "", 0, 0, false},
		{"valid", "40000", "40199", 40000, 40199, false},
		{"missing minimum", "", "40199", 0, 0, true},
		{"missing maximum", "40000", "", 0, 0, true},
		{"reversed", "40199", "40000", 0, 0, true},
		{"non-numeric", "abc", "40199", 0, 0, true},
		{"overflow", "40000", "65536", 0, 0, true},
		{"zero", "0", "40199", 0, 0, true},
		{"negative", "-1", "40199", 0, 0, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("MEDIA_UDP_PORT_MIN", tt.min)
			t.Setenv("MEDIA_UDP_PORT_MAX", tt.max)

			minPort, maxPort, err := loadUDPPortRange()

			if (err != nil) != tt.wantErr {
				t.Fatalf("unexpected error: %v", err)
			}

			if minPort != tt.wantMin || maxPort != tt.wantMax {
				t.Fatalf("unexpected range: %d-%d", minPort, maxPort)
			}
		})
	}
}

func TestAddressRewriteRules(t *testing.T) {
	tests := []struct {
		name      string
		publicIP  string
		privateIP string
		wantRules int
		wantErr   bool
	}{
		{"local defaults", "", "", 0, false},
		{"Azure mapping", "203.0.113.10", "172.16.0.4", 1, false},
		{"missing private IP", "203.0.113.10", "", 0, true},
		{"missing public IP", "", "172.16.0.4", 0, true},
		{"invalid public IP", "invalid", "172.16.0.4", 0, true},
		{"invalid private IP", "203.0.113.10", "invalid", 0, true},
		{"private public IP", "10.0.0.1", "172.16.0.4", 0, true},
		{"loopback public IP", "127.0.0.1", "172.16.0.4", 0, true},
		{"public private IP", "203.0.113.10", "203.0.113.11", 0, true},
		{"IPv6 unsupported", "2001:db8::1", "172.16.0.4", 0, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("MEDIA_PUBLIC_IP", tt.publicIP)
			t.Setenv("MEDIA_PRIVATE_IP", tt.privateIP)

			rules, err := loadAddressRewriteRules()

			if (err != nil) != tt.wantErr {
				t.Fatalf("unexpected error: %v", err)
			}

			if len(rules) != tt.wantRules {
				t.Fatalf("unexpected rule count: %d", len(rules))
			}

			if len(rules) == 1 {
				if rules[0].External[0] != tt.publicIP {
					t.Fatal("incorrect public IP mapping")
				}

				if rules[0].Local != tt.privateIP {
					t.Fatal("incorrect private IP mapping")
				}
			}
		})
	}
}
