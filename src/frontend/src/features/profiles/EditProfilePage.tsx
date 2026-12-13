// Owner: C (Sudenaz). Edit the signed-in user's profile (WBS-4.2, FR-12, UC-05).

import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { paths } from '../../app/paths';
import { ApiError } from '../../lib/api/client';
import { getFieldErrors } from '../auth/api';
import { FormField } from '../auth/FormField';
import { getMyProfile, updateMyProfile } from './api';
import type { Profile, ProfileLink, ProfileUpdate } from './api';
import { Avatar } from './Avatar';
import { ErrorState, LoadingState } from '../catalogue/shared';

const MAX_BIO = 160;
const MAX_LINKS = 5;
const AVATAR_TYPES = 'image/jpeg,image/png,image/webp';

type FieldName = 'display_name' | 'bio' | 'links' | 'avatar';
type EditErrors = Partial<Record<FieldName, string>>;
type EditValues = { displayName: string; bio: string; links: ProfileLink[] };

/** Quick checks in the browser; the server stays the final judge. */
function validate({ displayName, bio, links }: EditValues, isMusician: boolean): EditErrors {
  const errors: EditErrors = {};
  if (displayName.length < 2 || displayName.length > 40) errors.display_name = 'Use 2–40 characters.';
  if (bio.length > MAX_BIO) errors.bio = `Use at most ${MAX_BIO} characters.`;
  if (isMusician && links.some((link) => !link.label || link.label.length > 30 || !/^https?:\/\/\S+$/i.test(link.url))) {
    errors.links = 'Each link needs a label (up to 30 characters) and an address starting with http:// or https://.';
  }
  return errors;
}

function serverErrors(error: unknown): { fields: EditErrors; form: string | null } {
  const fieldErrors = getFieldErrors(error);
  if (fieldErrors) {
    const fields: EditErrors = {};
    for (const name of ['display_name', 'bio', 'links', 'avatar'] as const) {
      if (fieldErrors[name]?.length) fields[name] = fieldErrors[name][0];
    }
    if (fieldErrors.remove_avatar?.length) fields.avatar = fieldErrors.remove_avatar[0];
    const form = fieldErrors.non_field_errors?.[0] ?? null;
    if (Object.keys(fields).length > 0 || form) return { fields, form };
  }
  if (error instanceof ApiError && error.status === 400) return { fields: {}, form: error.message };
  return { fields: {}, form: 'Your changes could not be saved. Please try again.' };
}

