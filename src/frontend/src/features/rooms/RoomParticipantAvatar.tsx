// Participant pictures: fall back to the profile API if an older room response
// omits the avatar or a signed media URL no longer loads.
import { useEffect, useState } from 'react';
import { getProfile } from '../profiles/api';
import type { Person } from '../profiles/api';
import { Avatar } from '../profiles/Avatar';
import type { RoomUser } from './api';

export function RoomParticipantAvatar({ user }: { user: RoomUser }) {
  const url = user.avatar_url;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<{
    source: string | undefined;
    person: Person;
  } | null>(null);
  const source = url ?? undefined;

  useEffect(() => {
    // An explicit null means there is no uploaded avatar. Only an omitted
    // field or a failed image needs the fallback request.
    if (url === null || (url !== undefined && url !== failedUrl)) return;
    let active = true;
    void getProfile(user.id).then((profile) => {
      if (active && profile?.user?.id === user.id) setRecovered({ source, person: profile.user });
    }).catch(() => {
      // Keep the initials if the profile or its storage is unavailable.
    });
    return () => { active = false; };
  }, [user.id, source, url, failedUrl]);

  const person = url !== null && recovered && recovered.source === source
    ? recovered.person
    : {
        username: user.username,
        display_name: user.display_name ?? '',
        avatar_url: url ?? null,
      };

  return (
    <Avatar
      person={person}
      onImageError={() => { if (url) setFailedUrl(url); }}
    />
  );
}
