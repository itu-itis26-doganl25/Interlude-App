"""
Tiny but *real* media files for tests, generated in memory.

The upload validators parse file content (mutagen / Pillow), so tests can no
longer use fake bytes like b"ID3fake". Use these helpers instead.

Place in apps/catalogue/tests/media_samples.py
"""
import io
import wave

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

# One MPEG-1 Layer III frame: 128 kbps, 44.1 kHz, mono, no CRC.
# Frame length = 144 * 128000 / 44100 = 417 bytes (4-byte header + 413 bytes).
# Silent frames are valid MP3 data; each one lasts 1152 / 44100 s (~26 ms).
_MP3_FRAME = b"\xff\xfb\x90\xc4" + b"\x00" * 413
_FRAMES_PER_SECOND = 44100 / 1152  # ~38.3


def mp3(name="track.mp3", seconds=1):
    data = _MP3_FRAME * round(seconds * _FRAMES_PER_SECOND)
    return SimpleUploadedFile(name, data, content_type="audio/mpeg")


def wav(name="track.wav", seconds=1):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(8000)
        w.writeframes(b"\x00\x00" * 8000 * seconds)
    return SimpleUploadedFile(name, buf.getvalue(), content_type="audio/wav")


def png(name="cover.png"):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "purple").save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


def fake_audio(name="song.mp3"):
    """Right extension, wrong content: must be rejected."""
    return SimpleUploadedFile(name, b"definitely not audio" * 50, content_type="audio/mpeg")


def fake_image(name="cover.png"):
    return SimpleUploadedFile(name, b"not an image", content_type="image/png")
