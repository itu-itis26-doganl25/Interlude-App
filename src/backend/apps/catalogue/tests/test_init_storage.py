"""Tests for the init_storage management command (no real Azure needed)."""
from io import StringIO
from unittest import mock

import pytest
from azure.core.exceptions import ResourceExistsError
from django.core.management import call_command

# django-storages 1.14.6 calls datetime.utcnow() in AzureStorage.__init__;
# that warning is the library's, not ours.
pytestmark = pytest.mark.filterwarnings(
    "ignore:datetime.datetime.utcnow:DeprecationWarning:storages.backends.azure_storage"
)

AZURE_STORAGES = {
    "default": {
        "BACKEND": "storages.backends.azure_storage.AzureStorage",
        "OPTIONS": {
            "azure_container": "media",
            "account_name": "devstoreaccount1",
            "account_key": "a2V5",
        },
    },
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}


def run():
    out = StringIO()
    call_command("init_storage", stdout=out)
    return out.getvalue()


def test_does_nothing_without_azure():
    # conftest swaps default storage for InMemoryStorage
    assert "nothing to do" in run()


@pytest.fixture
def container_client(settings):
    settings.STORAGES = AZURE_STORAGES
    with mock.patch(
        "storages.backends.azure_storage.AzureStorage.client",
        new_callable=mock.PropertyMock,
    ) as client_prop:
        yield client_prop.return_value


def test_creates_private_container(container_client):
    assert "Created private container 'media'" in run()
    container_client.create_container.assert_called_once_with()  # no public access


def test_existing_container_is_fine(container_client):
    container_client.create_container.side_effect = ResourceExistsError("exists")
    assert "already exists" in run()
