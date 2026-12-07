# Adds User.display_name (WBS-2.1, mobile contract) and fills it for existing users.

from django.db import migrations, models


def fill_display_names(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    for user in User.objects.filter(display_name=""):
        user.display_name = user.username[:40]
        user.save(update_fields=["display_name"])


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0002_alter_user_managers_alter_user_role_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="display_name",
            field=models.CharField(blank=True, max_length=40),
        ),
        migrations.RunPython(fill_display_names, migrations.RunPython.noop),
    ]
