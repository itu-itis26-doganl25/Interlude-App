import {
  clearPreloadedSource,
  createAudioPlayer,
  preload,
  setAudioModeAsync,
} from 'expo-audio';
import { createExpoPlayerService } from '@/services/expoPlayerService';
import { deferred } from '../helpers/deferred';
import { makeSong } from '../helpers/fixtures';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(async () => {}),
  requestNotificationPermissionsAsync: jest.fn(async () => ({ granted: true })),
  preload: jest.fn(async () => {}),
  clearPreloadedSource: jest.fn(async () => {}),
}));

type Status = Record<string, unknown>;

function createNativePlayer() {
  let listener: (status: Status) => void = () => {};
  return {
    replace: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(async () => {}),
    setActiveForLockScreen: jest.fn(),
    clearLockScreenControls: jest.fn(),
    addListener: jest.fn((_: string, cb: (status: Status) => void) => {
      listener = cb;
      return { remove: jest.fn() };
    }),
    emit: (status: Status) =>
      listener({
        isLoaded: true,
        isBuffering: false,
        playing: false,
        didJustFinish: false,
        currentTime: 0,
        error: null,
        ...status,
      }),
  };
}

const song = makeSong({ id: '11', title: 'Midnight Static', coverUrl: 'https://cdn/c.jpg' });
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(options?: { lockScreen?: boolean }) {
  const native = createNativePlayer();
  jest.mocked(createAudioPlayer).mockReturnValue(native as never);
  let n = 0;
  const urls = {
    get: jest.fn(async () => `https://cdn/audio-${++n}`),
    isFresh: jest.fn(() => true),
    prefetch: jest.fn(async () => {}),
  };
  const service = createExpoPlayerService(urls, options);
  const events = {
    progress: jest.fn(),
    ended: jest.fn(),
    error: jest.fn(),
    playing: jest.fn(),
  };
  service.onProgress(events.progress);
  service.onEnded(events.ended);
  service.onError(events.error);
  service.onPlayingChange(events.playing);
  return { native, urls, service, events };
}

/** Loaded and audibly playing. */
async function playing() {
  const t = setup();
  t.service.load(song);
  t.service.play();
  await flush();
  t.native.emit({ playing: true, currentTime: 1 });
  return t;
}

describe('loading and playing', () => {
  it('creates no native player before a song is loaded', () => {
    setup();
    expect(createAudioPlayer).not.toHaveBeenCalled();
  });

  it('allows background playback', async () => {
    const { service } = setup();
    service.load(song);
    expect(setAudioModeAsync).toHaveBeenCalledWith(
      expect.objectContaining({ shouldPlayInBackground: true, interruptionMode: 'doNotMix' }),
    );
  });

  it('plays the stream URL and shows the song on the lock screen', async () => {
    const { native, urls, service } = setup();
    service.load(song);
    service.play();
    await flush();

    expect(urls.get).toHaveBeenCalledWith('11', undefined);
    expect(native.replace).toHaveBeenCalledWith({ uri: 'https://cdn/audio-1' });
    expect(native.play).toHaveBeenCalled();
    expect(native.setActiveForLockScreen).toHaveBeenCalledWith(
      true,
      { title: 'Midnight Static', artist: 'Nova Wave', artworkUrl: 'https://cdn/c.jpg' },
      expect.any(Object),
    );
  });

  it('leaves the lock screen alone where it is not supported', async () => {
    const { native, service } = setup({ lockScreen: false });
    service.load(song);
    service.play();
    await flush();
    expect(native.play).toHaveBeenCalled();
    expect(native.setActiveForLockScreen).not.toHaveBeenCalled();
  });

  it('only loads when play was not asked', async () => {
    const { native, service } = setup();
    service.load(song);
    await flush();
    expect(native.replace).toHaveBeenCalled();
    expect(native.play).not.toHaveBeenCalled();
  });

  it('ignores the URL of a song that is no longer wanted', async () => {
    const { native, urls, service } = setup();
    const slow = deferred<string>();
    urls.get.mockReturnValueOnce(slow.promise);
    service.load(song);
    service.load(makeSong({ id: '12' }));
    await flush();
    slow.resolve('https://cdn/late');
    await flush();
    expect(native.replace).toHaveBeenCalledTimes(1);
  });

  it('seeks once loaded when asked before that', async () => {
    const { native, service } = setup();
    service.load(song);
    service.seek(30_000);
    service.play();
    await flush();
    expect(native.play).not.toHaveBeenCalled();

    native.emit({});

    expect(native.seekTo).toHaveBeenCalledWith(30);
    expect(native.play).toHaveBeenCalled();
  });

  it('reports progress in milliseconds', async () => {
    const { native, events } = await playing();
    native.emit({ playing: true, currentTime: 2.5 });
    expect(events.progress).toHaveBeenLastCalledWith(2500);
  });

  it('reports the end once', async () => {
    const { native, events } = await playing();
    native.emit({ didJustFinish: true, currentTime: 214 });
    native.emit({ didJustFinish: true, currentTime: 214 });
    expect(events.ended).toHaveBeenCalledTimes(1);
  });

  it('asks for a new URL when resuming after the old one expired', async () => {
    const { native, urls, service } = await playing();
    native.emit({ playing: true, currentTime: 10 });
    service.pause();
    urls.isFresh.mockReturnValue(false);

    service.play();
    await flush();
    native.emit({});

    expect(native.replace).toHaveBeenLastCalledWith({ uri: 'https://cdn/audio-2' });
    expect(native.seekTo).toHaveBeenCalledWith(10);
  });
});

