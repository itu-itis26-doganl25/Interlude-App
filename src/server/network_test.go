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
