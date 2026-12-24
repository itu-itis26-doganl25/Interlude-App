from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("rooms", "0008_queuedsong"),
    ]

    operations = [
        migrations.AddConstraint(
            model_name="chatmessage",
            constraint=models.UniqueConstraint(
                condition=models.Q(("kind", "request"), ("request_status", "pending")),
                fields=("room", "author", "song"),
                name="rooms_one_pending_request",
            ),
        ),
    ]
