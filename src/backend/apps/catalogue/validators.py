"""
Upload validation for audio and cover-image files (WBS-6.1).

Three layers per file:
  1. extension  - cheap first filter, gives a clear message
  2. size       - limits come from settings (MAX_*_UPLOAD_MB env vars)
  3. content    - the file is actually parsed (mutagen / Pillow), so a renamed
                  .exe or a broken file is rejected even with a valid extension

Validators run on new uploads only. Files already in storage are skipped, so
saving a song in the admin does not re-download its audio from Blob Storage.
"""
import mutagen
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import FileExtensionValidator
from PIL import Image, UnidentifiedImageError

AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "flac", "m4a"]
IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"]

# Standard (IANA) audio types, used when mutagen reports several aliases.
PREFERRED_MIME_TYPES = ("audio/mpeg", "audio/wav", "audio/ogg", "audio/flac", "audio/mp4")

validate_audio_extension = FileExtensionValidator(allowed_extensions=AUDIO_EXTENSIONS)
validate_image_extension = FileExtensionValidator(allowed_extensions=IMAGE_EXTENSIONS)


def _is_new_upload(file) -> bool:
    """
    True for a file that is being uploaded now. A FieldFile that is already
    saved in storage has _committed=True; an UploadedFile has no such flag.
    """
    return not getattr(file, "_committed", False)


# --------------------------------------------------------------------------
# Size
# --------------------------------------------------------------------------
def _check_size(file, max_mb: int) -> None:
    if not _is_new_upload(file):
        return
    if file.size > max_mb * 1024 * 1024:
        raise ValidationError(
            "File is too large (max %(max)s MB).",
            code="file_too_large",
            params={"max": max_mb},
        )


def validate_audio_size(file) -> None:
    _check_size(file, settings.MAX_AUDIO_UPLOAD_MB)


def validate_image_size(file) -> None:
    _check_size(file, settings.MAX_IMAGE_UPLOAD_MB)


# --------------------------------------------------------------------------
# Content
# --------------------------------------------------------------------------
def read_audio_info(file) -> tuple[int, str]:
    """
    Parse the audio and return (duration_seconds, mime_type).
    Raises ValidationError if the file is not playable audio.

    The file position is reset afterwards; otherwise storage would save an
    empty or truncated file.
    """
    file.seek(0)
    try:
        audio = mutagen.File(file)
    except mutagen.MutagenError:
        audio = None
    finally:
        file.seek(0)

    # Note: `if audio` would be wrong here. mutagen objects act like a dict of
    # tags, so a valid file with no tags is falsy.
    info = getattr(audio, "info", None) if audio is not None else None
    length = getattr(info, "length", 0) or 0
    if not length:
        raise ValidationError("File is not a valid audio file.", code="invalid_audio")

    # mutagen lists several aliases per format, sometimes a non-standard one
    # first (MP3 -> "audio/mp3"). Prefer the standard type browsers expect.
    mimes = list(getattr(audio, "mime", None) or [])
    mime = next((m for m in PREFERRED_MIME_TYPES if m in mimes), mimes[0] if mimes else "")
    return max(1, round(length)), mime


def validate_audio_content(file) -> None:
    if _is_new_upload(file):
        read_audio_info(file)


def validate_image_content(file) -> None:
    if not _is_new_upload(file):
        return
    file.seek(0)
    try:
        with Image.open(file) as image:
            image.verify()
            fmt = (image.format or "").upper()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise ValidationError("File is not a valid image.", code="invalid_image") from exc
    finally:
        file.seek(0)

    if fmt not in {"JPEG", "PNG", "WEBP"}:
        raise ValidationError(
            "Cover must be a JPEG, PNG or WebP image.", code="invalid_image"
        )
