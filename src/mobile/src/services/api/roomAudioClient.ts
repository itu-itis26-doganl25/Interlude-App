/**
 * Room audio from the media server (src/server, its web/client.js). No expo or
 * react-native imports: the WebRTC implementation is handed in.
 */
import type { RoomAudio, RoomAudioState } from '../roomAudio';
import { toId } from './adapters';
import type { HttpClient } from './httpClient';

const RETRY_MS = [1000, 2000, 4000, 8000, 16_000, 30_000];
/** Network candidates are complete when none arrives for this long... */
const ICE_QUIET_MS = 500;
/** ...and are not waited for longer than this. */
const ICE_CAP_MS = 3000;
const STATS_MS = 1000;

export interface AudioChannel {
  readyState: string;
  send(data: string): void;
  addEventListener(type: 'message', listener: (event: any) => void): void;
}

export interface AudioPeer {
  iceGatheringState: string;
  connectionState: string;
  localDescription: { type: string | null; sdp: string } | null;
  addTransceiver(kind: 'audio', init: { direction: 'recvonly' }): unknown;
  createDataChannel(label: string): AudioChannel;
  createOffer(options: object): Promise<any>;
  setLocalDescription(description: any): Promise<void>;
  setRemoteDescription(description: any): Promise<void>;
  getStats(): Promise<any>;
  addEventListener(type: string, listener: (event: any) => void): void;
  close(): void;
}

export function createWebRtcRoomAudio({
  http,
  createPeer,
  fetch: fetchImpl = (input, init) => globalThis.fetch(input, init),
}: {
  http: HttpClient;
  createPeer: (config: { iceServers: unknown }) => AudioPeer;
  fetch?: typeof globalThis.fetch;
}): RoomAudio {
  let roomId = '';
  let listener: (state: RoomAudioState | null) => void = () => {};
  let peer: AudioPeer | null = null;
  /** Grows on every new attempt and on disconnect; older work is dropped. */
  let generation = 0;
  let active = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let statsTimer: ReturnType<typeof setInterval> | null = null;

  const drop = () => {
    generation += 1;
    if (retryTimer) clearTimeout(retryTimer);
    if (statsTimer) clearInterval(statsTimer);
    retryTimer = null;
    statsTimer = null;
    peer?.close();
    peer = null;
  };

  const retryLater = () => {
    drop();
    listener(null);
    const delay = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
    retries += 1;
    retryTimer = setTimeout(() => void start(), delay);
  };

  const gathered = (pc: AudioPeer) =>
    new Promise<void>((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      let quiet: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        if (quiet) clearTimeout(quiet);
        clearTimeout(cap);
        resolve();
      };
      const cap = setTimeout(done, ICE_CAP_MS);
      pc.addEventListener('icecandidate', (event: { candidate: unknown }) => {
        if (!event.candidate) return done();
        if (quiet) clearTimeout(quiet);
        quiet = setTimeout(done, ICE_QUIET_MS);
      });
    });

  /** The server aligns listeners by their delay; this one cannot shift its own. */
  const reportDelay = (pc: AudioPeer, channel: AudioChannel) => {
    let previous = { delay: 0, count: 0 };
    let jitterMs = 0;
    let samples = 0;
    let needMs: number | null = null;
    statsTimer = setInterval(async () => {
      try {
        let inbound: any;
        let pair: any;
        (await pc.getStats()).forEach((s: any) => {
          if (s.type === 'inbound-rtp' && s.kind === 'audio') inbound = s;
          if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s;
        });
        if (!inbound || channel.readyState !== 'open') return;
        const count = inbound.jitterBufferEmittedCount - previous.count;
        if (count > 0) {
          jitterMs = ((inbound.jitterBufferDelay - previous.delay) / count) * 1000;
          previous = {
            delay: inbound.jitterBufferDelay,
            count: inbound.jitterBufferEmittedCount,
          };
          samples += 1;
        }
        const delayMs = ((pair?.currentRoundTripTime ?? 0) * 1000) / 2 + jitterMs;
        // The first seconds are inflated by the setup.
        if (samples > 3) needMs = needMs === null ? delayMs : 0.7 * needMs + 0.3 * delayMs;
        channel.send(JSON.stringify({ delayMs, needMs }));
      } catch {
        // Only the alignment of others depends on this.
      }
    }, STATS_MS);
  };

  async function start() {
    drop();
    const current = generation;
    const stale = () => current !== generation;
    try {
      const access = await http.request<{ url: string; token: string }>(
        `rooms/${roomId}/media-token/`,
        { method: 'POST' },
      );
      const base = `${access.url.replace(/\/+$/, '')}/rooms/${roomId}`;
      const media = async (path: string, body?: unknown) => {
        const response = await fetchImpl(`${base}/${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            Authorization: `Bearer ${access.token}`,
            'Content-Type': 'application/json',
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`Media server answered ${response.status}.`);
        return JSON.parse(await response.text());
      };

      const iceServers = await media('ice');
      if (stale()) return;
      const pc = createPeer({ iceServers });
      peer = pc;
      pc.addTransceiver('audio', { direction: 'recvonly' });
      const channel = pc.createDataChannel('state');
      channel.addEventListener('message', ({ data }) => {
        if (stale()) return;
        try {
          const state = JSON.parse(String(data));
          retries = 0;
          listener({
            playing: !!state.playing,
            positionMs: Math.round(state.position * 1000),
            durationMs: Math.round(state.duration * 1000),
            songId: state.song ? toId(state.song.id) : null,
          });
        } catch {
          // A broken message is skipped; the next one follows shortly.
        }
      });
      pc.addEventListener('connectionstatechange', () => {
        if (!stale() && ['failed', 'disconnected'].includes(pc.connectionState)) retryLater();
      });

      const offer = await pc.createOffer({});
      // Opus is tuned for calls and would be mono without this.
      await pc.setLocalDescription({
        type: offer.type,
        sdp: offer.sdp.replace(/useinbandfec=1/g, 'useinbandfec=1;stereo=1;sprop-stereo=1'),
      });
      await gathered(pc);
      if (stale()) return;
      const answer = await media('offer', {
        type: pc.localDescription?.type,
        sdp: pc.localDescription?.sdp,
      });
      if (stale()) return;
      await pc.setRemoteDescription(answer);
      reportDelay(pc, channel);
    } catch {
      if (!stale() && active) retryLater();
    }
  }

  return {
    connect(id, onState) {
      listener = onState;
      if (active && roomId === id) return;
      roomId = id;
      active = true;
      retries = 0;
      void start();
    },

    disconnect() {
      active = false;
      drop();
    },
  };
}
