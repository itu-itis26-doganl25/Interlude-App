"""The host adds songs to the room queue directly (WBS-9.6): no request needed."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.catalogue.models import Song
from apps.rooms import song_requests
from apps.rooms.models import QueuedSong, Room, RoomParticipant
from apps.rooms.services import NotHost, RoomClosed

pytestmark = pytest.mark.django_db


def make_song(artist, title, published=True):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(
        artist=artist, title=title, audio_file=audio,
        is_published=published, rights_confirmed=published,
    )


@pytest.fixture
def room(musician, listener):
    room = Room.objects.create(name="Friday", host=musician)
    RoomParticipant.objects.create(room=room, user=musician)
    RoomParticipant.objects.create(room=room, user=listener)
    return room


@pytest.fixture
def announced(monkeypatch):
    sent = []
    monkeypatch.setattr(song_requests.realtime, "queue_changed", sent.append)
    return sent


def test_host_adds_a_song_to_the_end_of_the_queue(
    room, musician, announced, django_capture_on_commit_callbacks
):
    first = make_song(musician, "First")
    second = make_song(musician, "Second")
    with django_capture_on_commit_callbacks(execute=True):
        song_requests.add_to_queue(room_id=room.id, host=musician, song_id=first.id)
        song_requests.add_to_queue(room_id=room.id, host=musician, song_id=second.id)

    queue = list(QueuedSong.objects.filter(room=room).order_by("added_at", "id"))
    assert [item.song.title for item in queue] == ["First", "Second"]
    assert all(item.requested_by == musician for item in queue)
    assert announced == [room.id, room.id]


def test_only_the_host_can_add_to_the_queue(room, listener, musician):
    song = make_song(musician, "Song")
    with pytest.raises(NotHost):
        song_requests.add_to_queue(room_id=room.id, host=listener, song_id=song.id)
    assert not QueuedSong.objects.exists()


@pytest.mark.parametrize("song_id", ["drafted", 999_999, "12", True, None])
def test_unpublished_or_unknown_songs_are_refused(room, musician, song_id):
    draft = make_song(musician, "Draft", published=False)
    value = draft.id if song_id == "drafted" else song_id
    with pytest.raises(song_requests.SongUnavailable):
        song_requests.add_to_queue(room_id=room.id, host=musician, song_id=value)
    assert not QueuedSong.objects.exists()


def test_a_closed_room_takes_no_songs(room, musician):
    song = make_song(musician, "Song")
    room.is_active = False
    room.save(update_fields=["is_active"])
    with pytest.raises(RoomClosed):
        song_requests.add_to_queue(room_id=room.id, host=musician, song_id=song.id)


def test_the_socket_accepts_queue_add():
    from apps.rooms.consumers import RoomConsumer

    assert "queue.add" in RoomConsumer.client_messages
