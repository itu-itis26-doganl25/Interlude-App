"""
Handling copyright reports (WBS-3.3, UC-22). Views call these; each runs in one transaction
and locks the report, so two admins handling it at the same moment cannot both succeed.
"""

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException

from .models import CopyrightReport


class ReportAlreadyHandled(APIException):
    status_code = 409
    default_detail = "This report has already been handled."
    default_code = "report_already_handled"


def _lock_open_report(report: CopyrightReport) -> CopyrightReport:
    locked = CopyrightReport.objects.select_for_update().get(pk=report.pk)
    if locked.status != CopyrightReport.Status.OPEN:
        raise ReportAlreadyHandled
    return locked


def _close(report: CopyrightReport, status: str, admin) -> None:
    report.status = status
    report.handled_by = admin
    report.handled_at = timezone.now()
    report.save(update_fields=["status", "handled_by", "handled_at"])


@transaction.atomic
def reject(report: CopyrightReport, admin) -> CopyrightReport:
    """UC-22 A1: no violation. The report is closed and nothing else changes."""
    report = _lock_open_report(report)
    _close(report, CopyrightReport.Status.REJECTED, admin)
    return report