from rest_framework import mixins, permissions, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.accounts.permissions import IsPlatformAdmin

from . import services
from .models import CopyrightReport
from .serializers import ReportCreateSerializer, ReportSerializer


class CopyrightReportViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    """
    POST /api/reports/                any signed-in user reports a song (FR-52)
    GET  /api/reports/?status=open    admins: the report list (UC-22 step 2)
    GET  /api/reports/<id>/           admins
    POST /api/reports/<id>/reject/    admins: no violation (UC-22 A1)
    POST /api/reports/<id>/remove/    admins: take the content down (UC-22 steps 3-4)
    """

    queryset = CopyrightReport.objects.select_related("song__artist", "reporter", "handled_by")

    def get_permissions(self):
        if self.action == "create":
            return [permissions.IsAuthenticated()]
        return [IsPlatformAdmin()]

    def get_serializer_class(self):
        return ReportCreateSerializer if self.action == "create" else ReportSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        status_filter = self.request.query_params.get("status")
        if self.action == "list" and status_filter:
            if status_filter not in CopyrightReport.Status.values:
                raise ValidationError(
                    {"status": [f"Use one of: {', '.join(CopyrightReport.Status.values)}."]}
                )
            queryset = queryset.filter(status=status_filter)
        return queryset

    def perform_create(self, serializer):
        serializer.save(reporter=self.request.user)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        report = services.reject(self.get_object(), request.user)
        return Response(ReportSerializer(report, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["post"])
    def remove(self, request, pk=None):
        report = services.take_down(self.get_object(), request.user)
        return Response(ReportSerializer(report, context=self.get_serializer_context()).data)