# Profile fields on the user: avatar, bio and musician links (WBS-4.1).

import apps.accounts.models
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0003_user_display_name"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="avatar",
            field=models.FileField(
                blank=True, upload_to=apps.accounts.models.avatar_upload_path
            ),
        ),
        migrations.AddField(
            model_name="user",
            name="bio",
            field=models.CharField(blank=True, max_length=160),
        ),
        migrations.AddField(
            model_name="user",
            name="links",
            field=models.JSONField(blank=True, default=list),
        ),
    ]
