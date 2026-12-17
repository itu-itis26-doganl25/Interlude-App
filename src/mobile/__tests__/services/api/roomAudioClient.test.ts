import { createWebRtcRoomAudio, type AudioPeer } from '@/services/api/roomAudioClient';
import { createFakeFetch } from '../../helpers/fakeFetch';

const flush = () => jest.advanceTimersByTimeAsync(0);

function setup() {
  const server = createFakeFetch();
  const http = {
    request: jest.fn(async () => ({ url: 'https://media.test/', token: 't' }) as never),
    accessToken: jest.fn(),
    onSessionExpired: jest.fn(),
  };
  const peers: ReturnType<typeof makePeer>[] = [];
  function makePeer() {
    const listeners: Record<string, (event: any) => void> = {};
    const channel = {
      readyState: 'open',
      send: jest.fn(),
      message: (data: object) => listeners.message({ data: JSON.stringify(data) }),
      addEventListener: (type: string, listener: (event: any) => void) => {
        listeners[type] = listener;
      },
    };
    const peer = {
      iceGatheringState: 'complete',
      connectionState: 'new',
      localDescription: null as AudioPeer['localDescription'],
      channel,
      fail() {
        this.connectionState = 'failed';
        listeners.connectionstatechange({});
      },
      addTransceiver: jest.fn(),
      createDataChannel: () => channel,
      createOffer: async () => ({ type: 'offer', sdp: 'a=useinbandfec=1' }),
      async setLocalDescription(description: any) {
        this.localDescription = description;
      },
      setRemoteDescription: jest.fn(async () => {}),
      getStats: async () => new Map(),
      addEventListener: channel.addEventListener,
      close: jest.fn(),
    };
    return peer;
  }
  const audio = createWebRtcRoomAudio({
    http,
    fetch: server.fetch,
    createPeer: () => {
      const peer = makePeer();
      peers.push(peer);
      return peer;
    },
  });
  const answer = () => {
    server.json(200, [{ urls: ['stun:x'] }]);
    server.json(200, { type: 'answer', sdp: 'b' });
  };
  return { server, http, peers, audio, answer };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('room audio', () => {
  it('joins with a media token and offers to listen', async () => {
    const t = setup();
    t.answer();
    t.audio.connect('4', jest.fn());
    await flush();

    expect(t.http.request).toHaveBeenCalledWith('rooms/4/media-token/', { method: 'POST' });
    expect(t.server.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://media.test/rooms/4/ice',
      'POST https://media.test/rooms/4/offer',
    ]);
    expect(t.server.calls[1].headers.Authorization).toBe('Bearer t');
    expect(t.server.calls[1].body).toEqual({
      type: 'offer',
      sdp: 'a=useinbandfec=1;stereo=1;sprop-stereo=1',
    });
    expect(t.peers[0].setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'b' });
  });

  it('passes on what is playing', async () => {
    const t = setup();
    const onState = jest.fn();
    t.answer();
    t.audio.connect('4', onState);
    await flush();
    t.peers[0].channel.message({ playing: true, position: 1.5, duration: 200, song: { id: 11 } });

    expect(onState).toHaveBeenCalledWith({
      playing: true,
      positionMs: 1500,
      durationMs: 200_000,
      songId: '11',
    });
  });

  it('starts over when the connection fails', async () => {
    const t = setup();
    t.answer();
    t.answer();
    t.audio.connect('4', jest.fn());
    await flush();
    t.peers[0].fail();
    await jest.advanceTimersByTimeAsync(1000);

    expect(t.peers[0].close).toHaveBeenCalled();
    expect(t.peers).toHaveLength(2);
  });

  it('says so when the sound is lost', async () => {
    const t = setup();
    const onState = jest.fn();
    t.answer();
    t.audio.connect('4', onState);
    await flush();
    t.peers[0].fail();

    expect(onState).toHaveBeenLastCalledWith(null);
  });

  it('stops for good when disconnected', async () => {
    const t = setup();
    t.answer();
    t.audio.connect('4', jest.fn());
    await flush();
    t.audio.disconnect();
    await jest.advanceTimersByTimeAsync(60_000);

    expect(t.peers[0].close).toHaveBeenCalled();
    expect(t.peers).toHaveLength(1);
  });
});
