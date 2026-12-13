from django.contrib import admin

from .models import CopyrightReport


@admin.register(CopyrightReport)
class CopyrightReportAdmin(admin.ModelAdmin):
    list_display = ("id", "song", "reporter", "status", "created_at")
    list_filter = ("status",)
    readonly_fields = ("reporter", "song", "description", "created_at", "handled_by", "handled_at")