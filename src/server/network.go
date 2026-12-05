// Owner: B (Lara Doğan). Media server network configuration (WBS-11.2).

package main

import (
	"fmt"
	"os"
	"strconv"

	"github.com/pion/webrtc/v4"
)

var mediaSettingEngine webrtc.SettingEngine

func loadUDPPortRange() (uint16, uint16, error) {
	minValue := os.Getenv("MEDIA_UDP_PORT_MIN")
	maxValue := os.Getenv("MEDIA_UDP_PORT_MAX")

	if minValue == "" && maxValue == "" {
		return 0, 0, nil
	}

	minPort, errMin := strconv.ParseUint(minValue, 10, 16)
	maxPort, errMax := strconv.ParseUint(maxValue, 10, 16)

	if errMin != nil || errMax != nil ||
		minPort == 0 || maxPort == 0 ||
		minPort > maxPort {
		return 0, 0, fmt.Errorf("invalid media UDP port range")
	}

	return uint16(minPort), uint16(maxPort), nil
}

func configureNetwork() error {
	minPort, maxPort, err := loadUDPPortRange()
	if err != nil {
		return err
	}

	return mediaSettingEngine.SetEphemeralUDPPortRange(
		minPort, maxPort,
	)
}
