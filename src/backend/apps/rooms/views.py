"""
Room API: create, list, join and leave listening rooms (WBS-9.1), with
capacity, invite-only private rooms, join approval and search (WBS-9.3).
Real-time presence is on the room WebSocket (WBS-10.1). Every endpoint needs
a logged-in user.

Errors carry a stable code (e.g. room_full, room_private) for WBS-1.6's
{"error": {"code", "message"}} format.
"""
from django.db.models import Count
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import media, services
from .models import JoinRequest, Room
from .serializers import (
    ChatHistorySerializer,
    ChatMessageSerializer,
    MediaAccessSerializer,
    RoomDetailSerializer,
    RoomSerializer,
    RoomWithMediaSerializer,
)

ROOM_GONE = "This room is no longer available."
CHAT_PAGE_SIZE = 50
ROOM_PRIVATE = "This room is private. Ask the host for an invite link."
BANNED = "The host has banned you from this room."


class RoomFullError(APIException):
    status_code = 409
    default_detail = "This room is full."
    default_code = "room_full"


def private_room_error():
    return NotFound(ROOM_PRIVATE, code="room_private")


JoinPending = inline_serializer("JoinPending", {
    "status": serializers.CharField(default="pending"),
    "request_id": serializers.IntegerField(),
})


class RoomNotPrivateError(APIException):
    status_code = 409
    default_detail = "Public rooms do not have invite links."
    default_code = "room_not_private"


class MediaServerUnavailable(APIException):
    status_code = 503
    default_detail = "Room audio is not available right now."
    default_code = "media_server_unavailable"


