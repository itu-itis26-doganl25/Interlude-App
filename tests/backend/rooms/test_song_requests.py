"""
Song requests and the room queue (WBS-9.6, FR-58, UC-24): the rules.
"""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction

from apps.accounts.models import User
from apps.catalogue.models import Song
from apps.rooms import services, song_requests
from apps.rooms.models import ChatMessage, QueuedSong, Room

pytestmark = pytest.mark.django_db


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


@pytest.fixture
def stranger(db):
    return User.objects.create_user("stranger1", "stranger1@example.com", "pw-123456!")


# The shared fixtures in src/backend/conftest.py do not reach tests/backend/,
# so the users are declared here (same as profiles/ and moderation/).
@pytest.fixture
def listener(db):
    return User.objects.create_user("listener1", "listener1@example.com", "pw-123456!")


@pytest.fixture
def musician(db):
    return User.objects.create_user(
        "artist1", "artist1@example.com", "pw-123456!", role=User.Role.MUSICIAN
    )


def make_song(artist, *, title="Night Shift", published=True):
    return Song.objects.create(
        artist=artist,
        title=title,
        is_published=published,
        rights_confirmed=published,
        duration_seconds=215,
        audio_file=SimpleUploadedFile("track.mp3", b"\x00" * 1024, content_type="audio/mpeg"),
    )


@pytest.fixture
def room(listener, friend):
    """listener hosts, friend has joined."""
    room = services.create_room(host=listener, name="Friday Night")
    services.join_room(room_id=room.id, user=friend)
    return room


def ask(room, user, song):
    return song_requests.request_song(room_id=room.id, user=user, song_id=song.id)


def decide(room, user, request, *, approve):
    return song_requests.decide_song_request(
        room_id=room.id, request_id=request.id, host=user, approve=approve
    )


def queued_titles(room):
    return list(QueuedSong.objects.filter(room=room).values_list("song__title", flat=True))


# --- requesting (FR-58) ---


def test_participant_requests_a_song(room, friend, musician):
    song = make_song(musician)

    request = ask(room, friend, song)

    assert request.kind == ChatMessage.Kind.REQUEST
    assert (request.author, request.song) == (friend, song)
    assert request.request_status == song_requests.PENDING


@pytest.mark.parametrize("song_id", [999_999, "3", None, True])
def test_unknown_songs_cannot_be_requested(room, friend, song_id):
    with pytest.raises(song_requests.SongUnavailable):
        song_requests.request_song(room_id=room.id, user=friend, song_id=song_id)


def test_unpublished_songs_cannot_be_requested(room, friend, musician):
    with pytest.raises(song_requests.SongUnavailable):
        ask(room, friend, make_song(musician, published=False))


def test_only_participants_can_request(room, stranger, musician):
    with pytest.raises(services.NotParticipant):
        ask(room, stranger, make_song(musician))


def test_the_same_song_cannot_be_requested_twice_while_pending(room, friend, musician):
    song = make_song(musician)
    ask(room, friend, song)

    with pytest.raises(song_requests.AlreadyRequested):
        ask(room, friend, song)


def test_the_database_allows_one_pending_request_per_song(room, friend, musician):
    first = ask(room, friend, make_song(musician))

    # What a second request arriving at the same moment does: it is never checked first.
    with pytest.raises(IntegrityError), transaction.atomic():
        ChatMessage.objects.create(
            room=room, author=friend, kind=ChatMessage.Kind.REQUEST, song=first.song,
            request_status=song_requests.PENDING,
        )


def test_a_rejected_song_can_be_requested_again(room, listener, friend, musician):
    song = make_song(musician)
    decide(room, listener, ask(room, friend, song), approve=False)

    again = ask(room, friend, song)

    assert again.request_status == song_requests.PENDING


# --- the host decides ---


def test_host_approves_and_the_song_joins_the_queue(room, listener, friend, musician):
    first = ask(room, friend, make_song(musician, title="First"))
    second = ask(room, friend, make_song(musician, title="Second"))

    decide(room, listener, first, approve=True)
    decide(room, listener, second, approve=True)

    first.refresh_from_db()
    assert first.request_status == song_requests.QUEUED
    assert queued_titles(room) == ["First", "Second"]  # in the order they were approved


def test_host_rejects_and_nothing_is_queued(room, listener, friend, musician):
    request = ask(room, friend, make_song(musician))

    decide(room, listener, request, approve=False)

    request.refresh_from_db()
    assert request.request_status == song_requests.REJECTED
    assert queued_titles(room) == []


def test_only_the_host_decides(room, friend, musician):
    request = ask(room, friend, make_song(musician))

    with pytest.raises(services.NotHost):
        decide(room, friend, request, approve=True)
    request.refresh_from_db()
    assert request.request_status == song_requests.PENDING


def test_a_decided_request_cannot_be_decided_again(room, listener, friend, musician):
    request = ask(room, friend, make_song(musician))
    decide(room, listener, request, approve=False)

    with pytest.raises(song_requests.AlreadyDecided):
        decide(room, listener, request, approve=True)
    assert queued_titles(room) == []


def test_requests_from_another_room_are_not_found(room, listener, friend, musician):
    other = services.create_room(host=friend, name="Other room")
    request = ask(other, friend, make_song(musician))

    with pytest.raises(ChatMessage.DoesNotExist):
        decide(room, listener, request, approve=True)


def test_a_song_removed_meanwhile_cannot_be_approved(room, listener, friend, musician):
    song = make_song(musician)
    request = ask(room, friend, song)
    Song.objects.filter(pk=song.pk).update(is_published=False)  # e.g. a copyright takedown

    with pytest.raises(song_requests.SongUnavailable):
        decide(room, listener, request, approve=True)


# --- the hand-off to playback (WBS-11.2) ---


def test_next_in_queue_takes_the_first_song(room, listener, friend, musician):
    for title in ("First", "Second"):
        decide(room, listener, ask(room, friend, make_song(musician, title=title)), approve=True)

    assert song_requests.next_in_queue(room).title == "First"
    assert queued_titles(room) == ["Second"]


def test_next_in_queue_skips_songs_that_were_removed(room, listener, friend, musician):
    for title in ("Gone", "Still here"):
        decide(room, listener, ask(room, friend, make_song(musician, title=title)), approve=True)
    Song.objects.filter(title="Gone").update(is_published=False)

    assert song_requests.next_in_queue(room).title == "Still here"


def test_an_empty_queue_has_no_next_song(room):
    assert song_requests.next_in_queue(room) is None


def test_closed_rooms_take_no_requests(room, listener, friend, musician):
    services.leave_room(room_id=room.id, user=friend)
    services.leave_room(room_id=room.id, user=listener)  # the last one leaves: the room closes

    assert not Room.objects.get(pk=room.pk).is_active
    with pytest.raises(services.RoomClosed):
        ask(room, friend, make_song(musician))