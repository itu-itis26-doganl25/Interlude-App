// Room audio over WebRTC (#101, WBS-11.2). A TypeScript port of the media
// server's test client (src/server/web/client.js): connect, receive the room's
// audio and playback state, and report this listener's delay so the server can
// keep everyone in step (ADR 0001).

import type { MediaAccess } from './api';

export interface RoomMediaSong {
  id: number;
  title: string;
}

/** Playback state the media server pushes on the data channel every 500 ms. */
export interface RoomMediaState {
  playing: boolean;
  /** Seconds into the song. */
  position: number;
  /** Seconds, 0 if unknown. */
  duration: number;
  song: RoomMediaSong | null;
  /** Delay (ms) every listener aligns to. */
  targetMs: number;
}

export interface RoomMediaConnection {
  close: () => void;
}

export interface ConnectRoomMediaOptions {
  roomId: string;
  access: MediaAccess;
  audio: HTMLAudioElement;
  onState: (state: RoomMediaState) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
  /** The browser refused to start audio; call audio.play() from a click. */
  onBlocked: () => void;
}

const STATS_INTERVAL_MS = 1000;
const MAX_BUFFER_MS = 4000;

/** Turns a data channel message into a state, or null if it isn't one. */
export function parseRoomMediaState(data: unknown): RoomMediaState | null {
  let raw: unknown;
  try {
    raw = JSON.parse(String(data));
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.playing !== 'boolean' || typeof value.position !== 'number') {
    return null;
  }

  let song: RoomMediaSong | null = null;
  const rawSong = value.song as Record<string, unknown> | null | undefined;
  if (rawSong && typeof rawSong.id === 'number' && typeof rawSong.title === 'string') {
    song = { id: rawSong.id, title: rawSong.title };
  }

  return {
    playing: value.playing,
    position: value.position,
    duration: typeof value.duration === 'number' ? value.duration : 0,
    song,
    targetMs: typeof value.targetMs === 'number' ? value.targetMs : 0,
  };
}

/** The media server reports every 500 ms, so the last report before the end is this close. */
const END_MARGIN_SECONDS = 2;

/**
 * True when the song played to its end. The media server then stops with the
 * position back at 0; a pause keeps the position.
 */
export function songEnded(prev: RoomMediaState | null, next: RoomMediaState | null): boolean {
  return (
    prev !== null &&
    next !== null &&
    prev.playing &&
    !next.playing &&
    next.position === 0 &&
    prev.duration > 0 &&
    prev.position >= prev.duration - END_MARGIN_SECONDS
  );
}

/** Seconds as m:ss. */
export function formatPlaybackTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Starts audio, reporting a refusal (autoplay rules) instead of throwing. */
export function tryPlay(audio: HTMLAudioElement, onBlocked: () => void): void {
  try {
    const started = audio.play();
    if (started && typeof started.catch === 'function') started.catch(onBlocked);
  } catch {
    onBlocked();
  }
}

export async function connectRoomMedia({
  roomId,
  access,
  audio,
  onState,
  onConnectionState,
  onBlocked,
}: ConnectRoomMediaOptions): Promise<RoomMediaConnection> {
  const base = `${access.url.replace(/\/+$/, '')}/rooms/${encodeURIComponent(roomId)}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${access.token}`,
  };

  const iceResponse = await fetch(`${base}/ice`, { headers });
  if (!iceResponse.ok) throw new Error('Could not load ICE configuration');
  const iceServers = (await iceResponse.json()) as RTCIceServer[];

  const stream = new MediaStream();
  audio.srcObject = stream;

  const pc = new RTCPeerConnection({ iceServers });
  const link: { receiver: RTCRtpReceiver | null; rttMs: number } = {
    receiver: null,
    rttMs: 0,
  };
  let statsTimer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    if (statsTimer !== undefined) clearInterval(statsTimer);
    pc.onconnectionstatechange = null;
    pc.ontrack = null;
    pc.close();
    stream.getTracks().forEach((track) => stream.removeTrack(track));
  };

  try {
    pc.addTransceiver('audio', { direction: 'recvonly' }); // we only receive
    const channel = pc.createDataChannel('state');

    pc.onconnectionstatechange = () => onConnectionState(pc.connectionState);
    pc.ontrack = (event) => {
      link.receiver = event.receiver;
      stream.addTrack(event.track);
      tryPlay(audio, onBlocked);
    };
    channel.onmessage = (event) => {
      const state = parseRoomMediaState(event.data);
      if (!state) return;
      alignTo(link, state.targetMs);
      onState(state);
    };

    const offer = await pc.createOffer();
    // Ask for stereo; browsers default Opus to mono because it's tuned for calls.
    offer.sdp = offer.sdp?.replace(
      /useinbandfec=1/g,
      'useinbandfec=1;stereo=1;sprop-stereo=1',
    );
    await pc.setLocalDescription(offer);
    await iceGatheringComplete(pc);

    const offerResponse = await fetch(`${base}/offer`, {
      method: 'POST',
      headers,
      body: JSON.stringify(pc.localDescription),
    });
    if (!offerResponse.ok) throw new Error(await offerResponse.text());
    await pc.setRemoteDescription(
      (await offerResponse.json()) as RTCSessionDescriptionInit,
    );

    statsTimer = reportDelay(pc, channel, link);
  } catch (error) {
    close();
    throw error;
  }

  return { close };
}

