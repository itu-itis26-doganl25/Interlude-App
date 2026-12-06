"""Create the private Azure media container if it does not exist yet.

Safe to run repeatedly (local Azurite, VM setup, deploys). Does nothing
when Azure is not configured and media is stored on the local filesystem.
"""
from azure.core.exceptions import ResourceExistsError
from django.core.files.storage import storages
from django.core.management.base import BaseCommand
from storages.backends.azure_storage import AzureStorage


class Command(BaseCommand):
    help = "Create the private Azure media container if it is missing."

    def handle(self, *args, **options):
        storage = storages["default"]
        if not isinstance(storage, AzureStorage):
            self.stdout.write("Azure storage is not configured; nothing to do.")
            return

        name = storage.azure_container
        try:
            # No public_access argument: the container stays private, so media
            # is only reachable through the time-limited SAS URLs from settings.
            storage.client.create_container()
        except ResourceExistsError:
            self.stdout.write(f"Container '{name}' already exists.")
        else:
            self.stdout.write(self.style.SUCCESS(f"Created private container '{name}'."))
