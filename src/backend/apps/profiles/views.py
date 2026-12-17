"""
Owner: Sudenaz. Profile endpoints (WBS-4.1).

GET   /api/profiles/{user_id}/  anyone signed in; deactivated users are not found
GET   /api/profiles/me/         the caller's own profile
PATCH /api/profiles/me/         edit display name, bio, links, avatar (JSON or multipart)

Following (WBS-4.3), anyone signed in, deactivated users are not found:
POST   /api/profiles/{user_id}/follow/     follow, idempotent -> {is_following, follower_count}
DELETE /api/profiles/{user_id}/follow/     unfollow, idempotent, same answer
GET    /api/profiles/{user_id}/followers/  paginated person cards, newest follow first
GET    /api/profiles/{user_id}/following/  paginated person cards, newest follow first
GET    /api/me/friends/                    mutual follows, paginated (config/urls.py)

Live status (WBS-10.3, Kağan; see live_status.py):
`now_playing` on friends and on a friend's profile: null, or
{"song": <song card>, "room": null | {"visibility": "public", "id", "name"}
                                    | {"visibility": "private"}}
GET/PATCH /api/me/privacy/  settings (WBS-4.6): show_listening_now, show_recently_played,
                            autoplay (default true), data_saver (default false)
"""

# --- UI ve mobil entegrasyon notları (WBS-4.4 web arayüzü, WBS-14.3 mobil) ---
# Takip düğmesi:
#   - POST/DELETE /follow/ yanıtındaki follower_count ile sayacı düzelt. Arayüzü
#     önce iyimser güncelle, istek hata verirse geri al (mobil use-profile.ts böyle yapıyor).
#   - Kendi profilinde düğme gösterme: profil yanıtında is_me true. Kendini takip
#     400 cannot_follow_self döner; takip edilen kişi pasifse veya yoksa 404.
#   - İki istek de idempotent: çift dokunma veya yeniden deneme güvenli.
# Listeler:
#   - followers/ ve following/ sayfalı ({count, next, previous, results}); ?page= ve
#     ?page_size= (en çok 100). Mobilde sayfaları birleştirip düz User[] döndür.
#   - Her satır kişi kartı + is_following (BAKAN kişi takip ediyor mu). Bakan kendi
#     satırında false görür, orada Follow düğmesi gösterme.
# Arkadaşlar (/api/me/friends/):
#   - Karşılıklı takip. now_playing (WBS-10.3): arkadaş şu an ne dinliyor.
#     Odadaysa (açık soket, şarkı çalıyor) room dolu gelir; özel odanın adı ve id'si
#     asla gelmez, sadece {"visibility": "private"}. Tek başına dinliyorsa room null.
#     Dinlemiyorsa veya gizlediyse null; uygulama hangisi olduğunu bilemez (bilerek).
#   - Canlı itme yok: ekran açılınca / aşağı çekince listeyi yeniden iste.
#   - Profil yanıtında da now_playing var; sadece arkadaşlara dolu, diğerlerine null.
# Gizlilik (/api/me/privacy/):
#   - GET -> {"show_listening_now", "show_recently_played", "autoplay", "data_saver"};
#     PATCH bunlardan istediğini. Mobil PrivacySettings.showListeningNow ve
#     showRecentlyPlayed buna eşlenir; autoplay/data_saver cihazlar arası ayar için.
# Mobil userService eşlemesi (src/mobile/src/services/userService.ts):
#   setFollowing -> follow/ (POST|DELETE), getConnections -> followers/ | following/,
#   getFriends -> /api/me/friends/, getProfile -> follower_count, following_count,
#   is_following, followed_artists (ilk 10 müzisyen, en yeni takip önce).
#   id'ler tam sayı gelir (uygulamada string), alanlar snake_case (uygulamada camelCase):
#   çevirme tek bir adaptör katmanında yapılmalı.
# Hata biçimi: {"error": {"code", "message"}}; 401 not_authenticated.

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import permissions
from rest_framework.exceptions import APIException
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.serializers import UserSerializer
from apps.catalogue.pagination import CataloguePagination

