"""
ASGI entry point: HTTP goes to Django, WebSockets (ws/...) to Channels
consumers (WBS-10.1). Run with daphne, or with runserver, which uses daphne.
"""
import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
# Set up Django before importing anything that uses models.
django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402

from apps.rooms.auth import RoomAuthMiddleware  # noqa: E402
from apps.rooms.routing import websocket_urlpatterns  # noqa: E402

application = ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": RoomAuthMiddleware(URLRouter(websocket_urlpatterns)),
})
