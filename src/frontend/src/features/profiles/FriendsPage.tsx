// WBS-4.4: people who follow each other with the signed-in user.

import { getFriends } from './followApi';
import { PeopleList } from './PeopleList';

export function FriendsPage() {
  return (
    <PeopleList
      title="Friends"
      load={getFriends}
      emptyText="No friends yet. Friends are people you follow who follow you back."
    />
  );
}
