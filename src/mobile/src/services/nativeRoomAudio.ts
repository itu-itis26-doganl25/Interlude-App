import { isRunningInExpoGo } from 'expo';
import { createWebRtcRoomAudio, type AudioPeer } from './api/roomAudioClient';
import type { HttpClient } from './api/httpClient';
import type { RoomAudio } from './roomAudio';

/**
 * Room audio where the app has WebRTC built in; undefined in Expo Go, which
 * does not, so the library is only loaded when it is there.
 */
export function createNativeRoomAudio(http: HttpClient): RoomAudio | undefined {
  if (isRunningInExpoGo()) return undefined;
  try {
    const { RTCPeerConnection } =
      require('react-native-webrtc') as typeof import('react-native-webrtc');
    return createWebRtcRoomAudio({
      http,
      createPeer: (config) => new RTCPeerConnection(config as never) as unknown as AudioPeer,
    });
  } catch {
    return undefined;
  }
}
