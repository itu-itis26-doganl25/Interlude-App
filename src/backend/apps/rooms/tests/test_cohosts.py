"""The host makes participants co-hosts: they control the music too."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.catalogue.models import Song
from apps.rooms import realtime, services, song_requests
from apps.rooms.models import ChatMessage, QueuedSong, Room, RoomParticipant
from apps.rooms.serializers import RoomDetailSerializer
from apps.rooms.services import (
    CannotRemoveSelf,
    NotHost,
    NotParticipant,
    RoomClosed,
    controls_music,
    set_cohost,
)

pytestmark = pytest.mark.django_db


def make_song(artist, title="Song"):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(
        artist=artist, title=title, audio_file=audio, is_published=True, rights_confirmed=True,
    )


@pytest.fixture
def room(musician, listener, other_musician):
    room = Room.objects.create(name="Friday", host=musician)
    for user in (musician, listener, other_musician):
        RoomParticipant.objects.create(room=room, user=user)
    return room


@pytest.fixture
def announced(monkeypatch):
    sent = []
    monkeypatch.setattr(
        realtime, "cohost_changed", lambda room_id, user, on: sent.append((user.id, on))
    )
    return sent


def is_cohost(room, user):
    return RoomParticipant.objects.get(room=room, user=user).is_cohost


def grant(room, host, user, cohost=True):
    set_cohost(room_id=room.id, host=host, user_id=user.id, cohost=cohost)


def test_participants_start_as_listeners(room, musician, listener):
    assert not is_cohost(room, listener)
    assert controls_music(room, musician)
    assert not controls_music(room, listener)


def test_host_makes_someone_a_cohost_and_takes_it_back(
    room, musician, listener, announced, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        grant(room, musician, listener)
        grant(room, musician, listener)  # already a co-host: nothing new
    assert is_cohost(room, listener)
    assert controls_music(room, listener)

    with django_capture_on_commit_callbacks(execute=True):
        grant(room, musician, listener, cohost=False)
    assert not controls_music(room, listener)

    assert announced == [(listener.id, True), (listener.id, False)]
    texts = list(
        ChatMessage.objects.filter(room=room, kind=ChatMessage.Kind.SYSTEM)
        .values_list("text", flat=True)
    )
    assert texts == [
        f"{listener.username} is now a co-host",
        f"{listener.username} is no longer a co-host",
    ]


def test_only_the_host_chooses_cohosts(room, musician, listener, other_musician):
    grant(room, musician, listener)
    with pytest.raises(NotHost):
        grant(room, listener, other_musician)  # co-hosts cannot pass it on
    assert not is_cohost(room, other_musician)


def test_the_host_cannot_name_themselves(room, musician):
    with pytest.raises(CannotRemoveSelf):
        grant(room, musician, musician)


def test_only_participants_can_be_cohosts(room, musician, listener):
    RoomParticipant.objects.filter(room=room, user=listener).delete()
    with pytest.raises(NotParticipant):
        grant(room, musician, listener)


def test_closed_rooms_refuse(room, musician, listener):
    Room.objects.filter(pk=room.pk).update(is_active=False)
    with pytest.raises(RoomClosed):
        grant(room, musician, listener)


def test_a_cohost_manages_the_queue_and_requests(room, musician, listener, other_musician):
    grant(room, musician, listener)
    first = song_requests.add_to_queue(
        room_id=room.id, host=listener, song_id=make_song(musician, "A").id
    )
    song_requests.add_to_queue(room_id=room.id, host=listener, song_id=make_song(musician, "B").id)
    song_requests.move_in_queue(room_id=room.id, host=listener, item_id=first.id, to=1)
    assert [q.song.title for q in QueuedSong.objects.filter(room=room)] == ["B", "A"]

    request = song_requests.request_song(
        room_id=room.id, user=other_musician, song_id=make_song(musician, "C").id
    )
    song_requests.decide_song_request(
        room_id=room.id, request_id=request.id, host=listener, approve=True
    )
    assert QueuedSong.objects.filter(room=room).count() == 3


def test_others_still_cannot(room, musician, listener):
    with pytest.raises(NotHost):
        song_requests.add_to_queue(room_id=room.id, host=listener, song_id=make_song(musician).id)


def test_cohosts_cannot_moderate(room, musician, listener, other_musician):
    grant(room, musician, listener)
    with pytest.raises(NotHost):
        services.remove_participant(
            room_id=room.id, host=listener, user_id=other_musician.id, ban=False
        )


def test_a_cohost_takes_over_when_the_host_leaves(room, musician, listener, other_musician):
    grant(room, musician, other_musician)  # joined after listener
    services.leave_room(room_id=room.id, user=musician)
    room.refresh_from_db()
    assert room.host_id == other_musician.id
    assert not is_cohost(room, other_musician)  # the host has every power


def test_without_cohosts_the_earliest_participant_takes_over(room, musician, listener):
    services.leave_room(room_id=room.id, user=musician)
    room.refresh_from_db()
    assert room.host_id == listener.id


def test_the_room_page_shows_who_is_a_cohost(room, musician, listener):
    grant(room, musician, listener)
    data = RoomDetailSerializer(room, context={"user": musician}).data
    flags = {p["user"]["id"]: p["is_cohost"] for p in data["participants"]}
    assert flags[listener.id] is True
    assert flags[musician.id] is False


def test_the_socket_accepts_participant_cohost():
    from apps.rooms.consumers import RoomConsumer

    assert "participant.cohost" in RoomConsumer.client_messages