@extend_schema_view(
    list=extend_schema(
        summary="List active public rooms, optionally searched by name",
        parameters=[OpenApiParameter("search", str, description="Part of the room name")],
    ),
    retrieve=extend_schema(
        summary="Get a room with its participants (private rooms: participants or ?invite=)",
        parameters=[OpenApiParameter("invite", str, description="Invite token of a private room")],
    ),
    create=extend_schema(
        summary="Create a room (you become its host)", responses={201: RoomWithMediaSerializer}
    ),
    leave=extend_schema(
        summary="Leave a room (host passes on; the last one out closes it)",
        request=None,
        responses={204: None},
    ),
    media_token=extend_schema(
        summary="Get a fresh media-server token (participants only, e.g. to reconnect)",
        request=None,
        responses=MediaAccessSerializer,
    ),
)
@extend_schema(tags=["rooms"])
class RoomViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    permission_classes = [IsAuthenticated]
    lookup_value_regex = r"\d+"  # /api/rooms/abc/ is a 404, not a server error

    def get_queryset(self):
        queryset = (
            Room.objects.filter(is_active=True)
            .select_related("host", "current_song__artist", "current_song__album")
            .annotate(participant_count=Count("participants"))
            # Meta.ordering is ignored in aggregate queries, so order explicitly
            .order_by("-created_at", "-id")
        )
        if self.action == "list":
            # Private rooms are never listed, not even for their host (FR-50).
            queryset = queryset.filter(is_private=False)
            search = self.request.query_params.get("search", "").strip()
            if search:
                queryset = queryset.filter(name__icontains=search)  # FR-51
        else:
            queryset = queryset.prefetch_related("participants__user")
        return queryset

    def get_serializer_class(self):
        return RoomSerializer if self.action == "list" else RoomDetailSerializer

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "user": self.request.user}

    def get_object(self):
        room = super().get_object()
        if room.is_private and not self._may_see(room):
            raise private_room_error()
        return room

    def _may_see(self, room) -> bool:
        return services.invite_matches(
            room, self.request.query_params.get("invite")
        ) or room.participants.filter(user=self.request.user).exists()

    def create(self, request, *args, **kwargs):
        serializer = RoomSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        room = services.create_room(
            host=request.user,
            name=serializer.validated_data["name"],
            description=serializer.validated_data.get("description") or "",
            is_private=serializer.validated_data.get("is_private", False),
            auto_approve=serializer.validated_data.get("auto_approve", True),
        )
        return Response(self._room_page(room, with_media=True), status=status.HTTP_201_CREATED)

    @extend_schema(
        summary="Join a room (private rooms need the invite; may wait for the host)",
        request=inline_serializer("JoinRoom", {"invite": serializers.CharField(required=False)}),
        responses={
            200: RoomWithMediaSerializer,
            202: OpenApiResponse(JoinPending, description="Waiting for the host's approval"),
            404: OpenApiResponse(description="No such room, closed, or private without invite"),
            403: OpenApiResponse(description="The host banned you from this room (room_banned)"),
            409: OpenApiResponse(description="Room is full"),
        },
    )
    @action(detail=True, methods=["post"])
    def join(self, request, pk=None):
        invite = request.data.get("invite") if isinstance(request.data, dict) else None
        try:
            result = services.join_room(room_id=pk, user=request.user, invite=invite)
        except (Room.DoesNotExist, services.RoomClosed):
            raise NotFound(ROOM_GONE) from None
        except services.RoomPrivate:
            raise private_room_error() from None
        except services.RoomFull:
            raise RoomFullError from None
        except services.Banned:
            raise PermissionDenied(BANNED, code="room_banned") from None
        if isinstance(result, JoinRequest):
            return Response(
                {"status": "pending", "request_id": result.pk}, status=status.HTTP_202_ACCEPTED
            )
        return Response(self._room_page(result, with_media=True))

    @extend_schema(
        summary="Withdraw your pending join request", request=None, responses={204: None}
    )
    @join.mapping.delete
    def cancel_join(self, request, pk=None):
        try:
            services.cancel_join_request(room_id=pk, user=request.user)
        except Room.DoesNotExist:
            raise NotFound(ROOM_GONE) from None
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def leave(self, request, pk=None):
        try:
            services.leave_room(room_id=pk, user=request.user)
        except Room.DoesNotExist:
            raise NotFound(ROOM_GONE) from None
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Regenerate a private room invite token (host only)",
        request=None,
        responses={
            200: inline_serializer(
                "RoomInviteToken",
                {"invite_token": serializers.CharField()},
            ),
            403: OpenApiResponse(description="Only the host can regenerate the invite"),
            404: OpenApiResponse(description="Room unavailable"),
            409: OpenApiResponse(description="Public room"),
        },
    )
    @action(detail=True, methods=["post"], url_path="invite-token")
    def regenerate_invite(self, request, pk=None):
        self.get_object()

        try:
            token = services.regenerate_invite_token(
                room_id=pk, host=request.user
            )
        except (Room.DoesNotExist, services.RoomClosed):
            raise NotFound(ROOM_GONE) from None
        except services.NotHost:
            raise PermissionDenied(
                "Only the host can regenerate the invite.",
                code="not_host",
            ) from None
        except services.RoomNotPrivate:
            raise RoomNotPrivateError from None

        return Response(
            {"invite_token": token},
            headers={"Cache-Control": "no-store"},
        )

    @extend_schema(
        summary="Older chat messages, newest first (participants only)",
        parameters=[OpenApiParameter(
            "before", int, description="Only messages with a smaller id (next_before)"
        )],
        responses=ChatHistorySerializer,
    )
    @action(detail=True, methods=["get"])
    def messages(self, request, pk=None):
        room = self.get_object()  # active rooms only
        if not room.participants.filter(user=request.user).exists():
            raise NotFound(ROOM_GONE)
        messages = services.visible_messages(room, request.user).select_related(
            "author", "recipient", "song", "reply_to__author", "reply_to__song"
        )
        before = request.query_params.get("before")
        if before is not None:
            if not before.isdigit() or int(before) < 1:
                raise ValidationError({"before": "Must be a message id."})
            messages = messages.filter(pk__lt=int(before))
        page = list(messages.order_by("-id")[: CHAT_PAGE_SIZE + 1])
        has_more = len(page) > CHAT_PAGE_SIZE
        page = page[:CHAT_PAGE_SIZE]
        return Response({
            "results": ChatMessageSerializer(page, many=True).data,
            "next_before": page[-1].pk if has_more else None,
        })

    @action(detail=True, methods=["post"], url_path="media-token")
    def media_token(self, request, pk=None):
        room = self.get_object()  # active rooms only, so a closed room is a 404
        if not room.participants.filter(user=request.user).exists():
            raise PermissionDenied("Join the room first.")
        access = media.issue_access(room, request.user)
        if access is None:
            raise MediaServerUnavailable
        return Response(MediaAccessSerializer(access).data)

    def _room_page(self, room, *, with_media=False):
        """The room as the room page shows it, with fresh counts after a change."""
        data = RoomDetailSerializer(
            self.get_queryset().get(pk=room.pk), context=self.get_serializer_context()
        ).data
        if with_media:
            access = media.issue_access(room, self.request.user)
            data["media"] = MediaAccessSerializer(access).data if access else None
        return data
