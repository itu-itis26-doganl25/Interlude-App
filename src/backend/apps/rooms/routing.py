"""WebSocket routes for rooms (WBS-10.1). config/asgi.py mounts these."""
from django.urls import path

from .consumers import RoomConsumer

websocket_urlpatterns = [
    path("ws/rooms/<int:room_id>/", RoomConsumer.as_asgi()),
]
