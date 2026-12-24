import pytest
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError

from apps.catalogue.models import Album, Song, audio_upload_path

from .media_samples import wav

pytestmark = pytest.mark.django_db


def audio(name="track.wav", seconds=1):
    """Real, parseable audio: uploads are checked by content, not just by name."""
    return wav(name, seconds)


def test_song_saves_file_metadata(musician):
    upload = audio(seconds=2)
    song = Song.objects.create(title="Intro", artist=musician, audio_file=upload)
    # Metadata is read from the file content, not from the client
    assert song.file_size == upload.size
    assert song.duration_seconds == 2
    assert song.mime_type in ("audio/wav", "audio/wave")
    assert song.audio_file.name.startswith(f"audio/{musician.id}/")


def test_save_does_not_fail_on_unreadable_audio(musician):
    """Validators reject bad files; save() itself only records what it can."""
    junk = SimpleUploadedFile("track.mp3", b"\x00" * 1024, content_type="audio/mpeg")
    song = Song.objects.create(title="Junk", artist=musician, audio_file=junk)
    assert song.file_size == 1024
    assert song.duration_seconds is None
    assert song.mime_type == ""


def test_upload_path_hides_original_filename(musician):
    song = Song(artist=musician)
    path = audio_upload_path(song, "My Secret Demo.MP3")
    assert "Secret" not in path
    assert path.endswith(".mp3")


def test_rejects_non_audio_extension(musician):
    song = Song(title="Bad", artist=musician, audio_file=audio(name="virus.exe"))
    with pytest.raises(ValidationError) as exc:
        song.full_clean()
    assert "audio_file" in exc.value.message_dict


def test_rejects_fake_audio_content(musician):
    fake = SimpleUploadedFile("song.mp3", b"not audio" * 100, content_type="audio/mpeg")
    song = Song(title="Fake", artist=musician, audio_file=fake)
    with pytest.raises(ValidationError) as exc:
        song.full_clean()
    assert "audio_file" in exc.value.message_dict


def test_rejects_too_large_audio(musician, settings):
    settings.MAX_AUDIO_UPLOAD_MB = 0  # any real file is now too large
    song = Song(title="Big", artist=musician, audio_file=audio())
    with pytest.raises(ValidationError) as exc:
        song.full_clean()
    assert "audio_file" in exc.value.message_dict


def test_song_cannot_join_another_artists_album(musician, other_musician):
    album = Album.objects.create(title="Theirs", artist=other_musician)
    song = Song(title="Mine", artist=musician, album=album, audio_file=audio())
    with pytest.raises(ValidationError) as exc:
        song.full_clean()
    assert "album" in exc.value.message_dict


def test_cannot_publish_without_rights(musician):
    song = Song(title="X", artist=musician, audio_file=audio(), is_published=True)
    with pytest.raises(ValidationError):
        song.full_clean()
    with pytest.raises(IntegrityError):
        song.save()


def test_track_numbers_unique_within_album(musician):
    album = Album.objects.create(title="LP", artist=musician)
    Song.objects.create(title="A", artist=musician, album=album, track_number=1, audio_file=audio())
    with pytest.raises(IntegrityError):
        Song.objects.create(
            title="B", artist=musician, album=album, track_number=1, audio_file=audio()
        )


def test_deleting_album_keeps_songs(musician):
    album = Album.objects.create(title="LP", artist=musician)
    song = Song.objects.create(title="A", artist=musician, album=album, audio_file=audio())
    album.delete()
    song.refresh_from_db()
    assert song.album is None