export function EditProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((loaded) => {
        if (!cancelled) setProfile(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function retry() {
    setLoadFailed(false);
    setAttempt((count) => count + 1);
  }

      return (
    <section className="page-container cat-page" aria-labelledby="edit-title">
      <div className="page-eyebrow"><span className="eyebrow-line" />YOUR SPACE</div>
      <h1 id="edit-title" className="page-heading">Edit profile</h1>
      <p className="page-lede">Choose how other listeners see you.</p>
      {loadFailed && <ErrorState message="Your profile could not be loaded." onRetry={retry} />}
      {!loadFailed && !profile && <LoadingState label="Loading profile…" />}
      {/* The form starts only once the profile is here, so its fields start from the real values. */}
      {profile && <EditProfileForm profile={profile} />}
    </section>
  );
}

function EditProfileForm({ profile }: { profile: Profile }) {
  const navigate = useNavigate();
  const isMusician = profile.user.role === 'musician';

  const [displayName, setDisplayName] = useState(profile.user.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [links, setLinks] = useState<ProfileLink[]>(profile.links);
  const [avatar, setAvatar] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [errors, setErrors] = useState<EditErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Free the preview's memory when it is replaced or the page closes.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const shown = {
    ...profile.user,
    avatar_url: preview ?? (removeAvatar ? null : profile.user.avatar_url),
  };

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setAvatar(file);
    setRemoveAvatar(false);
    setPreview(URL.createObjectURL(file));
  }

  function handleRemoveAvatar() {
    setAvatar(null);
    setPreview(null);
    setRemoveAvatar(true);
  }

  function updateLink(index: number, field: keyof ProfileLink, value: string) {
    setLinks((current) => current.map((link, i) => (i === index ? { ...link, [field]: value } : link)));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: EditValues = {
      displayName: displayName.trim(),
      bio: bio.trim(),
      links: links.map((link) => ({ label: link.label.trim(), url: link.url.trim() })),
    };
    const nextErrors = validate(values, isMusician);
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    const changes: ProfileUpdate = { display_name: values.displayName, bio: values.bio };
    if (isMusician) changes.links = values.links;
    if (avatar) changes.avatar = avatar;
    else if (removeAvatar) changes.remove_avatar = true;

    setSaving(true);
    try {
      await updateMyProfile(changes);
      // replace: the Back button should not return to a form that was already saved.
      navigate(paths.profile, { replace: true, state: { saved: true } });
    } catch (error) {
      const result = serverErrors(error);
      setErrors(result.fields);
      setFormError(result.form);
      setSaving(false);
    }
  }

    return (
    <>
      {formError && <p className="auth-banner auth-banner-error" role="alert">{formError}</p>}

      <form className="profile-edit-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <section className="profile-edit-section" aria-labelledby="edit-picture-title">
          <h2 id="edit-picture-title">Profile picture</h2>
          <div className="profile-edit-avatar">
            <Avatar person={shown} size="large" />
            <div className="profile-edit-avatar-actions">
              <label className="button button-ghost">
                Choose a picture
                <input type="file" accept={AVATAR_TYPES} className="visually-hidden" onChange={handleAvatarChange} />
              </label>
              {shown.avatar_url && (
                <button type="button" className="profile-edit-link-button" onClick={handleRemoveAvatar}>
                  Remove picture
                </button>
              )}
              <small>JPEG, PNG or WebP.</small>
            </div>
          </div>
          {errors.avatar && <p className="auth-field-error">{errors.avatar}</p>}
        </section>

        <section className="profile-edit-section" aria-labelledby="edit-about-title">
          <h2 id="edit-about-title">About you</h2>
          <FormField
            id="edit-display-name"
            label="Display name"
            autoComplete="nickname"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            error={errors.display_name}
          />
          <div className="auth-field">
            <label htmlFor="edit-bio">Bio</label>
            <textarea
              id="edit-bio"
              rows={3}
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              aria-invalid={errors.bio ? true : undefined}
              aria-describedby="edit-bio-count"
            />
            <small id="edit-bio-count" className="profile-edit-count">{bio.length}/{MAX_BIO}</small>
            {errors.bio && <p className="auth-field-error">{errors.bio}</p>}
          </div>
        </section>

        {isMusician && (
          <section className="profile-edit-section" aria-labelledby="edit-links-title">
            <h2 id="edit-links-title">Links</h2>
            {links.map((link, index) => (
              // The inputs are controlled, so their values follow the list even with index keys.
              <div key={index} className="profile-edit-link">
                <input
                  aria-label={`Link ${index + 1} label`}
                  placeholder="Label"
                  value={link.label}
                  onChange={(event) => updateLink(index, 'label', event.target.value)}
                />
                <input
                  aria-label={`Link ${index + 1} address`}
                  type="url"
                  placeholder="https://"
                  value={link.url}
                  onChange={(event) => updateLink(index, 'url', event.target.value)}
                />
                <button
                  type="button"
                  className="profile-edit-link-button"
                  aria-label={`Remove link ${index + 1}`}
                  onClick={() => setLinks((current) => current.filter((_, i) => i !== index))}
                >
                  Remove
                </button>
              </div>
            ))}
            {links.length < MAX_LINKS && (
              <button
                type="button"
                className="profile-edit-link-button"
                onClick={() => setLinks((current) => [...current, { label: '', url: '' }])}
              >
                Add a link
              </button>
            )}
            {errors.links && <p className="auth-field-error">{errors.links}</p>}
          </section>
        )}

        <div className="profile-edit-actions">
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <Link to={paths.profile} className="button button-ghost">Cancel</Link>
        </div>
      </form>
    </>
  );
}