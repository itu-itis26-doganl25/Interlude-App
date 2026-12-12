from rest_framework import mixins, permissions, viewsets

from .models import CopyrightReport
from .serializers import ReportCreateSerializer


class CopyrightReportViewSet(mixins.CreateModelMixin, viewsets.GenericViewSet):
    """POST /api/reports/: any signed-in user reports a song (FR-52, UC-22 step 1)."""

    queryset = CopyrightReport.objects.select_related("song", "reporter")
    serializer_class = ReportCreateSerializer
    permission_classes = [permissions.IsAuthenticated]

    def perform_create(self, serializer):
        serializer.save(reporter=self.request.user)