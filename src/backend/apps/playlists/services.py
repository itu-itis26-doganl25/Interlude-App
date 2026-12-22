from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework.exceptions import APIException

from apps.catalogue.models import Song

from .models import Playlist, PlaylistItem


class SongAlreadyInPlaylist(APIException):
    status_code = 409
    default_detail = "This song is already in the playlist."
    default_code = "song_already_in_playlist"


def append_new_songs(playlist: Playlist, songs: list[Song]) -> tuple[list[PlaylistItem], int]:
    """
    Add the songs at the end, in the given order, leaving out those already in
    the playlist (adding an album twice makes no duplicates). Returns the new
    items and how many songs were skipped. One lock for the whole batch.
    """
    with transaction.atomic():
        Playlist.objects.select_for_update().filter(pk=playlist.pk).first()
        present = set(playlist.items.values_list("song_id", flat=True))
        new = [song for song in dict.fromkeys(songs) if song.id not in present]
        last = playlist.items.aggregate(last=Max("position"))["last"]
        start = 0 if last is None else last + 1
        items = PlaylistItem.objects.bulk_create(
            PlaylistItem(playlist=playlist, song=song, position=start + offset)
            for offset, song in enumerate(new)
        )
        if items:
            Playlist.objects.filter(pk=playlist.pk).update(updated_at=timezone.now())
    return items, len(songs) - len(items)


def append_song(playlist: Playlist, song: Song) -> PlaylistItem:
    """
    Add a song at the end. The playlist row is locked first, so of two concurrent adds
    of the same song the second one sees the first and is refused, and two different
    songs cannot take the same position. Raises SongAlreadyInPlaylist.
    """
    with transaction.atomic():
        Playlist.objects.select_for_update().filter(pk=playlist.pk).first()
        if playlist.items.filter(song=song).exists():
            raise SongAlreadyInPlaylist
        last = playlist.items.aggregate(last=Max("position"))["last"]
        item = PlaylistItem.objects.create(
            playlist=playlist, song=song, position=0 if last is None else last + 1
        )
        # Bump updated_at so "recently changed" ordering in the UI stays correct.
        Playlist.objects.filter(pk=playlist.pk).update(updated_at=item.added_at)
    return item
