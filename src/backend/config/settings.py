"""
Django settings for the Interlude backend.

All environment-specific values come from environment variables. 
Nothing secret is committed to the repository.
"""
from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DEBUG=(bool, False),
    ALLOWED_HOSTS=(list, ["localhost", "127.0.0.1"]),
    CSRF_TRUSTED_ORIGINS=(list, []),
    AZURE_ACCOUNT_NAME=(str, ""),
    AZURE_ACCOUNT_KEY=(str, ""),
    AZURE_CONNECTION_STRING=(str, ""),
    AZURE_MEDIA_CONTAINER=(str, "media"),
    MEDIA_URL_EXPIRY_SECONDS=(int, 3600),
    MAX_AUDIO_UPLOAD_MB=(int, 50),
    MAX_IMAGE_UPLOAD_MB=(int, 5),
    MEDIA_SERVER_URL=(str, "http://localhost:8080"),
    MEDIA_SERVER_SECRET=(str, ""),
    MEDIA_TOKEN_TTL_SECONDS=(int, 120),
    MEDIA_SERVER_INTERNAL_URL=(str, ""),
    MEDIA_CONTROL_TIMEOUT_SECONDS=(float, 3),
    BACKEND_BASE_URL=(str, "http://localhost:8000"),
    REDIS_URL=(str, ""),
    ROOM_RECONNECT_GRACE_SECONDS=(float, 30),
    ROOM_CAPACITY=(int, 10),
    ROOM_CHAT_MAX_MESSAGES=(int, 5),
    ROOM_CHAT_WINDOW_SECONDS=(float, 5),
)
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("SECRET_KEY")
DEBUG = env("DEBUG")
ALLOWED_HOSTS = env("ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env("CSRF_TRUSTED_ORIGINS")

# --------------------------------------------------------------------------
# Applications
# --------------------------------------------------------------------------
DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]
THIRD_PARTY_APPS = [
    "channels",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "django_filters",
    "drf_spectacular",
    "storages",
]
LOCAL_APPS = [
    "apps.accounts",   # owner: C — users, roles, profiles
    "apps.catalogue",  # owner: A — songs, albums, media, search, streaming
    "apps.rooms",      # owner: D — listening rooms, presence, chat
    "apps.analytics",  # owner: E/F — listening events, metrics
    "apps.playlists",  # owner: E — playlists (WBS-8.3)
    "apps.profiles",   # owner: C — profile pages and editing (WBS-4.x)
    "apps.moderation", # owner: C — copyright reports and takedowns (WBS-3.3)
    "apps.library",    # owner: A — saved albums and playlists, library overview
]
# daphne must come before django.contrib.staticfiles: it replaces runserver with
# an ASGI version that also serves WebSockets (WBS-10.1).
INSTALLED_APPS = ["daphne"] + DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    "config.middleware.ApiErrorMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# --------------------------------------------------------------------------
# Database — SQLite by default, PostgreSQL via DATABASE_URL (docker-compose)
# --------------------------------------------------------------------------
DATABASES = {
    "default": env.db("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}"),
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --------------------------------------------------------------------------
# Auth — custom user model must exist before the first migration
# --------------------------------------------------------------------------
AUTH_USER_MODEL = "accounts.User"

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",  # per plan, section 1.4
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

# Username or e-mail login for the web, the mobile app and the admin (WBS-2.1).
AUTHENTICATION_BACKENDS = ["apps.accounts.backends.EmailOrUsernameBackend"]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# --------------------------------------------------------------------------
# REST framework + OpenAPI schema (the shared API contract)
# --------------------------------------------------------------------------
REST_FRAMEWORK = {
    "EXCEPTION_HANDLER": "config.exceptions.api_exception_handler",
    "DEFAULT_AUTHENTICATION_CLASSES": [
        # JWT first: the mobile app sends "Authorization: Bearer <token>".
        # Being first also makes unauthenticated requests return 401 (FR-07)
        # instead of 403.
        "rest_framework_simplejwt.authentication.JWTAuthentication",
        # Web app: Django session cookie + CSRF protection.
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        # Deny by default (NFR-02): views must opt in to anything more open.
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Interlude API",
    "DESCRIPTION": "Backend API for the Interlude social music app.",
    "VERSION": "0.1.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# --------------------------------------------------------------------------
# JWT for the mobile app (WBS-2.1). Web uses sessions instead.
# --------------------------------------------------------------------------
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    # Mobile users stay signed in across launches; rotation + blacklist limit the risk.
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
     # A password change ends every access token at once, not only when it expires (FR-62):
    # tokens carry a hash of the password hash, which is checked on every request.
    "CHECK_REVOKE_TOKEN": True,
}

# --------------------------------------------------------------------------
# Room audio media server (src/server, WBS-9.1 / 11.x)
# Joining a room returns a short-lived token signed with this shared secret;
# the Go media server checks it. Without a secret, rooms work without audio.
# --------------------------------------------------------------------------
MEDIA_SERVER_URL = env("MEDIA_SERVER_URL")
MEDIA_SERVER_SECRET = env("MEDIA_SERVER_SECRET")
MEDIA_TOKEN_TTL_SECONDS = env("MEDIA_TOKEN_TTL_SECONDS")
# Room playback (WBS-11.2): Django sends the host's commands to the media
# server. MEDIA_SERVER_INTERNAL_URL is an optional private address for that
# (e.g. inside the Azure network); otherwise MEDIA_SERVER_URL is used.
MEDIA_SERVER_INTERNAL_URL = env("MEDIA_SERVER_INTERNAL_URL")
MEDIA_CONTROL_TIMEOUT_SECONDS = env("MEDIA_CONTROL_TIMEOUT_SECONDS")
# Kick / ban (WBS-10.5): waits between retries when telling the media server to
# drop a removed user's audio (first try is immediate). ~15 s in all.
MEDIA_REMOVE_RETRY_SECONDS = (1, 2, 4, 8)
# Where the media server can download audio stored on this server's disk (local
# development). With Azure Blob Storage, stream URLs are absolute already.
BACKEND_BASE_URL = env("BACKEND_BASE_URL")

# --------------------------------------------------------------------------
# Room WebSockets (WBS-10.1): ws/rooms/<id>/ for presence, later chat.
# One process (daphne serving HTTP and WebSockets) can use the in-memory
# channel layer. With more than one process, set REDIS_URL so a REST call
# handled by one process reaches sockets held by another.
# --------------------------------------------------------------------------
if env("REDIS_URL"):
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {"hosts": [env("REDIS_URL")]},
        }
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

# A dropped socket only marks someone offline. If they have not reconnected
# after this many seconds, they leave the room (host passes on, NFR-13).
ROOM_RECONNECT_GRACE_SECONDS = env("ROOM_RECONNECT_GRACE_SECONDS")

# At most this many people in a room, host included (FR-49, WBS-9.3).
ROOM_CAPACITY = env("ROOM_CAPACITY")

# Chat flood limit (WBS-10.2): at most this many messages per socket per window.
ROOM_CHAT_MAX_MESSAGES = env("ROOM_CHAT_MAX_MESSAGES")
ROOM_CHAT_WINDOW_SECONDS = env("ROOM_CHAT_WINDOW_SECONDS")

# --------------------------------------------------------------------------
# Static & media storage
# Local filesystem by default; Azure Blob Storage when credentials are set.
# For local Azure testing, run Azurite (see docker-compose.yml) and set
# AZURE_CONNECTION_STRING.
# --------------------------------------------------------------------------
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

MEDIA_URL_EXPIRY_SECONDS = env("MEDIA_URL_EXPIRY_SECONDS")
MAX_AUDIO_UPLOAD_MB = env("MAX_AUDIO_UPLOAD_MB")
MAX_IMAGE_UPLOAD_MB = env("MAX_IMAGE_UPLOAD_MB")

_azure_configured = bool(env("AZURE_CONNECTION_STRING") or env("AZURE_ACCOUNT_NAME"))

if _azure_configured:
    _azure_options = {
        "azure_container": env("AZURE_MEDIA_CONTAINER"),
        # Private container: every URL is a time-limited SAS URL
        "expiration_secs": MEDIA_URL_EXPIRY_SECONDS,
        "overwrite_files": False,
    }
    if env("AZURE_CONNECTION_STRING"):
        _azure_options["connection_string"] = env("AZURE_CONNECTION_STRING")
    else:
        _azure_options["account_name"] = env("AZURE_ACCOUNT_NAME")
        _azure_options["account_key"] = env("AZURE_ACCOUNT_KEY")
    _default_storage = {
        "BACKEND": "storages.backends.azure_storage.AzureStorage",
        "OPTIONS": _azure_options,
    }
else:
    _default_storage = {"BACKEND": "django.core.files.storage.FileSystemStorage"}

STORAGES = {
    "default": _default_storage,
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

# --------------------------------------------------------------------------
# Internationalisation
# --------------------------------------------------------------------------
LANGUAGE_CODE = "en-us"
TIME_ZONE = "Europe/Istanbul"
USE_I18N = True
USE_TZ = True

# --------------------------------------------------------------------------
# Production hardening (active when DEBUG is off)
# --------------------------------------------------------------------------
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
