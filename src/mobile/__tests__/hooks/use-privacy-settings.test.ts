import { act, renderHook } from '@testing-library/react-native';
import { usePrivacySettings } from '@/hooks/use-privacy-settings';
import { userService, type PrivacySettings } from '@/services';
import { deferred } from '../helpers/deferred';

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getPrivacySettings: jest.fn(), updatePrivacySettings: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;
const LOAD_ERROR = 'Could not load your privacy settings. Please try again.';
const SAVE_ERROR = 'Could not save this setting. Please try again.';
const ALL_ON: PrivacySettings = { showListeningNow: true, showRecentlyPlayed: true };
const privacy = (patch: Partial<PrivacySettings> = {}): PrivacySettings => ({
  ...ALL_ON,
  ...patch,
});

beforeEach(() => {
  svc.getPrivacySettings.mockReset().mockResolvedValue(ALL_ON);
  svc.updatePrivacySettings.mockReset().mockImplementation(async (patch) => privacy(patch));
});

const run = (fn: () => void) =>
  act(async () => {
    fn();
  });

async function mount() {
  const hook = await renderHook(() => usePrivacySettings());
  await act(async () => {});
  return hook;
}

describe('usePrivacySettings: loading', () => {
  it('is loading until the settings arrive', async () => {
    const request = deferred<PrivacySettings>();
    svc.getPrivacySettings.mockReturnValue(request.promise);
    const { result } = await mount();
    expect(result.current.loading).toBe(true);
    expect(result.current.settings).toBeNull();
    await act(async () => request.resolve(privacy({ showRecentlyPlayed: false })));
    expect(result.current.loading).toBe(false);
    expect(result.current.settings).toEqual(privacy({ showRecentlyPlayed: false }));
    expect(result.current.error).toBeNull();
    expect(result.current.saveError).toBeNull();
  });

  it('reports a load error and recovers with retry', async () => {
    svc.getPrivacySettings.mockRejectedValueOnce(new Error('x'));
    const { result } = await mount();
    expect(result.current.loading).toBe(false);
    expect(result.current.settings).toBeNull();
    expect(result.current.error).toBe(LOAD_ERROR);

    await run(() => result.current.retry());
    expect(result.current.error).toBeNull();
    expect(result.current.settings).toEqual(ALL_ON);
  });

  it('ignores changes made before the settings are loaded', async () => {
    svc.getPrivacySettings.mockReturnValue(new Promise(() => {}));
    const { result } = await mount();
    await run(() => result.current.setSetting('showListeningNow', false));
    expect(svc.updatePrivacySettings).not.toHaveBeenCalled();
  });
});

describe('usePrivacySettings: saving', () => {
  it('shows the new value before the server answers and sends only that setting', async () => {
    svc.updatePrivacySettings.mockReturnValue(new Promise(() => {}));
    const { result } = await mount();
    await run(() => result.current.setSetting('showListeningNow', false));
    expect(result.current.settings).toEqual(privacy({ showListeningNow: false }));
    expect(svc.updatePrivacySettings).toHaveBeenCalledTimes(1);
    expect(svc.updatePrivacySettings).toHaveBeenCalledWith({ showListeningNow: false });
  });

  it('goes back and reports the error when saving fails', async () => {
    svc.updatePrivacySettings.mockRejectedValueOnce(new Error('x'));
    const { result } = await mount();
    await run(() => result.current.setSetting('showRecentlyPlayed', false));
    expect(result.current.settings).toEqual(ALL_ON);
    expect(result.current.saveError).toBe(SAVE_ERROR);
  });

  it('clears the save error on the next change', async () => {
    svc.updatePrivacySettings.mockRejectedValueOnce(new Error('x'));
    const { result } = await mount();
    await run(() => result.current.setSetting('showRecentlyPlayed', false));
    await run(() => result.current.setSetting('showRecentlyPlayed', false));
    expect(result.current.saveError).toBeNull();
    expect(result.current.settings).toEqual(privacy({ showRecentlyPlayed: false }));
  });

  it('sends changes one at a time and keeps the newer choices on screen', async () => {
    const first = deferred<PrivacySettings>();
    const second = deferred<PrivacySettings>();
    svc.updatePrivacySettings
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result } = await mount();

    await run(() => result.current.setSetting('showListeningNow', false));
    await run(() => result.current.setSetting('showRecentlyPlayed', false));
    expect(svc.updatePrivacySettings).toHaveBeenCalledTimes(1);

    // The first answer does not know about the second change yet.
    await act(async () => first.resolve(privacy({ showListeningNow: false })));
    const both = { showListeningNow: false, showRecentlyPlayed: false };
    expect(result.current.settings).toEqual(both);
    expect(svc.updatePrivacySettings).toHaveBeenCalledTimes(2);
    expect(svc.updatePrivacySettings).toHaveBeenLastCalledWith({ showRecentlyPlayed: false });

    await act(async () => second.resolve(both));
    expect(result.current.settings).toEqual(both);
  });

  it('does not undo a newer choice when an older save fails', async () => {
    const first = deferred<PrivacySettings>();
    const second = deferred<PrivacySettings>();
    svc.updatePrivacySettings
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result } = await mount();

    await run(() => result.current.setSetting('showListeningNow', false));
    await run(() => result.current.setSetting('showListeningNow', true));
    await act(async () => first.reject(new Error('x')));
    expect(result.current.settings?.showListeningNow).toBe(true);

    await act(async () => second.resolve(ALL_ON));
    expect(result.current.settings).toEqual(ALL_ON);
  });

  it('goes back to the last saved value when a later save fails', async () => {
    const { result } = await mount();
    svc.updatePrivacySettings.mockResolvedValueOnce(privacy({ showListeningNow: false }));
    await run(() => result.current.setSetting('showListeningNow', false));

    svc.updatePrivacySettings.mockRejectedValueOnce(new Error('x'));
    await run(() => result.current.setSetting('showListeningNow', true));
    expect(result.current.settings?.showListeningNow).toBe(false);
    expect(result.current.saveError).toBe(SAVE_ERROR);
  });

  it('only goes back for the setting that failed', async () => {
    const first = deferred<PrivacySettings>();
    svc.updatePrivacySettings.mockReturnValueOnce(first.promise);
    const { result } = await mount();
    // The server keeps the first setting on, because that save fails.
    svc.updatePrivacySettings.mockResolvedValueOnce(privacy({ showRecentlyPlayed: false }));

    await run(() => result.current.setSetting('showListeningNow', false));
    await run(() => result.current.setSetting('showRecentlyPlayed', false));
    await act(async () => first.reject(new Error('x')));

    expect(result.current.settings).toEqual(privacy({ showRecentlyPlayed: false }));
  });
});
