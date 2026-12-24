"""
Azure Blob Storage for media, with picture URLs that browsers can cache.

The container is private, so every URL is signed and expires. django-storages signs
with "now + expiry", which gives the same picture a new address on every request: the
browser never finds it in its cache and downloads it again on every page.

Pictures therefore expire at fixed times. All URLs made within one period
(MEDIA_URL_EXPIRY_SECONDS) are the same, and each is valid for one to two periods.
Audio is not affected: streaming.py asks for its own expiry.

Keep "azure" in the class or module name: seed_demo_genres looks for it to refuse
writing demo data to Azure.
"""
import time
from datetime import datetime, timezone

from storages.backends.azure_storage import AzureStorage

from .validators import IMAGE_EXTENSIONS


class MediaAzureStorage(AzureStorage):
    def url(self, name, expire=None, parameters=None, mode="r"):
        period = self.expiration_secs
        is_picture = name.lower().endswith(tuple(f".{ext}" for ext in IMAGE_EXTENSIONS))
        if expire is None and period and is_picture:
            expire = datetime.fromtimestamp(
                (int(time.time()) // period + 2) * period, tz=timezone.utc
            )
            # Sent back by Azure as the Cache-Control header, also for existing files.
            parameters = {"cache_control": f"private, max-age={period}", **(parameters or {})}
        return super().url(name, expire=expire, parameters=parameters, mode=mode)

    def _expire_at(self, expire):
        # `url` above passes the exact time; everything else passes seconds from now.
        return expire if isinstance(expire, datetime) else super()._expire_at(expire)
