import { useCallback, useEffect, useRef, useState } from 'react';
import { imagePickerService, userService, type PickedImage, type UserProfile } from '@/services';
import type { User } from '@/types/models';
import {
  validateProfileForm,
  type ProfileForm,
  type ProfileFormErrors,
} from '@/utils/profile-validation';

const LOAD_ERROR = 'Could not load your profile. Please try again.';
const SAVE_ERROR = 'Could not save your profile. Please try again.';
const PICK_ERROR = 'Could not open your photos. Please try again.';
const SIZE_ERROR = 'Choose an image smaller than 5 MB.';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/** `key` only keeps each row's fields together while links are added and removed. */
export interface LinkDraft {
  key: number;
  label: string;
  url: string;
}

interface Draft {
  displayName: string;
  bio: string;
  links: LinkDraft[];
}

const toDraft = (profile: UserProfile): Draft => ({
  displayName: profile.user.displayName,
  bio: profile.bio ?? '',
  links: profile.links.map((link, key) => ({ key, label: link.label, url: link.url })),
});

const toForm = (draft: Draft): ProfileForm => ({
  displayName: draft.displayName,
  bio: draft.bio,
  links: draft.links.map(({ label, url }) => ({ label, url })),
});

const NO_ERRORS: ProfileFormErrors = { links: [] };

/**
 * Not built on useProfile on purpose: that one reloads on focus, which would
 * overwrite what is being typed.
 */
export function useEditProfile(userId: string, onSaved: (user: User) => void) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** undefined: unchanged. null: to be removed. */
  const [avatar, setAvatar] = useState<PickedImage | null | undefined>(undefined);
  const [errors, setErrors] = useState<ProfileFormErrors>(NO_ERRORS);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef({ saving: false, picking: false });
  const nextKeyRef = useRef(1000);

  useEffect(() => {
    let active = true;
    userService.getProfile(userId).then(
      (loaded) => {
        if (!active) return;
        setProfile(loaded);
        setDraft(toDraft(loaded));
        setLoading(false);
      },
      () => {
        if (!active) return;
        setLoadError(LOAD_ERROR);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [userId, attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setAttempt((value) => value + 1);
  }, []);

  const originalAvatar = profile?.user.avatarUrl ?? null;
  const photoUri = avatar === undefined ? originalAvatar : (avatar?.uri ?? null);
  const dirty =
    !!profile &&
    !!draft &&
    (avatar !== undefined ||
      JSON.stringify(toForm(draft)) !== JSON.stringify(toForm(toDraft(profile))));

  const change = (patch: Partial<Draft>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  const changeLink = (key: number, patch: Partial<Omit<LinkDraft, 'key'>>) =>
    setDraft((current) =>
      current
        ? {
            ...current,
            links: current.links.map((l) => (l.key === key ? { ...l, ...patch } : l)),
          }
        : current,
    );

  const addLink = () => {
    nextKeyRef.current += 1;
    const link = { key: nextKeyRef.current, label: '', url: '' };
    setDraft((current) => (current ? { ...current, links: [...current.links, link] } : current));
  };

  const removeLink = (index: number) => {
    if (!draft) return;
    change({ links: draft.links.filter((_, i) => i !== index) });
    // Errors are matched to links by position.
    setErrors((current) => ({ ...current, links: current.links.filter((_, i) => i !== index) }));
  };

  const pickPhoto = async () => {
    if (busyRef.current.picking) return;
    busyRef.current.picking = true;
    setPhotoError(null);
    try {
      const image = await imagePickerService.pickAvatar();
      if (!image) return;
      if (image.fileSize !== null && image.fileSize > MAX_AVATAR_BYTES) setPhotoError(SIZE_ERROR);
      else setAvatar(image);
    } catch {
      setPhotoError(PICK_ERROR);
    } finally {
      busyRef.current.picking = false;
    }
  };

  const removePhoto = () => {
    setPhotoError(null);
    // Without an earlier photo there is nothing to remove on the server.
    setAvatar(originalAvatar ? null : undefined);
  };

  const save = async () => {
    if (!draft || !dirty || busyRef.current.saving) return;
    const result = validateProfileForm(toForm(draft));
    setErrors(result.errors);
    setSaveError(null);
    if (!result.values) return;

    busyRef.current.saving = true;
    setSaving(true);
    try {
      const user = await userService.updateMyProfile({
        ...result.values,
        ...(avatar === undefined
          ? {}
          : { avatar: avatar && { uri: avatar.uri, mimeType: avatar.mimeType } }),
      });
      onSaved(user);
      setSaved(true);
    } catch {
      setSaveError(SAVE_ERROR);
      setSaving(false);
      busyRef.current.saving = false;
    }
  };

  return {
    profile,
    draft,
    loading,
    loadError,
    retry,
    photoUri,
    pickPhoto,
    removePhoto,
    change,
    changeLink,
    addLink,
    removeLink,
    errors,
    photoError,
    saveError,
    saving,
    saved,
    dirty,
    save,
  };
}
