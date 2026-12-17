"""The host reorders the room queue (WBS-9.6)."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.catalogue.models import Song
from apps.rooms import song_requests
from apps.rooms.models import QueuedSong, Room, RoomParticipant
from apps.rooms.services import NotHost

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
def queue(room, musician):
    """A, B, C, D added in that order."""
    return [
        song_requests.add_to_queue(
            room_id=room.id, host=musician, song_id=make_song(musician, title).id
        )
        for title in "ABCD"
    ]


def order(room):
    return [item.song.title for item in QueuedSong.objects.filter(room=room)]


def move(room, host, item, to):
    song_requests.move_in_queue(room_id=room.id, host=host, item_id=item.id, to=to)


def test_songs_are_added_at_the_end(room, queue):
    assert order(room) == ["A", "B", "C", "D"]


@pytest.mark.parametrize(("index", "to", "expected"), [
    (3, 0, ["D", "A", "B", "C"]),   # to the front: plays next
    (0, 3, ["B", "C", "D", "A"]),   # to the end
    (1, 2, ["A", "C", "B", "D"]),   # one down
    (2, 1, ["A", "C", "B", "D"]),   # one up
    (1, 99, ["A", "C", "D", "B"]),  # past the end: last
    (2, -5, ["C", "A", "B", "D"]),  # before the front: first
])
def test_host_moves_a_song(room, musician, queue, index, to, expected):
    move(room, musician, queue[index], to)
    assert order(room) == expected


def test_the_next_song_follows_the_new_order(room, musician, queue):
    move(room, musician, queue[2], 0)
    assert song_requests.next_in_queue(room).title == "C"
    assert order(room) == ["A", "B", "D"]


def test_songs_added_after_a_move_still_go_last(room, musician, queue):
    move(room, musician, queue[3], 0)
    song_requests.add_to_queue(room_id=room.id, host=musician, song_id=make_song(musician, "E").id)
    assert order(room) == ["D", "A", "B", "C", "E"]


def test_everyone_is_told(room, musician, queue, monkeypatch, django_capture_on_commit_callbacks):
    sent = []
    monkeypatch.setattr(song_requests.realtime, "queue_changed", sent.append)
    with django_capture_on_commit_callbacks(execute=True):
        move(room, musician, queue[0], 0)  # already there: nothing changes
        move(room, musician, queue[0], 1)
    assert sent == [room.id]


def test_only_the_host_can_reorder(room, listener, queue):
    with pytest.raises(NotHost):
        move(room, listener, queue[3], 0)
    assert order(room) == ["A", "B", "C", "D"]


def test_hidden_songs_do_not_count_as_positions(room, musician, queue):
    # B was unpublished: clients see A, C, D, so index 1 means "before C".
    Song.objects.filter(pk=queue[1].song_id).update(is_published=False)
    move(room, musician, queue[3], 1)
    visible = [
        item.song.title for item in QueuedSong.objects.filter(room=room, song__is_published=True)
    ]
    assert visible == ["A", "D", "C"]


@pytest.mark.parametrize("to", ["1", None, 1.5, True])
def test_the_position_must_be_a_whole_number(room, musician, queue, to):
    with pytest.raises(song_requests.InvalidPosition):
        move(room, musician, queue[0], to)


def test_unknown_items_are_refused(room, musician, queue):
    with pytest.raises(QueuedSong.DoesNotExist):
        song_requests.move_in_queue(room_id=room.id, host=musician, item_id=999_999, to=0)


def test_the_socket_accepts_queue_move():
    from apps.rooms.consumers import RoomConsumer

    assert "queue.move" in RoomConsumer.client_messages
