import { useCallback, useEffect, useRef, useState } from 'react';
import { userService, type PrivacySettings } from '@/services';

const LOAD_ERROR = 'Could not load your privacy settings. Please try again.';
const SAVE_ERROR = 'Could not save this setting. Please try again.';

interface Change {
  key: keyof PrivacySettings;
  value: boolean;
}

/**
 * Changes show at once and are saved one after another. What is on screen is always
 * the last answer of the server with the still unsaved changes on top, so a failed
 * save never undoes a newer choice.
 */
export function usePrivacySettings() {
  const [settings, setSettings] = useState<PrivacySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const savedRef = useRef<PrivacySettings | null>(null);
  const pendingRef = useRef<Change[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const show = useCallback(() => {
    const saved = savedRef.current;
    if (!saved) return;
    const next = { ...saved };
    for (const change of pendingRef.current) next[change.key] = change.value;
    setSettings(next);
  }, []);

  useEffect(() => {
    let active = true;
    userService.getPrivacySettings().then(
      (loaded) => {
        if (!active) return;
        savedRef.current = loaded;
        show();
        setLoading(false);
      },
      () => {
        if (!active) return;
        setError(LOAD_ERROR);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, show]);

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  const setSetting = useCallback(
    (key: keyof PrivacySettings, value: boolean) => {
      if (!savedRef.current) return;
      const change: Change = { key, value };
      pendingRef.current = [...pendingRef.current, change];
      setSaveError(null);
      show();

      const finish = () => {
        pendingRef.current = pendingRef.current.filter((item) => item !== change);
      };
      queueRef.current = queueRef.current.then(async () => {
        try {
          savedRef.current = await userService.updatePrivacySettings({ [key]: value });
          finish();
        } catch {
          finish();
          // A newer choice for the same setting is still on its way, so this one no longer matters.
          if (!pendingRef.current.some((item) => item.key === key)) setSaveError(SAVE_ERROR);
        }
        show();
      });
    },
    [show],
  );

  return { settings, loading, error, saveError, retry, setSetting };
}
