"""
seed_demo_genres: local development only, and it never touches a real song's audio file.
"""

from io import StringIO

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import CommandError, call_command, load_command_class

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Song

pytestmark = pytest.mark.django_db(transaction=True)  # --clear deletes files on commit

AZURE_STORAGES = {
    "default": {"BACKEND": "storages.backends.azure_storage.AzureStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}


def run(*args):
    call_command("seed_demo_genres", *args, stdout=StringIO())


def demo_songs():
    return Song.objects.filter(artist__username="demo_artist")


@pytest.fixture
def debug(settings):
    settings.DEBUG = True


@pytest.fixture
def real_song(musician):
    """A musician's own song with its own audio file."""
    return Song.objects.create(
        title="Real", artist=musician, audio_file=ContentFile(b"real audio", name="real.mp3"),
        rights_confirmed=True, is_published=True,
    )


def test_refuses_with_debug_off(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError, match="local development"):
        run()
    with pytest.raises(CommandError):
        run("--clear")
    assert not User.objects.filter(username__startswith="demo_").exists()


def test_refuses_when_media_is_in_azure_even_with_debug_on(debug, settings):
    settings.STORAGES = AZURE_STORAGES  # staging / production
    with pytest.raises(CommandError, match="Azure"):
        run()
    assert not User.objects.filter(username__startswith="demo_").exists()


def test_there_is_no_force_option():
    # Checked on the parser: argparse would read "--force" as Django's own --force-color.
    parser = load_command_class("apps.analytics", "seed_demo_genres").create_parser(
        "manage.py", "seed_demo_genres"
    )
    assert {action.dest for action in parser._actions}.isdisjoint({"force", "allow_force"})


def test_demo_songs_have_their_own_audio_files(debug, real_song):
    run()

    songs = list(demo_songs())
    assert len(songs) == 19
    files = {song.audio_file.name for song in songs}
    assert len(files) == 19 and real_song.audio_file.name not in files
    assert all(default_storage.exists(name) for name in files)
    assert all(song.duration_seconds == 10 for song in songs)  # read from the file itself
    assert ListeningEvent.objects.filter(song__in=songs).count() == 224


def test_deleting_a_demo_song_keeps_the_real_songs_file(debug, real_song, api_client):
    run()
    demo = demo_songs().first()
    admin = User.objects.create_user(
        username="admin1", email="admin1@example.com", role=User.Role.ADMIN
    )
    api_client.force_authenticate(admin)

    assert api_client.delete(f"/api/catalogue/songs/{demo.pk}/").status_code == 204

    assert not default_storage.exists(demo.audio_file.name)
    assert default_storage.exists(real_song.audio_file.name)


def test_clear_removes_demo_data_and_its_files(debug, real_song):
    run()
    files = [song.audio_file.name for song in demo_songs()]

    run("--clear")

    assert not User.objects.filter(username__startswith="demo_").exists()
    assert not demo_songs().exists()
    assert not any(default_storage.exists(name) for name in files)
    assert default_storage.exists(real_song.audio_file.name)


def test_clear_keeps_a_real_file_that_older_demo_songs_shared(debug, real_song):
    # What older versions of the command made: demo songs pointing at a real song's file.
    artist = User.objects.create_user(
        username="demo_artist", email="demo_artist@example.com", role=User.Role.MUSICIAN
    )
    Song.objects.create(title="Old demo", artist=artist, audio_file=real_song.audio_file.name)

    run("--clear")

    assert not demo_songs().exists()
    assert default_storage.exists(real_song.audio_file.name)
    real_song.refresh_from_db()
    assert real_song.audio_file.name
