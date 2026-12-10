"""
Following between users (WBS-4.3).

Anyone signed in can follow anyone else. Two people who follow each other are
friends (GET /api/me/friends/). Rows disappear with either account (CASCADE),
which also covers account deletion (WBS-4.5).
"""

# Notlar (UI ve mobil için):
#   - Takipçi/takip sayıları ve listeler yalnızca AKTİF hesapları sayar; pasif
#     hesabın satırı silinmez ama görünmez (profiles/services.py).
#   - Arkadaş = iki yönlü takip; ayrı bir tablo yok, /api/me/friends/ bunu hesaplar.
#   - Gizli hesap veya "takip isteği" kavramı yok: herkes herkesi takip edebilir.
#     Eklenirse yeni bir durum alanı ve onay akışı gerekir (mobil ve web etkilenir).

from django.conf import settings
from django.db import models
from django.db.models import F, Q


class Follow(models.Model):
    follower = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="outgoing_follows"
    )
    followee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="incoming_follows"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["follower", "followee"], name="profiles_follow_unique_pair"
            ),
            models.CheckConstraint(
                condition=~Q(follower=F("followee")), name="profiles_follow_not_self"
            ),
        ]
        indexes = [
            models.Index(fields=["followee", "-created_at"], name="profiles_follow_followee_idx"),
            models.Index(fields=["follower", "-created_at"], name="profiles_follow_follower_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.follower_id} follows {self.followee_id}"
