"""
Optional room description (WBS-9.1, FR-26): the host can say what the room
is for. Written before the change (test-first).
"""
import pytest
from asgiref.sync import sync_to_async
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.rooms import services
from apps.rooms.models import Room

ROOMS = reverse("rooms:room-list")
MAX = 200


def detail(room_id):
    return reverse("rooms:room-detail", args=[room_id])


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def create(user, **fields):
    return client_for(user).post(ROOMS, {"name": "Friday Night", **fields}, format="json")


@pytest.mark.django_db
class TestCreate:
    def test_description_is_optional_and_empty_by_default(self, listener):
        response = create(listener)
        assert response.status_code == status.HTTP_201_CREATED, response.data
        assert response.json()["description"] == ""
        assert Room.objects.get().description == ""

    def test_description_is_saved_and_returned(self, listener):
        response = create(listener, description="Lo-fi to study to")
        assert response.status_code == status.HTTP_201_CREATED, response.data
        assert response.json()["description"] == "Lo-fi to study to"
        assert Room.objects.get().description == "Lo-fi to study to"

    def test_spaces_around_the_description_are_trimmed(self, listener):
        response = create(listener, description="   chill vibes \n ")
        assert response.json()["description"] == "chill vibes"

    def test_blank_description_is_stored_as_empty(self, listener):
        response = create(listener, description="    ")
        assert response.status_code == status.HTTP_201_CREATED, response.data
        assert response.json()["description"] == ""

    def test_null_description_is_stored_as_empty(self, listener):
        response = create(listener, description=None)
        assert response.status_code == status.HTTP_201_CREATED, response.data
        assert response.json()["description"] == ""

    def test_description_up_to_the_limit_is_accepted(self, listener):
        response = create(listener, description="x" * MAX)
        assert response.status_code == status.HTTP_201_CREATED, response.data

    def test_too_long_description_is_rejected(self, listener):
        response = create(listener, description="x" * (MAX + 1))
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        error = response.json()["error"]
        assert error["code"] == "validation_error"
        assert "description" in error["message"]
        assert not Room.objects.exists()


@pytest.mark.django_db
class TestShown:
    def test_room_list_shows_the_description(self, listener):
        create(listener, description="Lo-fi to study to")
        rooms = client_for(listener).get(ROOMS).json()["results"]
        assert rooms[0]["description"] == "Lo-fi to study to"

    def test_room_detail_shows_the_description(self, listener):
        room_id = create(listener, description="Lo-fi to study to").json()["id"]
        room = client_for(listener).get(detail(room_id)).json()
        assert room["description"] == "Lo-fi to study to"

    def test_description_cannot_be_edited_after_creation(self, listener):
        """Editing is not part of this change: the room page has no PATCH."""
        room_id = create(listener, description="first").json()["id"]
        response = client_for(listener).patch(detail(room_id), {"description": "second"}, format="json")
        assert response.status_code == status.HTTP_405_METHOD_NOT_ALLOWED
        assert Room.objects.get(pk=room_id).description == "first"


# --------------------------------------------------------------------------
# The room socket's snapshot carries it too
# --------------------------------------------------------------------------
ORIGIN = (b"origin", b"http://testserver")


@pytest.fixture
def realtime_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


@pytest.mark.asyncio
@pytest.mark.django_db(transaction=True)
async def test_snapshot_includes_the_description(listener, realtime_settings):
    from channels.testing import WebsocketCommunicator
    from django.test import Client

    from config.asgi import application

    room = await sync_to_async(services.create_room)(
        host=listener, name="Friday Night", description="Lo-fi to study to",
    )

    @sync_to_async
    def cookie():
        client = Client()
        client.force_login(listener)
        return f"sessionid={client.cookies['sessionid'].value}".encode()

    socket = WebsocketCommunicator(
        application, f"/ws/rooms/{room.id}/", headers=[ORIGIN, (b"cookie", await cookie())],
    )
    connected, _ = await socket.connect(timeout=2)
    assert connected
    snapshot = await socket.receive_json_from(timeout=2)
    assert snapshot["type"] == "room.snapshot"
    assert snapshot["payload"]["description"] == "Lo-fi to study to"
    await socket.disconnect()