// Buffer enough that our total delay (network + buffer) equals the room target.
// Supported in Chrome/Edge; elsewhere the listener keeps its natural delay.
function alignTo(
  link: { receiver: RTCRtpReceiver | null; rttMs: number },
  targetMs: number,
) {
  const receiver = link.receiver as (RTCRtpReceiver & { jitterBufferTarget?: number | null }) | null;
  if (!receiver || !targetMs || !('jitterBufferTarget' in receiver)) return;
  const want = Math.min(MAX_BUFFER_MS, Math.max(0, targetMs - link.rttMs / 2));
  if (Math.abs(want - (receiver.jitterBufferTarget ?? 0)) > 10) {
    receiver.jitterBufferTarget = want;
  }
}

// Wait for our network candidates before sending the offer. Gathering can hang
// on some interfaces (VPNs), so stop once no new candidate arrived for 500 ms,
// or after 3 s at most.
function iceGatheringComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let quiet = setTimeout(resolve, 500);
    const cap = setTimeout(resolve, 3000);
    pc.addEventListener('icecandidate', (event) => {
      clearTimeout(quiet);
      if (!event.candidate) {
        clearTimeout(cap);
        resolve();
        return;
      }
      quiet = setTimeout(resolve, 500);
    });
  });
}

interface InboundAudioStats {
  jitterBufferEmittedCount: number;
  jitterBufferDelay: number;
  jitterBufferMinimumDelay?: number;
}

// Once a second, tell the media server how much delay this listener has and
// needs, so it can pick the room's target (same maths as client.js):
//   delay = half the round trip + the audio the browser is buffering
//   need  = half the round trip + the buffer the browser would pick by itself
function reportDelay(
  pc: RTCPeerConnection,
  channel: RTCDataChannel,
  link: { receiver: RTCRtpReceiver | null; rttMs: number },
): ReturnType<typeof setInterval> {
  let prev: InboundAudioStats | null = null;
  let jitterMs = 0;
  let minimumMs = 0;
  let samples = 0;
  let needMs: number | null = null;
  const canAlign = () => link.receiver !== null && 'jitterBufferTarget' in link.receiver;

  return setInterval(async () => {
    let inbound: InboundAudioStats | undefined;
    let pair: { currentRoundTripTime?: number } | undefined;
    try {
      (await pc.getStats()).forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') inbound = s;
        if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s;
      });
    } catch {
      return; // closed meanwhile
    }
    if (!inbound) return;

    const emitted = inbound.jitterBufferEmittedCount - (prev?.jitterBufferEmittedCount ?? 0);
    if (emitted > 0) {
      samples += 1;
      const current = inbound;
      const perSample = (key: 'jitterBufferDelay' | 'jitterBufferMinimumDelay') =>
        (((current[key] ?? 0) - (prev?.[key] ?? 0)) / emitted) * 1000;
      jitterMs = perSample('jitterBufferDelay');
      minimumMs = inbound.jitterBufferMinimumDelay != null
        ? perSample('jitterBufferMinimumDelay')
        : jitterMs;
    }
    prev = inbound;

    link.rttMs = (pair?.currentRoundTripTime ?? 0) * 1000;
    const delayMs = link.rttMs / 2 + jitterMs;
    // Skip the first 3 s (setup inflates the buffer), then smooth so one noisy
    // second doesn't push the whole room's delay up.
    const rawNeed = canAlign() ? link.rttMs / 2 + minimumMs : delayMs;
    if (samples > 3) needMs = needMs == null ? rawNeed : 0.7 * needMs + 0.3 * rawNeed;
    if (channel.readyState === 'open') channel.send(JSON.stringify({ delayMs, needMs }));
  }, STATS_INTERVAL_MS);
}
