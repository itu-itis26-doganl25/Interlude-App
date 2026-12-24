// The picture on the sidebar's account card: the signed-in user's profile picture,
// or the first letter of their username when they have none or it fails to load.

import { useEffect, useState } from 'react';
import { getMyProfile, onMyProfileChanged } from '../features/profiles/api';
import { Icon } from './Icon';

export function SidebarAvatar({ userId, name }: { userId: string; name?: string }) {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  // The picture comes from the profile, not the session; reload it when the profile is saved.
  useEffect(() => {
    let current = true;
    const load = () => {
      getMyProfile().then(
        (profile) => { if (current) setAvatarUrl(profile.user.avatar_url); },
        () => { /* keep the initial */ },
      );
    };
    load();
    const stop = onMyProfileChanged(load);
    return () => { current = false; stop(); };
  }, [userId]);

  if (avatarUrl && avatarUrl !== failedUrl) {
    return <img className="sidebar-account-avatar" src={avatarUrl} alt="" onError={() => setFailedUrl(avatarUrl)} />;
  }
  return (
    <span className="sidebar-account-avatar" aria-hidden="true">
      {name ? name.charAt(0).toUpperCase() : <Icon name="user" />}
    </span>
  );
}