from . import services
from .live_status import now_playing
from .models import Follow
from .serializers import (
    FollowStateSerializer,
    FriendSerializer,
    PersonCardSerializer,
    PrivacySettingsSerializer,
    ProfileSerializer,
    ProfileUpdateSerializer,
    person_card,
)


class CannotFollowSelf(APIException):
    status_code = 400
    default_detail = "You cannot follow yourself."
    default_code = "cannot_follow_self"


class ProfileDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses=ProfileSerializer)
    def get(self, request, user_id):
        user = get_object_or_404(User, pk=user_id, is_active=True)
        return Response(ProfileSerializer(user, context={"request": request}).data)


class MyProfileView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @extend_schema(responses=ProfileSerializer)
    def get(self, request):
        return Response(ProfileSerializer(request.user, context={"request": request}).data)

    @extend_schema(request=ProfileUpdateSerializer, responses=UserSerializer)
    def patch(self, request):
        serializer = ProfileUpdateSerializer(
            request.user, data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


# ---------- following (WBS-4.3) ----------


class FollowView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _target(self, request, user_id):
        target = get_object_or_404(User, pk=user_id, is_active=True)
        if target.pk == request.user.pk:
            raise CannotFollowSelf
        return target

    @staticmethod
    def _state(target, is_following):
        return Response(
            {"is_following": is_following, "follower_count": services.follower_count(target)}
        )

    @extend_schema(request=None, responses=FollowStateSerializer)
    def post(self, request, user_id):
        target = self._target(request, user_id)
        Follow.objects.get_or_create(follower=request.user, followee=target)
        return self._state(target, True)

    @extend_schema(responses=FollowStateSerializer)
    def delete(self, request, user_id):
        target = self._target(request, user_id)
        Follow.objects.filter(follower=request.user, followee=target).delete()
        return self._state(target, False)


class PersonListView(APIView):
    """Shared by followers, following and friends: a page of person cards."""

    permission_classes = [permissions.IsAuthenticated]
    pagination_class = CataloguePagination
    person_field = "follower"  # which side of a follow row is the person to show

    def rows(self, request, user_id):
        raise NotImplementedError

    def build_card(self, row, request) -> dict:
        return person_card(getattr(row, self.person_field), row.is_following, request)

    def get(self, request, user_id=None):
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(self.rows(request, user_id), request, view=self)
        self.prepare(page, request)
        return paginator.get_paginated_response([self.build_card(row, request) for row in page])

    def prepare(self, page, request):
        """Hook: load anything the cards of this page need, in bulk."""


class FollowersView(PersonListView):
    person_field = "follower"

    @extend_schema(responses=PersonCardSerializer(many=True))
    def get(self, request, user_id):
        return super().get(request, user_id)

    def rows(self, request, user_id):
        target = get_object_or_404(User, pk=user_id, is_active=True)
        return services.followers_of(target, request.user)


class FollowingView(PersonListView):
    person_field = "followee"

    @extend_schema(responses=PersonCardSerializer(many=True))
    def get(self, request, user_id):
        return super().get(request, user_id)

    def rows(self, request, user_id):
        target = get_object_or_404(User, pk=user_id, is_active=True)
        return services.following_of(target, request.user)


class FriendsView(PersonListView):
    """GET /api/me/friends/: mutual follows, with what each is listening to now (WBS-10.3)."""

    person_field = "followee"

    @extend_schema(responses=FriendSerializer(many=True))
    def get(self, request):
        return super().get(request)

    def rows(self, request, user_id):
        return services.friends_of(request.user)

    def prepare(self, page, request):
        self.statuses = now_playing([row.followee for row in page], request)

    def build_card(self, row, request) -> dict:
        return {
            **super().build_card(row, request),
            "now_playing": self.statuses[row.followee_id],
        }


class PrivacySettingsView(APIView):
    """GET/PATCH /api/me/privacy/: the "Show Listening now" setting (WBS-10.3)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses=PrivacySettingsSerializer)
    def get(self, request):
        return Response(PrivacySettingsSerializer(request.user).data)

    @extend_schema(request=PrivacySettingsSerializer, responses=PrivacySettingsSerializer)
    def patch(self, request):
        serializer = PrivacySettingsSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
