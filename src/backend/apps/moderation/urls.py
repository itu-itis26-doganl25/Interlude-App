from rest_framework.routers import SimpleRouter

from . import views

app_name = "moderation"

router = SimpleRouter()
router.register("", views.CopyrightReportViewSet, basename="report")

urlpatterns = router.urls