"""
Demo data for the search page's popular genres: a demo artist with published songs
in 12 genres, and plays from demo listeners spread over the last 30 days, so the
genre grid has a clear ranking to show.

    python manage.py seed_demo_genres          # (re)create the demo data
    python manage.py seed_demo_genres --clear  # remove it again

Local development only. It refuses to run unless DEBUG is on, and also whenever
media is stored in Azure (staging and production), even with DEBUG on by mistake.
There is no override.

Everything hangs off the demo accounts (usernames starting with "demo_"), so
--clear removes it all: deleting the artist deletes their songs and those songs'
plays, and --clear then deletes the demo songs' audio files.

Each demo song gets its own short silent MP3, never another song's file. Deleting
a demo song (for example as an admin through the API) also deletes its file, so a
shared file would have taken a real song's audio with it. Demo data made by older
versions of this command does share a real song's file: --clear keeps any file
that a non-demo song still uses.
"""

import random
from datetime import timedelta

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Genre, Song

ARTIST = "demo_artist"
LISTENERS = ["demo_listener_1", "demo_listener_2", "demo_listener_3"]

# Silent audio for the demo songs: MPEG-1 Layer III frames (128 kbps, 44.1 kHz,
# mono), ~26 ms each. 10 seconds is about 160 KB per song.
_MP3_FRAME = b"\xff\xfb\x90\xc4" + b"\x00" * 413
DEMO_AUDIO_SECONDS = 10
DEMO_AUDIO = _MP3_FRAME * round(DEMO_AUDIO_SECONDS * 44100 / 1152)

# Genre, its demo song titles, and how many plays it gets (most popular first).
CATALOGUE = [
    ("Pop", ["Neon Hearts", "Sugar Rush", "Golden Hour"], 46),
    ("Hip-Hop", ["City Lights", "Late Night Cypher"], 38),
    ("Rock", ["Thunder Road", "Broken Strings"], 31),
    ("Electronic", ["Pulse", "Afterglow"], 27),
    ("R&B", ["Velvet"], 22),
    ("Indie", ["Paper Planes", "Small Town"], 18),
    ("Jazz", ["Blue Smoke"], 14),
    ("Lo-fi", ["Rainy Window", "Study Session"], 11),
    ("Classical", ["Nocturne in Grey"], 8),
    ("Soul", ["Sunday Morning"], 6),
    ("Folk", ["Riverbank"], 3),
    ("Metal", ["Iron Sky"], 0),  # songs but no plays: ranked by song count
]


def _genre(name: str) -> Genre:
    """The genre with this name (any case), created if the list doesn't have it."""
    return Genre.objects.filter(name__iexact=name).first() or Genre.objects.create(name=name)


def _media_in_azure() -> bool:
    """Staging and production keep media in Azure Blob Storage."""
    backend = settings.STORAGES.get("default", {}).get("BACKEND", "")
    return "azure" in backend.lower()


class Command(BaseCommand):
    help = "Local development only: create (or with --clear remove) demo songs and plays."

    def add_arguments(self, parser):
        parser.add_argument("--clear", action="store_true", help="Remove the demo data.")

    def handle(self, *args, clear=False, **options):
        if not settings.DEBUG:
            raise CommandError("Demo data is for local development only (DEBUG is off).")
        if _media_in_azure():
            raise CommandError(
                "Media is stored in Azure (staging or production): demo data is not allowed there."
            )

        with transaction.atomic():
            removed = self._clear()
            if clear:
                self.stdout.write(self.style.SUCCESS(f"Removed {removed} demo accounts."))
                return
            songs, plays = self._seed()
        self.stdout.write(self.style.SUCCESS(
            f"Created {songs} demo songs in {len(CATALOGUE)} genres and {plays} plays."
        ))

    def _clear(self) -> int:
        demo = User.objects.filter(username__in=[ARTIST, *LISTENERS])
        files = set(
            Song.objects.filter(artist__in=demo).exclude(audio_file="")
            .values_list("audio_file", flat=True)
        )
        # Older demo songs shared a real song's file: never delete one still in use.
        files -= set(
            Song.objects.exclude(artist__in=demo).filter(audio_file__in=files)
            .values_list("audio_file", flat=True)
        )
        count = demo.count()
        demo.delete()  # cascades to the artist's songs and their plays
        # Only once the rows are really gone, so a rollback keeps the files.
        transaction.on_commit(lambda: [default_storage.delete(name) for name in files])
        return count

    def _seed(self) -> tuple[int, int]:
        artist = User.objects.create_user(
            username=ARTIST, email=f"{ARTIST}@example.com", password=None,
            role=User.Role.MUSICIAN, display_name="Demo Artist",
        )
        listeners = [
            User.objects.create_user(
                username=name, email=f"{name}@example.com", password=None,
                role=User.Role.LISTENER,
            )
            for name in LISTENERS
        ]

        rng = random.Random(7)  # same demo every time
        now = timezone.now()
        song_count = play_count = 0
        for genre_name, titles, plays in CATALOGUE:
            genre = _genre(genre_name)
            songs = []
            for title in titles:
                # Its own file (Song.save reads its length and type): see the docstring.
                song = Song.objects.create(
                    title=title, artist=artist,
                    audio_file=ContentFile(DEMO_AUDIO, name="demo.mp3"),
                    rights_confirmed=True, is_published=True,
                )
                song.genres.add(genre)
                songs.append(song)
            song_count += len(songs)

            for _ in range(plays):
                event = ListeningEvent.objects.create(
                    song=rng.choice(songs), user=rng.choice(listeners),
                    event_type=ListeningEvent.EventType.COMPLETE,
                    position_seconds=DEMO_AUDIO_SECONDS,
                )
                # created_at is auto_now_add, so spread the plays afterwards.
                when = now - timedelta(days=rng.randint(0, 27), hours=rng.randint(0, 23))
                ListeningEvent.objects.filter(pk=event.pk).update(created_at=when)
            play_count += plays
        return song_count, play_count
