"""
Account deletion (WBS-4.5, FR-63). The rule:

- Deleted with the account (database CASCADE): follows in both directions, likes, saved albums
  and playlists, own playlists, hosted rooms with their chat, own chat messages, room
  memberships and join requests, copyright reports the user filed. For a musician also their
  songs and albums, which removes those songs from other users' playlists and play history.
- Kept but anonymized (SET_NULL): the user's listening events, so play counts and trends stay
  correct; copyright reports the user filed, so open complaints are still reviewed; reports
  the user handled as an admin.
- Files (avatar, playlist covers; a musician's audio files and covers) are deleted from
  storage once the database change is committed.
- Login tokens (JWT) are blacklisted first, so a refresh token issued before cannot be used.
"""

from django.db import transaction
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.catalogue.models import Album, Song
from apps.playlists.models import Playlist


def _stored_files(user) -> list:
    """Every file stored for this account, as (storage, name) pairs."""
    fields = [user.avatar]
    for song in Song.objects.filter(artist=user):
        fields += [song.audio_file, song.cover]
    fields += [album.cover for album in Album.objects.filter(artist=user)]
    fields += [playlist.cover for playlist in Playlist.objects.filter(owner=user)]
    return [(field.storage, field.name) for field in fields if field]


@transaction.atomic
def delete_account(user) -> None:
    files = _stored_files(user)
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)

    user.delete()

    def remove_files():
        for storage, name in files:
            storage.delete(name)

    # Only once the rows are really gone: if the transaction rolls back, the files stay.
    transaction.on_commit(remove_files)