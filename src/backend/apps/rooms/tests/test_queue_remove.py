"""The host and co-hosts take songs out of the room queue (WBS-9.6)."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.catalogue.models import Song
from apps.rooms import services, song_requests
from apps.rooms.models import QueuedSong, Room, RoomParticipant
from apps.rooms.services import NotHost, RoomClosed

pytestmark = pytest.mark.django_db


def make_song(artist, title):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(
        artist=artist, title=title, audio_file=audio, is_published=True, rights_confirmed=True,
    )


@pytest.fixture
def room(musician, listener):
    room = Room.objects.create(name="Friday", host=musician)
    RoomParticipant.objects.create(room=room, user=musician)
    RoomParticipant.objects.create(room=room, user=listener)
    return room


@pytest.fixture
def queue(room, musician):
    return [
        song_requests.add_to_queue(
            room_id=room.id, host=musician, song_id=make_song(musician, title).id
        )
        for title in "ABC"
    ]


def order(room):
    return [item.song.title for item in QueuedSong.objects.filter(room=room)]


def remove(room, user, item_id):
    song_requests.remove_from_queue(room_id=room.id, host=user, item_id=item_id)


def test_host_removes_a_song_and_the_rest_keep_their_order(
    room, musician, queue, monkeypatch, django_capture_on_commit_callbacks
):
    sent = []
    monkeypatch.setattr(song_requests.realtime, "queue_changed", sent.append)
    with django_capture_on_commit_callbacks(execute=True):
        remove(room, musician, queue[1].id)
    assert order(room) == ["A", "C"]
    assert sent == [room.id]


def test_new_songs_still_go_last_and_moves_still_work(room, musician, queue):
    remove(room, musician, queue[0].id)
    song_requests.add_to_queue(room_id=room.id, host=musician, song_id=make_song(musician, "D").id)
    song_requests.move_in_queue(room_id=room.id, host=musician, item_id=queue[2].id, to=0)
    assert order(room) == ["C", "B", "D"]
    assert song_requests.next_in_queue(room).title == "C"


def test_a_cohost_can_remove(room, musician, listener, queue):
    services.set_cohost(room_id=room.id, host=musician, user_id=listener.id, cohost=True)
    remove(room, listener, queue[0].id)
    assert order(room) == ["B", "C"]


def test_others_cannot(room, listener, queue):
    with pytest.raises(NotHost):
        remove(room, listener, queue[0].id)
    assert order(room) == ["A", "B", "C"]


@pytest.mark.parametrize("item_id", [999_999, "1", None, True])
def test_unknown_items_are_refused(room, musician, queue, item_id):
    with pytest.raises(QueuedSong.DoesNotExist):
        remove(room, musician, item_id)


def test_another_rooms_songs_are_out_of_reach(room, musician, queue):
    other = Room.objects.create(name="Other", host=musician)
    with pytest.raises(QueuedSong.DoesNotExist):
        song_requests.remove_from_queue(room_id=other.id, host=musician, item_id=queue[0].id)
    assert len(order(room)) == 3


def test_closed_rooms_refuse(room, musician, queue):
    Room.objects.filter(pk=room.pk).update(is_active=False)
    with pytest.raises(RoomClosed):
        remove(room, musician, queue[0].id)


def test_the_socket_accepts_queue_remove():
    from apps.rooms.consumers import RoomConsumer

    assert "queue.remove" in RoomConsumer.client_messages
