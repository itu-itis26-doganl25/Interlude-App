// Owner: B (Lara Doğan). Media server network configuration (WBS-11.2).

package main

import (
	"fmt"
	"net/netip"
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

func loadAddressRewriteRules() ([]webrtc.ICEAddressRewriteRule, error) {
	publicValue := os.Getenv("MEDIA_PUBLIC_IP")
	privateValue := os.Getenv("MEDIA_PRIVATE_IP")

	if publicValue == "" && privateValue == "" {
		return nil, nil
	}

	publicIP, publicErr := netip.ParseAddr(publicValue)
	privateIP, privateErr := netip.ParseAddr(privateValue)

	if publicErr != nil || privateErr != nil ||
		!publicIP.Is4() || !privateIP.Is4() ||
		!publicIP.IsGlobalUnicast() ||
		publicIP.IsPrivate() ||
		!privateIP.IsPrivate() ||
		publicIP == privateIP {
		return nil, fmt.Errorf("invalid media NAT IP configuration")
	}

	return []webrtc.ICEAddressRewriteRule{
		{
			External:        []string{publicIP.String()},
			Local:           privateIP.String(),
			AsCandidateType: webrtc.ICECandidateTypeHost,
			Mode:            webrtc.ICEAddressRewriteReplace,
			Networks: []webrtc.NetworkType{
				webrtc.NetworkTypeUDP4,
			},
		},
	}, nil
}

func configureNetwork() error {
	minPort, maxPort, err := loadUDPPortRange()
	if err != nil {
		return err
	}

	if err := mediaSettingEngine.SetEphemeralUDPPortRange(
		minPort, maxPort,
	); err != nil {
		return err
	}

	rules, err := loadAddressRewriteRules()
	if err != nil {
		return err
	}

	return mediaSettingEngine.SetICEAddressRewriteRules(rules...)
}
