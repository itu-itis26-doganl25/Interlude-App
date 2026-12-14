"""
Demo data for the search page's popular genres: a demo artist with published songs
in 12 genres, and plays from demo listeners spread over the last 30 days, so the
genre grid has a clear ranking to show.

    python manage.py seed_demo_genres          # (re)create the demo data
    python manage.py seed_demo_genres --clear  # remove it again

Everything hangs off the demo accounts (usernames starting with "demo_"), so
--clear removes it all: deleting the artist deletes their songs and those songs'
plays. Nothing is uploaded: the demo songs reuse an existing song's audio file, so
they play if that file does (and show up in the catalogue and trending too).
Only runs with DEBUG on, unless --force is given.
"""

import random
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Genre, Song

ARTIST = "demo_artist"
LISTENERS = ["demo_listener_1", "demo_listener_2", "demo_listener_3"]
PLACEHOLDER_AUDIO = "audio/demo/placeholder.mp3"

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


class Command(BaseCommand):
    help = "Create (or with --clear remove) demo songs and plays for the popular genres grid."

    def add_arguments(self, parser):
        parser.add_argument("--clear", action="store_true", help="Remove the demo data.")
        parser.add_argument("--force", action="store_true", help="Run even with DEBUG off.")

    def handle(self, *args, clear=False, force=False, **options):
        if not settings.DEBUG and not force:
            raise CommandError("Demo data is for local development; use --force to run anyway.")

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
        count = demo.count()
        demo.delete()  # cascades to the artist's songs and their plays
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
        # Reuse a real song's audio so demo songs can play; nothing new is uploaded.
        source = Song.objects.filter(is_published=True).exclude(audio_file="").first()
        audio = source.audio_file.name if source else PLACEHOLDER_AUDIO
        duration = (source.duration_seconds if source else None) or 180
        mime_type = (source.mime_type if source else "") or "audio/mpeg"

        rng = random.Random(7)  # same demo every time
        now = timezone.now()
        song_count = play_count = 0
        for genre_name, titles, plays in CATALOGUE:
            genre = _genre(genre_name)
            songs = []
            for title in titles:
                song = Song.objects.create(
                    title=title, artist=artist, audio_file=audio,
                    duration_seconds=duration, mime_type=mime_type,
                    rights_confirmed=True, is_published=True,
                )
                song.genres.add(genre)
                songs.append(song)
            song_count += len(songs)

            for _ in range(plays):
                event = ListeningEvent.objects.create(
                    song=rng.choice(songs), user=rng.choice(listeners),
                    event_type=ListeningEvent.EventType.COMPLETE,
                    position_seconds=duration,
                )
                # created_at is auto_now_add, so spread the plays afterwards.
                when = now - timedelta(days=rng.randint(0, 27), hours=rng.randint(0, 23))
                ListeningEvent.objects.filter(pk=event.pk).update(created_at=when)
            play_count += plays
        return song_count, play_count
