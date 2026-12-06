"""
WBS-6.1 media upload tests.

Storage is swapped for InMemoryStorage, so these tests never touch Azure or
the local media/ folder, even if .env has real credentials.
Test files are generated in memory; no fixture files are needed.

Place in apps/catalogue/tests/test_media_upload.py
(next to media_samples.py).
"""
from django.contrib.auth import get_user_model
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.catalogue.models import Song

from .media_samples import fake_audio, fake_image, png, wav

User = get_user_model()

IN_MEMORY_STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}


def make_wav(seconds=2):
    return wav(seconds=seconds)


def make_png():
    return png()


@override_settings(STORAGES=IN_MEMORY_STORAGES)
class SongUploadTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        # Adjust to accounts.User if the role field/values are named differently.
        def make(username, role):
            return User.objects.create_user(
                username, email=f"{username}@test.local", password="pw-12345!", role=role
            )

        cls.musician = make("muse", "musician")
        cls.other = make("other", "musician")
        cls.listener = make("lis", "listener")

    def upload(self, user, **files):
        self.client.force_authenticate(user)
        data = {"title": "Test track", **files}
        if "audio_file" not in files:
            data["audio_file"] = make_wav()
        return self.client.post(reverse("song-list"), data, format="multipart")

    # --- happy path -----------------------------------------------------
    def test_musician_uploads_audio_and_cover(self):
        res = self.upload(self.musician, cover=make_png())
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)

        song = Song.objects.get(pk=res.data["id"])
        self.assertTrue(default_storage.exists(song.audio_file.name))
        self.assertTrue(default_storage.exists(song.cover.name))
        self.assertTrue(song.audio_file.name.startswith(f"audio/{self.musician.id}/"))
        self.assertNotIn("track", song.audio_file.name)  # original name not kept
        # Metadata comes from the file content
        self.assertEqual(song.duration_seconds, 2)
        self.assertGreater(song.file_size, 0)
        self.assertTrue(song.mime_type.startswith("audio/"))
        # Raw audio location is never exposed
        self.assertNotIn("audio_file", res.data)

    def test_client_cannot_set_duration_or_mime(self):
        res = self.upload(self.musician, duration_seconds=999, mime_type="text/html")
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        song = Song.objects.get(pk=res.data["id"])
        self.assertEqual(song.duration_seconds, 2)
        self.assertNotEqual(song.mime_type, "text/html")

    # --- validation -----------------------------------------------------
    def test_rejects_wrong_extension(self):
        bad = SimpleUploadedFile("virus.exe", b"MZ...", content_type="audio/mpeg")
        res = self.upload(self.musician, audio_file=bad)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("audio_file:", res.json()["error"]["message"])

    def test_rejects_fake_audio_with_valid_extension(self):
        res = self.upload(self.musician, audio_file=fake_audio())
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("audio_file:", res.json()["error"]["message"])
        self.assertEqual(Song.objects.count(), 0)

    def test_rejects_fake_image(self):
        res = self.upload(self.musician, cover=fake_image())
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("cover:", res.json()["error"]["message"])

    @override_settings(MAX_AUDIO_UPLOAD_MB=0)
    def test_rejects_too_large_audio(self):
        res = self.upload(self.musician)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("audio_file:", res.json()["error"]["message"])

    # --- permissions ----------------------------------------------------
    def test_listener_cannot_upload(self):
        res = self.upload(self.listener)
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_anonymous_cannot_upload(self):
        res = self.client.post(
            reverse("song-list"), {"title": "x", "audio_file": make_wav()}, format="multipart"
        )
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_other_musician_cannot_replace_file(self):
        song_id = self.upload(self.musician).data["id"]
        self.client.force_authenticate(self.other)
        res = self.client.patch(
            reverse("song-detail", args=[song_id]), {"audio_file": make_wav()}, format="multipart"
        )
        self.assertIn(res.status_code, (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND))

    # --- replace / delete cleans up storage ------------------------------
    def test_replacing_audio_deletes_old_blob(self):
        song_id = self.upload(self.musician).data["id"]
        old_name = Song.objects.get(pk=song_id).audio_file.name

        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.patch(
                reverse("song-detail", args=[song_id]),
                {"audio_file": make_wav(seconds=3)},
                format="multipart",
            )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)

        song = Song.objects.get(pk=song_id)
        self.assertFalse(default_storage.exists(old_name))
        self.assertTrue(default_storage.exists(song.audio_file.name))
        self.assertEqual(song.duration_seconds, 3)

    def test_metadata_edit_does_not_require_audio(self):
        song_id = self.upload(self.musician).data["id"]
        res = self.client.patch(
            reverse("song-detail", args=[song_id]), {"title": "Renamed"}, format="multipart"
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)

    def test_deleting_song_deletes_files(self):
        song_id = self.upload(self.musician, cover=make_png()).data["id"]
        song = Song.objects.get(pk=song_id)
        names = [song.audio_file.name, song.cover.name]

        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.delete(reverse("song-detail", args=[song_id]))
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        for name in names:
            self.assertFalse(default_storage.exists(name))
