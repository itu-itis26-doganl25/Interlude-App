# Interlude Test Plan (WBS-15.1)

Owner: D (Kağan Temur). Issue #159. Feeds the system test in #73 (WBS-15.3).

## 1. Purpose and approach

Interlude was built test-first: each feature's tests were written and agreed
before its code (red, then green), and every pull request runs them in CI. This
plan collects those tests in one place, maps them to the requirements, and
adds the manual system scenarios that only make sense on the deployed system.

Testing has three parts (Project Plan, T-15):

| WBS | What | Who |
|---|---|---|
| WBS-15.1 | This plan: test levels, tools, test cases for each module | D |
| WBS-15.2 | Unit and integration tests for each module, written by its owner | Everyone |
| WBS-15.3 | System scenarios on Azure staging, regression runs, final coverage report (#73) | D, B |

## 2. Test levels

| Level | What it checks | Where |
|---|---|---|
| Unit | One function, model, hook or component on its own | Every module |
| Integration | An API endpoint with the database; a WebSocket consumer with the channel layer; a web page with the real router, session and a mocked socket; Django with a fake media server | Backend, web, Go |
| System | The deployed apps working together on Azure staging, by hand, in a browser and on a phone | Section 5, run in #73 |
| Regression | The whole automated suite, run on every pull request and again before release | CI |

## 3. Tools and how to run them

| Part | Tools | Run (from the folder) | CI workflow |
|---|---|---|---|
| Backend (`src/backend`) | pytest, pytest-django, pytest-asyncio, pytest-cov, Channels test communicators; ruff | `pytest` | `backend-ci.yml`, fails under 70% coverage |
| Web (`src/frontend`) | Vitest, Testing Library, jsdom; ESLint; `tsc` | `npm test`, `npm run lint`, `npm run build` | `ci.yml` |
| Media server (`src/server`) | `go test` with real Pion peers in-process; `-race`; `go vet` | `go test -race ./...` | (run locally and before release) |
| Mobile (`src/mobile`) | Jest, React Native Testing Library; ESLint; `tsc` | `npm test`, `npm run lint`, `npm run typecheck` | `mobile-ci.yml` |

Test data: the backend uses a fresh test database per test and swaps Azure
Blob Storage for in-memory storage, so no test reaches Azure. The web and
mobile tests mock `fetch` and the WebSocket. The Go tests start real WebRTC
peers on localhost.

## 4. Test cases by module

Counts are test functions (backend, Go) or `it`/`test` cases (web, mobile
files) on `development` on 17.12.2026. Requirement IDs are the ones the tests
cite in their names or comments.

### 4.1 Accounts, roles and authentication (WBS-2, WBS-3)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-03, FR-04, NFR-01 | Register with a unique username and e-mail; passwords hashed; validation errors | `tests/backend/accounts/test_auth_api.py`, `test_models.py`; web `auth/RegisterPage` |
| FR-05, FR-06, FR-07 | Log in with username or e-mail; wrong password and unknown user answer the same; log out (web session) | `test_auth_api.py`; web `auth/LoginPage`, `SignOut`, `SessionContext` |
| FR-40 | Mobile login and logout with JWT, token refresh | `test_auth_api.py`; mobile `providers/AuthProvider`, `services/authService` |
| FR-09, FR-10 | Listener, musician and admin roles; admin user management | `test_permissions.py`, `test_user_admin_api.py` |
| FR-01 | Shared layout and routing; signed-out users are sent to login | web `AppRoutes` |
| NFR-02 | Every endpoint except registration and login needs a login | playlists, analytics, rooms API tests |
| FR-63 | Delete your own account after confirming; your data goes with it | `test_account_deletion.py` |

64 backend tests, 31 web.

### 4.2 Profiles, follows, friends and privacy (WBS-4)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-12, FR-13 | View and edit listener and musician profiles, avatar upload | `tests/backend/profiles/test_profile_api.py`; web `profiles/ProfilePage`, `EditProfilePage`, `Avatar` |
| FR-45, FR-46 | Follow and unfollow with an optimistic update; follower and following lists | `test_follow_api.py`; web `FollowButton`, `FollowListPages`, `FollowIntegration` |
| FR-59 | Friends' live listening, respecting privacy settings | `test_live_status.py`; web `friends/FriendsListening` |
| — | User search | mobile `hooks/use-user-search`, `screens/user-search` |

77 backend tests, 67 + 11 web.

### 4.3 Catalogue, upload, streaming and library (WBS-5, WBS-6, WBS-8)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-17, FR-18 | Browse the catalogue, genres, popularity sort | `apps/catalogue/tests/test_api.py`, `test_genres.py`; web `catalogue/CataloguePage` |
| FR-19 | Combined search over songs, albums and artists | `test_search.py`, `test_combined_search.py`; web `SearchPage`, `SearchBox` |
| FR-20 | Album and track pages, likes | `test_likes.py`; web `AlbumPage`, `TrackPage` |
| WBS-6.1 | Musicians upload audio and covers; type and size checks; storage set up | `test_media_upload.py`, `test_init_storage.py` |
| WBS-8.1 | Signed stream URLs, refresh, batch lookup, errors | `test_streaming.py`; web `player/streaming` |
| FR-11, FR-52 | Report a song for copyright; admins review and take it down | `tests/backend/moderation/` |
| — | Saved albums and playlists, library overview | `apps/library/tests/test_library_api.py`; mobile `providers/LibraryProvider` |

224 + 34 catalogue and library tests, 23 moderation, 67 web.

### 4.4 Player, queue, history and discovery (WBS-7, WBS-8, WBS-12)

| Requirement | Cases | Automated in |
|---|---|---|
| WBS-8.2 | Play, pause, seek, next and previous; queue order; queue restored after reload | web `player/PlayerProvider`, `queue`, `restoreQueue`; mobile `providers/PlayerProvider`, `screens/player` |
| FR-53 | Playback recovery after a reload or a lost connection; listening events queued while offline | web `analytics/playbackRecovery`, `eventQueue`; mobile `services/listeningOutbox`, `providers/player-recovery` |
| FR-35 | Record listening events (individual or room context) | `tests/backend/analytics/test_events.py` |
| FR-22, FR-55, FR-56 | Home feed: recently played, trending this week, listening history, up next | `test_discovery.py`, `test_browse.py`, `test_up_next.py`; web `discovery/` |
| NFR-06 | Lists load with a fixed number of queries | `test_up_next.py`, `test_browse.py` |

106 analytics tests (shared with 4.6), 70 player and 15 discovery web tests.

### 4.5 Playlists (WBS-8.3)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-47 | Create, add, remove, reorder, rename and delete; add a whole album | `tests/backend/playlists/test_playlist_api.py`, `test_add_album_and_hearts.py`; web `playlists/PlaylistIntegration` |
| FR-48 | Private, link-only and public playlists; public ones on the owner's profile | `test_visibility.py` |
| — | Description and cover picture | `test_description_and_cover.py` |

61 backend tests, 48 web.

### 4.6 Analytics and dashboards (WBS-12, WBS-13)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-36, FR-38, FR-39 | Musician statistics: a play counts as complete, or skipped after 30 s; ranges; top songs | `test_stats.py`, `test_studio.py` |
| FR-37, FR-38 | Musician dashboard page with chart and range filter | web `analytics/DashboardPage`, `studio/Studio` |
| WBS-12.2 | A listener's own statistics | `test_listener_stats.py` |

32 + 19 web tests.

### 4.7 Rooms: access, presence and chat (WBS-9, WBS-10)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-26, FR-27, FR-28 | Create a room (creator is host), list and join, leave; optional description | `tests/backend/rooms/test_room_api.py`, `test_services.py`, `test_description.py` |
| FR-49, FR-50, FR-51 | At most 10 people; public and private rooms; search | `test_access.py` |
| FR-57, FR-65 | Invite links for private rooms; host approves or declines join requests live | `test_access.py`, `test_join_requests.py`; web `RoomDialogs` |
| FR-29, NFR-13 | Room snapshot; who is online; leaving by not coming back; host handed on | `test_presence.py` |
| FR-30 | Chat: send, history, rate limit, length limit, speech bubbles | `test_chat.py`; web `rooms/RoomChat`, `RoomIntegration` |
| FR-61, NFR-14 | Whispers: only sender and recipient see them, live and in history; a draft never goes public | `test_whispers.py`; web `RoomModeration`; mobile `screens/room-moderation` |
| FR-62 | Host kicks or bans; a banned user can't rejoin; their audio is cut | `test_moderation.py`, Go `remove_test.go`; web `RoomModeration` |

246 backend room tests (with 4.8), 108 web room tests.

### 4.8 Song requests and synchronized playback (WBS-9.6, WBS-11)

| Requirement | Cases | Automated in |
|---|---|---|
| FR-58 | Request a song; host approves (adds it to the queue) or rejects; live status updates; restored after reconnect | `test_song_requests.py`, `test_song_requests_socket.py`; web `SongRequestsIntegration`, `SongRequestsPanel` |
| FR-32 | Media token only for participants; short-lived | `test_media_token.py` |
| FR-34 | Only the host loads, plays, pauses, seeks and skips | `test_playback.py`, `test_media_control.py`, Go `control_test.go` |
| FR-33 | Late joiners hear the current position; pause stops audio; rooms don't hear each other | Go `stream_test.go`, `room_test.go`, `rooms_test.go` |
| NFR-09 | Drift between listeners stays within budget (target ≤ 500 ms) | Go `room_test.go`, `player_test.go`; **manual on staging (ST-15)** |
| WBS-11.2 | STUN/TURN config, ICE servers, CORS, token auth | Go `ice_test.go`, `ice_handler_test.go`, `turn_test.go`, `cors_test.go`, `auth_test.go`, `network_test.go` |

49 Go tests.

### 4.9 Mobile app (F)

58 test files, covering screens (login, browse, library, player, rooms,
room moderation, create room, studio, profiles, settings), hooks (rooms,
listening sync, privacy, search), services (auth, music, library, rooms,
listening outbox, connectivity) and room links. The same requirements as above,
from the phone.

### 4.10 Requirements not traced to a test

These FR numbers are not cited by any test name or comment. Each owner checks
whether they're covered under another name, cut from scope, or need a test:

FR-02, FR-08, FR-14–FR-16, FR-21, FR-23–FR-25, FR-31, FR-41–FR-44, FR-54,
FR-60, FR-64.

## 5. System test scenarios (manual, on staging)

Run in #73 on Azure staging, after the latest `development` is deployed.
Each one needs two accounts (host and listener) and, for the room scenarios,
two devices or browsers. Record pass or fail, the date, and the defect issue
for each failure.

| ID | Scenario | Steps | Expected | Req. |
|---|---|---|---|---|
| ST-01 | Sign up and sign in | Register a listener; sign out; sign in by e-mail, then by username; sign in on mobile | Each works; a wrong password says only "invalid credentials" | FR-03–07, FR-40 |
| ST-02 | Profile and follows | Edit name, bio and avatar; follow a musician from another account | Changes show on the profile; follower counts update | FR-12, FR-13, FR-45 |
| ST-03 | Upload and stream | As a musician, upload a song with a cover; as a listener, find it in search and play it | Upload succeeds; the song streams from Blob Storage | WBS-6.1, FR-19 |
| ST-04 | Player and recovery | Queue three songs; skip; reload mid-song | Queue order kept; playback resumes near the same point | WBS-8.2, FR-53 |
| ST-05 | Playlists | Create, add an album, reorder, make public | Shows on the profile; a link opens it for another user | FR-47, FR-48 |
| ST-06 | Discovery and stats | Listen to a few songs; open Home and the musician dashboard | Recently played and dashboard counts include them | FR-35–39, FR-55 |
| ST-07 | Create and join a public room | Host creates a room; listener finds it by search and joins | Both see each other in the participant list | FR-26, FR-27, FR-51 |
| ST-08 | Private room by invite | Host makes a private, approval-only room; listener opens the invite link | Host sees the request live; approve lets them in, decline doesn't | FR-50, FR-57, FR-65 |
| ST-09 | Capacity | Fill a room to 10 | The 11th person is refused with "room full" | FR-49 |
| ST-10 | Chat and presence | Chat both ways; close the listener's tab and reopen within a minute; close it for longer | Messages appear live; listener comes back without a "left" message; after the timeout they leave | FR-29, FR-30, NFR-13 |
| ST-11 | Whisper | Listener whispers to host; a third participant watches | Only host and listener see it, also after a reload | FR-61, NFR-14 |
| ST-12 | Kick and ban | Host kicks one listener and bans another | Both are removed and their audio stops; the kicked one can rejoin, the banned one can't | FR-62 |
| ST-13 | Song requests | Listener requests a song; host approves one and rejects another | Statuses update live for both; the approved song enters the queue | FR-58 |
| ST-14 | Room audio | Host loads and plays a song; listener on another network joins late | Both hear it; the late joiner starts at the current position; pause stops both | FR-32–34 |
| ST-15 | Sync and drift | Two listeners on different networks (one on eduroam) for 5 minutes | Drift reported by the media server stays within NFR-09; audio stays in step by ear | NFR-09 |
| ST-16 | TURN | Force relay on one listener (or use eduroam) | Audio plays; the TURN server shows relayed traffic | WBS-11.2 |
| ST-17 | Host-only control | Listener tries play/pause/skip (UI and a crafted socket message) | Refused with `not_host` | FR-34 |
| ST-18 | Account deletion | Delete an account that hosts a live room | Account is gone; participants are told and the room is handed on or closed (known gap: participants are not told yet) | FR-63 |
| ST-19 | Mobile | Repeat ST-01, ST-07, ST-10 and ST-14 on the phone (dev build for audio) | Same results as the web | — |
| ST-20 | Responsive web | Open Home, a room and the player at phone and desktop widths | Nothing cut off or overlapping | — |

## 6. Entry and exit criteria

**Entry (start the system test):** `development` deployed to staging; all
three CI workflows green; migrations applied; the media server and TURN
reachable.

**Exit (ready for release, #74):**

- every automated suite passes (backend, web, Go with `-race`, mobile)
- backend coverage stays above the 70% CI gate (currently about 98%)
- ST-01 to ST-20 pass, or each failure has an issue its owner accepted as not
  blocking
- the requirements in 4.10 are each covered, out of scope, or have an issue

## 7. Defects

A failure becomes a GitHub issue assigned to the module owner, with steps, the
expected and the actual result. Fixes come with a test that fails without
them, then the scenario is run again.
