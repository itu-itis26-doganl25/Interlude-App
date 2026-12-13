// WBS-4.4: followers and following, for the signed-in user or anyone else (FR-45, FR-46).

import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { FollowButton } from './FollowButton';
import { getFollowers, getFollowing } from './followApi';
import { PeopleList } from './PeopleList';

const KINDS = {
  followers: { title: 'Followers', load: getFollowers, emptyText: 'No followers yet.' },
  following: { title: 'Following', load: getFollowing, emptyText: 'Not following anyone yet.' },
} as const;

type Kind = keyof typeof KINDS;

export function FollowListPage({ kind }: { kind: Kind }) {
  const { userId } = useParams();
  const { session } = useSession();
  const viewerId = session.status === 'authenticated' ? session.userId : '';
  const id = userId ?? viewerId;
  // A new key starts a fresh list when the URL moves to another person or list.
  return <FollowList key={`${kind}-${id}`} kind={kind} id={id} viewerId={viewerId} own={!userId} />;
}

function FollowList({ kind, id, viewerId, own }: {
  kind: Kind;
  id: string;
  viewerId: string;
  own: boolean;
}) {
  const { title, load, emptyText } = KINDS[kind];
  const loadPage = useCallback((page: number) => load(id, page), [load, id]);

  return (
    <PeopleList
      title={title}
      load={loadPage}
      emptyText={emptyText}
      backTo={own ? paths.profile : links.user(id)}
      action={(person) => String(person.id) !== viewerId && (
        <FollowButton userId={person.id} name={person.display_name || person.username}
          following={person.is_following} />
      )}
    />
  );
}
