"""
Splits visibility in two: `is_public` (anyone logged in can open and save it)
and `is_displayed` (also listed on the owner's profile, needs `is_public`).

Existing playlists keep behaving the same: displayed ones were already open to
everyone, so they become public; hidden ones stay private.
"""
from django.db import migrations, models


def displayed_become_public(apps, schema_editor):
    Playlist = apps.get_model("playlists", "Playlist")
    Playlist.objects.filter(is_displayed=True).update(is_public=True)


class Migration(migrations.Migration):
    dependencies = [
        ("playlists", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="playlist",
            name="is_public",
            field=models.BooleanField(default=False),
        ),
        # Reverse: nothing to undo, the column is dropped by the AddField reverse.
        migrations.RunPython(displayed_become_public, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="playlist",
            constraint=models.CheckConstraint(
                condition=models.Q(is_displayed=False) | models.Q(is_public=True),
                name="playlists_displayed_playlist_is_public",
            ),
        ),
    ]
