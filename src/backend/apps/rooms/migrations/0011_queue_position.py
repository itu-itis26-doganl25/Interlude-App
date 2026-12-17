"""Room queue order (WBS-9.6): the host can move songs, so the queue keeps a position."""
from django.db import migrations, models


def number_existing_queues(apps, schema_editor):
    # Keep today's order (the order songs were added in), numbered per room.
    QueuedSong = apps.get_model("rooms", "QueuedSong")
    position, room = 0, None
    for item in QueuedSong.objects.order_by("room_id", "id"):
        if item.room_id != room:
            position, room = 0, item.room_id
        item.position = position
        item.save(update_fields=["position"])
        position += 1


class Migration(migrations.Migration):

    dependencies = [
        ("rooms", "0010_moderation"),
    ]

    operations = [
        migrations.AddField(
            model_name="queuedsong",
            name="position",
            field=models.PositiveIntegerField(default=0, help_text="Order in the queue, front first."),
        ),
        migrations.AlterModelOptions(
            name="queuedsong",
            options={"ordering": ["position", "id"]},
        ),
        migrations.RunPython(number_existing_queues, migrations.RunPython.noop),
    ]