describe('errors', () => {
  it('retries once with a new URL from the same position', async () => {
    const { native, urls, events } = await playing();
    native.emit({ playing: true, currentTime: 20 });

    native.emit({ error: '403' });
    await flush();
    native.emit({});

    expect(urls.get).toHaveBeenLastCalledWith('11', { fresh: true });
    expect(native.seekTo).toHaveBeenCalledWith(20);
    expect(events.error).not.toHaveBeenCalled();
  });

  it('gives up when the new URL fails too', async () => {
    const { native, events } = await playing();
    native.emit({ error: '403' });
    await flush();
    native.emit({ isLoaded: false, error: '403' });
    expect(events.error).toHaveBeenCalledWith('Could not play this song.');
  });

  it.each([
    [{ status: 404 }, 'This song is not available.'],
    [{ status: null }, 'Could not load the song. Check your connection.'],
  ])('explains why the URL could not be loaded %p', async (failure, message) => {
    const { urls, service, events } = setup();
    urls.get.mockRejectedValueOnce(failure);
    service.load(song);
    service.play();
    await flush();
    expect(events.error).toHaveBeenCalledWith(message);
  });
});

describe('changes from outside the app', () => {
  it('tells when playback is paused and resumed elsewhere', async () => {
    const { native, events } = await playing();
    native.emit({ playing: false, currentTime: 2 });
    expect(events.playing).toHaveBeenLastCalledWith(false);
    native.emit({ playing: true, currentTime: 2 });
    expect(events.playing).toHaveBeenLastCalledWith(true);
  });

  it('stays quiet while buffering and after its own pause', async () => {
    const { native, service, events } = await playing();
    native.emit({ playing: false, isBuffering: true });
    native.emit({ playing: true });
    service.pause();
    native.emit({ playing: false });
    expect(events.playing).not.toHaveBeenCalled();
  });
});

describe('stop and prefetch', () => {
  it('pauses and removes the lock screen entry', async () => {
    const { native, service } = await playing();
    service.stop();
    expect(native.pause).toHaveBeenCalled();
    expect(native.clearLockScreenControls).toHaveBeenCalled();
  });

  it('prefetches the URLs of coming songs', () => {
    const { urls, service } = setup();
    service.prefetch([song, makeSong({ id: '12' })]);
    expect(urls.prefetch).toHaveBeenCalledWith(['11', '12']);
  });
});

describe('preloading audio', () => {
  const next = (id: string) => makeSong({ id });
  const address = (id: string) => ({ uri: `https://cdn/${id}` });
  const preloaded = () => jest.mocked(preload).mock.calls.map(([source]) => source);
  const cleared = () => jest.mocked(clearPreloadedSource).mock.calls.map(([source]) => source);

  function byId() {
    const t = setup();
    t.urls.get.mockImplementation((async (id: string) => `https://cdn/${id}`) as never);
    jest.mocked(preload).mockClear().mockResolvedValue(undefined);
    jest.mocked(clearPreloadedSource).mockClear();
    const ahead = async (...ids: string[]) => {
      t.service.prefetch(ids.map(next));
      await flush();
    };
    return { ...t, ahead };
  }

  it('downloads the audio of the next two songs only', async () => {
    const t = byId();
    await t.ahead('12', '13', '14');
    expect(preloaded()).toEqual([address('12'), address('13')]);
  });

  it('does not download a song twice', async () => {
    const t = byId();
    await t.ahead('12', '13');
    await t.ahead('12', '13');
    expect(preload).toHaveBeenCalledTimes(2);
  });

  it('frees a song that is no longer coming', async () => {
    const t = byId();
    await t.ahead('12', '13');
    await t.ahead('13', '14');
    expect(cleared()).toEqual([address('12')]);
  });

  it('keeps the song that has just become current', async () => {
    const t = byId();
    await t.ahead('12', '13');
    t.service.load(next('12'));
    await t.ahead('13');
    expect(cleared()).toEqual([]);
  });

  it('frees everything when playback stops', async () => {
    const t = byId();
    await t.ahead('12', '13');
    t.service.stop();
    expect(cleared()).toEqual([address('12'), address('13')]);
  });

  it('frees a download that finishes after it stopped being wanted', async () => {
    const t = byId();
    const download = deferred<void>();
    jest.mocked(preload).mockReturnValueOnce(download.promise);
    await t.ahead('12');
    t.service.stop();
    jest.mocked(clearPreloadedSource).mockClear();
    download.resolve();
    await flush();
    expect(cleared()).toEqual([address('12')]);
  });

  it('tries again after a failed download', async () => {
    const t = byId();
    jest.mocked(preload).mockRejectedValueOnce(new Error('offline'));
    await t.ahead('12');
    await t.ahead('12');
    expect(preload).toHaveBeenCalledTimes(2);
    expect(t.events.error).not.toHaveBeenCalled();
  });
});
