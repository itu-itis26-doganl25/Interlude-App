# Software Engineering — Test Specification

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E Software Engineering |
| **Report name** | Test Specification |
| **Project title** | Interlude Music App |
| **Group name / number** | Nova |
| **Group members** | Şevval Tüfekçi — 150230079; Lara Doğan — 150250706; Sudenaz Hasret — 150230072; M. Kağan Temur — 150230093; Efe Arda Demir — 150240078; Ahmet Taha Angın — 150230034 |
| **Instructor** | Ayşe Tosun Kühn |
| **Submission date** | 2026-12-25 |
| **Document version** | 1.2 (release v1.0) |

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 0.1 | 2026-12-17 | M. Kağan Temur | 2.1, 2.2, 3 | Added | Test plan (WBS-15.1, `docs/TestPlan.md`): levels, tools, cases per module, ST-01–ST-20 |
| 0.2 | 2026-12-24 | Lara Doğan | 4 | Added | Final integration and regression report (WBS-15.3, `docs/FinalTestReport.md`) |
| 1.0 | 2026-12-25 | M. Kağan Temur | All | Updated | Moved to the course template; added equivalence classes, black-box cases, unit test inventory and mocks; re-ran every suite on build `59f1416` |
| 1.1 | 2026-12-26 | Şevval Tüfekçi | All | Updated | Aligned with Requirements Specification v4.1: IDs renumbered, deviations listed (2.2.1), cases BB-53–BB-86 and IT-10 added, CI scope corrected, race tests run on PostgreSQL (RUN-11), totals updated; shortened to the 7,500-word limit |
| 1.2 | 2026-12-26 | Ahmet Taha Angın | Mobile parts of 2.2–2.4, 3.4, 4 | Updated | Mobile requirements, BB-51, BB-52, BB-78 and DEV-10 corrected; BB-87, BB-88 and RUN-13 added; mobile coverage re-measured over all source files |

---

## 1. Introduction

This document specifies how Interlude was tested and reports the results for release v1.0. Interlude is a music streaming platform with a React web client, a React Native (Expo) mobile client, a Django backend, a Go WebRTC media server for synchronized room audio, PostgreSQL, Redis and Azure Blob Storage, deployed on Azure Container Apps.

Requirement and use case IDs (`FR-##`, `NFR-##`, `UC-##`) come from the **Requirements Specification v4.1** (`docs/RequirementsAnalysis.md`); FR-65 comes from Project Plan v4.0, because v4.1 does not define it. Component IDs (`CMP-##`) come from the Design Specification (Section 2.2 there). Other IDs:

| Prefix | Meaning | Defined in |
|---|---|---|
| `UNIT-##` | A group of unit tests for one source artifact (a module, hook, service or component) | 2.4.2 |
| `IT-##` | An integration test group (API with database, WebSocket consumer with channel layer, page with router and mocked network, Django with the media server, Go with real WebRTC peers) | 2.4.2 |
| `BB-##` | A black-box test case derived from an equivalence class | 2.3.2 |
| `ST-##` | A manual system scenario on Azure staging | 2.1, 3.4 |
| `SEC-##`, `PERF-##`, `LOAD-##`, `UAT-##` | Additional tests | 3 |
| `DEV-##` | A difference between Requirements v4.1 and the build (not a test) | 2.2.1 |

The backend, web and mobile tests run in CI on each pull request (`backend-ci.yml`, `ci.yml`, `mobile-ci.yml`); the Go media server tests run locally and before release.

---

## 2. Test Plan

### 2.1 Testing Strategy

**Selected strategy:** Test-first, bottom-up incremental testing. Each feature's unit and integration tests were written before its code and reviewed in the same pull request. Integration grows from models and services to API endpoints and WebSocket consumers, then client pages, and finally the deployed system. The full automated suite is the regression suite.

**Rationale:** Six people built ten components in parallel. Writing tests first fixed each component's contract (request, response, error codes, socket messages), so the clients could be developed against mocked responses that match the backend's tests. Bottom-up order follows the design dependencies: everything uses CMP-03 Accounts and CMP-05 Catalogue, and CMP-07 Rooms and CMP-10 Media server need both. Running tests on every pull request kept `main` deployable (NFR-13, Requirements Specification Appendix A).

| Stage | Components or behaviors under test | Environment and test data | Entry condition | Completion criterion |
|---|---|---|---|---|
| Unit | Models, serializers, validators, services and permissions (CMP-03–CMP-09); web hooks, reducers and components (CMP-01); mobile hooks, services and stores (CMP-02); Go room, player, ICE and auth logic (CMP-10) | pytest with a fresh database and in-memory files; Vitest + jsdom with mocked `fetch` and WebSocket; Jest with mocked native modules; `go test` | Acceptance criteria agreed in the issue | All unit tests of the module pass |
| Integration | REST endpoints with the database and permissions; Channels consumers; web pages with the real router, session and player; Django ↔ media server control calls; Go server with real WebRTC peers | pytest + DRF `APIClient` + `WebsocketCommunicator`; Vitest with queued responses and a fake socket; Go `httptest` servers and local peers | Unit tests of both sides pass | CI and local Go suite green; backend coverage ≥ 70%; review approved |
| System | Web, mobile, backend, media server, TURN, PostgreSQL, Redis and Blob Storage together | Azure staging; two to three test accounts (listener, musician, host); royalty-free or self-produced audio (NFR-16); two devices or browsers, one on eduroam | `development` deployed; migrations applied; media server and TURN reachable; CI green | ST-01–ST-20 pass, or each failure has an issue its owner accepted as not blocking |

**Execution order and data reset.** Unit and integration tests run together and do not depend on order. The backend uses a fresh database per test and in-memory file storage, so no test reaches Azure. Web and mobile tests reset mocks, `localStorage` and the secure store before each test. System scenarios run on staging afterwards, with disposable test accounts. **Regression:** the backend, web and mobile suites rerun on every pull request, and the Go suite before release. A defect fix adds a test that fails without the fix, and the affected ST scenario is repeated on staging.

### 2.2 Test Subjects

The ten design components and their requirements; counts are for the release build.

| Component | Requirements | Test location | Automated tests |
|---|---|---|---:|
| CMP-01 Web client | FR-01, FR-20–FR-25, FR-29–FR-34 (UI), FR-37, FR-47, FR-53–FR-60 (UI) | `src/frontend/tests/` (68 files) | 811 |
| CMP-02 Mobile client | FR-40–FR-42, FR-64 (optional), NFR-17; also on the phone: FR-03, FR-05–FR-07, FR-12, FR-13, FR-15, FR-17, FR-18, FR-20, FR-22, FR-25–FR-35, FR-37, FR-38, FR-45–FR-47, FR-53–FR-63, FR-65 | `src/mobile/__tests__/` (78 files) | 1,029 |
| CMP-03 Accounts | FR-03–FR-10, FR-63, NFR-01, NFR-02 | `tests/backend/accounts/` | IT-01, UNIT-21 |
| CMP-04 Profiles and social | FR-12, FR-13, FR-45, FR-46, FR-59 | `tests/backend/profiles/` | IT-02 |
| CMP-05 Catalogue and media | FR-14–FR-23, FR-54, NFR-04, NFR-05 | `src/backend/apps/catalogue/tests/` | IT-03, UNIT-21 |
| CMP-06 Playlists and library | FR-47, FR-48 | `tests/backend/playlists/`, `apps/library/tests/` | IT-04 |
| CMP-07 Rooms and real time | FR-08, FR-26–FR-34, FR-49–FR-51, FR-57, FR-58, FR-60–FR-62, FR-65, NFR-11 | `tests/backend/rooms/`, `apps/rooms/tests/` | IT-05, IT-06, UNIT-21 |
| CMP-08 Analytics and discovery | FR-22, FR-35–FR-39, FR-53, FR-55, FR-56, NFR-14 | `tests/backend/analytics/` | IT-07, UNIT-21 |
| CMP-09 Moderation | FR-11, FR-52 | `tests/backend/moderation/` | IT-08 |
| CMP-10 Media server | FR-32–FR-34, NFR-08 | `src/server/*_test.go` | 49 |

**Out of scope.** FR-44 with UC-19 and NFR-15 (music-discovery assistant) was optional and not approved, so it has no tests. FR-02 and FR-43 are retired from the product requirements in v4.1; CI and the release itself verify them. NFR-12 is covered by the error cases BB-13–BB-16 and BB-23. NFR-16 is a review of the demo data, not a test. Native iOS builds were not tested: the mobile owner tested the final-build Android APK by hand on 2026-12-20 (RUN-13); the mobile web application was checked on staging.

#### 2.2.1 Differences between Requirements v4.1 and the Build

Requirements v4.1 still describes some behaviour that Project Plan v4.0 changed, and the build differs in a few more places. The tests check the build, so a passing test does not prove the original wording. "Not recorded" means no decision was found: the team must update the requirement or change the build.

| ID | Requirement in v4.1 | Behaviour built and tested | Basis | Tests |
|---|---|---|---|---|
| DEV-01 | FR-50, FR-51: private rooms need a password | No password; an invite link is the only way in | Plan v4.0 | BB-28; `test_no_password_field` |
| DEV-02 | FR-57: the invite link admits eligible users | The host may also require approval (FR-65) | Plan v4.0 | BB-28, ST-08 |
| DEV-03 | FR-58: votes order the request queue | The host or a co-host approves or rejects; no voting | Plan v4.0 | BB-68, BB-69, ST-13 |
| DEV-04 | FR-59, NFR-14: followers see listening status | Only friends (mutual follows) see it | Plan v4.0 | BB-72 |
| DEV-05 | FR-31: joiners see the last hour of chat | Last 50 messages, older ones by page; no time limit | Not recorded | BB-65 |
| DEV-06 | FR-34: only the host controls playback | Co-hosts named by the host control it too | Not recorded | BB-79; `test_cohosts.py` |
| DEV-07 | FR-36: a play counts only after 30 s | A completed track shorter than 30 s also counts | Analytics code cites the plan | BB-42 |
| DEV-08 | FR-63, UC-29: any user can delete their account | Admins cannot delete their own | Backend README | BB-71 |
| DEV-09 | FR-18: rights confirmed before audio is accepted | Drafts upload without it; publishing is refused | Not recorded | BB-17 |
| DEV-10 | FR-64 (optional): preload the first 10 seconds of the next songs | Mobile only: stream URLs for the next five songs, audio of the next two preloaded (the whole file on Android), also on mobile data | Optional; Plan v4.0 (WBS-14.5) asks for 10 s of five songs, off on mobile data | BB-78 |
| DEV-11 | FR-16: only the owner edits a song or album | An admin can also edit any song | Not recorded | BB-21 |
| DEV-12 | FR-15: musician gives genre and duration | Genre is optional; duration is read from the file | Not recorded | BB-12, BB-73 |

Feature numbers follow v4.1, not the plan: FR-61 whispers, FR-62 kick and ban, FR-63 account deletion.

### 2.3 Black Box Testing

#### 2.3.1 Equivalence Partitioning

The classes come from the Requirements Specification and the limits fixed in the Design Specification. For each input, valid (V) and invalid (I) classes cover every possible value, and separate failure rules (missing, malformed, out of range, not permitted) get separate classes. Numeric limits have boundary values.

| Input (rule) | Valid classes | Invalid classes | Boundary values |
|---|---|---|---|
| Registration username (FR-03, FR-04) | V1 unused username | I1 already used; I2 empty | — |
| Registration e-mail (FR-04) | V2 unused, well-formed | I3 already used (also in a different letter case); I4 malformed (no `@`/domain) | `ELIF@example.com` vs existing `elif@example.com` → I3 |
| Password (FR-04, Django validators) | V3 ≥ 8 characters, not common, not all digits, not similar to the username | I5 shorter than 8; I6 on the common-password list; I7 digits only; I69 similar to the username | 7 chars (I5) / 8 chars (V3) |
| Account type (FR-03) | V4 `listener`; V5 `musician` | I8 `admin` or any other value | — |
| Login credentials (FR-05, FR-06) | V6 username + correct password; V7 e-mail + correct password | I9 wrong password; I10 unknown user; I11 deactivated account | — |
| Audio file type (FR-17, NFR-05) | V8 `mp3`, `wav`, `ogg`, `flac`, `m4a` whose content is real audio | I12 other extension; I13 allowed extension but the content is not audio | — |
| Audio file size (FR-17) | V9 ≤ `MAX_AUDIO_UPLOAD_MB` (50 MB) | I14 > 50 MB | 50 MB (V9) / 50 MB + 1 byte (I14) |
| Cover image (FR-14, FR-17) | V10 `jpg`, `jpeg`, `png`, `webp` ≤ 5 MB, real image | I15 other type; I16 fake image; I17 > 5 MB | 5 MB / 5 MB + 1 byte |
| Rights confirmation (FR-18) | V11 confirmed | I18 not confirmed while publishing | — |
| Song fields (FR-15) | V12 title and audio file present; album omitted or own album | I19 audio file missing; I20 another musician's album; I21 track number already used on the album | — |
| Who edits a song/album (FR-16) | V13 the owner; V14 an admin | I22 another musician; I23 a listener; I24 anonymous | — |
| Stream request (FR-23, NFR-04) | V15 logged in, song published (or own draft) | I25 not logged in; I26 another musician's draft; I27 song has no audio file | — |
| Batch stream ids (WBS-8.1) | V16 1–50 ids | I28 > 50 ids; I29 non-integer or empty list | 50 (V16) / 51 (I28) |
| Room name (FR-26) | V17 1–100 characters | I30 blank; I31 > 100 characters | 100 / 101 |
| Room participants at join (FR-49) | V18 0–9 already inside | I32 10 already inside | 9 → join allowed; 10 → refused |
| Private room access (FR-50, FR-51, FR-57, FR-65; DEV-01, DEV-02) | V19 public room; V20 private room with the current invite token (auto-approve or host approves) | I33 private room without or with a wrong/rotated invite token | — |
| Chat message (FR-30) | V21 1–500 characters of text | I34 empty; I35 > 500 characters; I36 non-text payload | 500 (V21) / 501 (I35) |
| Chat rate (FR-30) | V22 ≤ 5 messages per 5 s per person | I37 a 6th message within 5 s | 5th (sent) / 6th (slowed down) |
| Playback command sender (FR-34) | V23 room host; V42 co-host (DEV-06) | I38 any other participant; I39 non-participant | — |
| Seek position (FR-32) | V24 0 ≤ position ≤ track length | I40 negative or beyond the end | 0 / length / length + 1 s |
| Listening event (FR-35, FR-36) | V25 valid song, logged in, position within the track | I41 unauthenticated; I42 unknown or another musician's unpublished song; I43 position beyond the track end | Play of 29 s (not counted) / 30 s (counted) |
| Dashboard request (FR-37–FR-39) | V26 musician, own data, valid range | I44 listener or anonymous; I45 another musician's track; I46 invalid range parameter | — |
| Playlist name (FR-47) | V27 1–100 characters | I47 blank; I70 > 100 characters | 100 / 101 |
| Playlist visibility (FR-48) | V28 owner reads any own playlist; V29 others read a displayed (public) one | I48 others read a hidden one | — |
| Copyright report (FR-52) | V30 song chosen and description 1–1000 characters | I49 song missing; I50 description empty; I71 description > 1000 characters | 1000 / 1001 |
| Account administration (FR-09, FR-10) | V31 admin changes another account's role or status to a valid value | I51 unknown role; I52 caller is not an admin; I53 admin changes their own role or status | — |
| Profile fields (FR-12) | V32 display name 2–40 characters, bio ≤ 160, real image | I54 name or bio outside the limits; I55 picture that is fake or too large | Name 1 / 41 (I54); bio 161 (I54) |
| Search query (FR-20, FR-21) | V33 1–100 characters with matches; V34 no match; V35 blank (empty result) | I56 > 100 characters | 101 (I56) |
| Song to like (FR-54) | V36 published song, logged in | I57 unpublished song; I58 not logged in | — |
| Whisper recipient (FR-61) | V37 another participant | I59 the sender, or someone not in the room | — |
| Song request (FR-58, DEV-03) | V38 published song asked by a participant, decided by the host | I60 same song still pending from the same person; I61 unpublished or unknown song; I62 decided by someone other than the host or a co-host | — |
| Kick / ban target (FR-62) | V39 host targets another participant | I63 sender is not the host; I64 the host themselves, or someone not in the room | — |
| Account deletion (FR-63) | V40 own account, correct password | I65 wrong or missing password; I66 admin account (DEV-08) | — |
| Viewer of a listening status (FR-59, DEV-04) | V41 friend (mutual follow), status on | I67 not a mutual follow; I68 status hidden | — |

#### 2.3.2 Black Box Test Cases

Each case tests a class with a representative value while keeping the other inputs valid. Flows refer to Requirements Specification v4.1, Section 3.4 (main flow M, alternative A#, exception E#). Several outcomes are listed in the order of the inputs. BB-80–BB-86 cover classes with no automated test yet: planned, not run. BB-05 uses `123`, which is also digits only, so it does not isolate the length rule.

| Test ID | UC / flow | Class(es) | Input (other inputs valid) | Expected result | Automated in |
|---|---|---|---|---|---|
| BB-01 | UC-02 M | V1, V2, V3, V4/V5 | New username, e-mail, `pw-123456!`, role `musician` | 201; chosen role; password stored as Argon2 hash | `test_auth_api.py::test_register_creates_user_with_chosen_role`; `test_models.py` (hash) |
| BB-02 | UC-02 A1 | I1 | Username `elif` (taken) | 400 `validation_error`, field `username`; no account created | `test_register_rejects_invalid_input` (username taken) |
| BB-03 | UC-02 A1 | I3 | E-mail `ELIF@example.com` (taken, other case) | 400, field `email` | `test_register_rejects_invalid_input` (e-mail taken) |
| BB-04 | UC-02 A1 | I4 | E-mail `not-an-email` | 400, field `email` | `test_register_rejects_invalid_input` (malformed e-mail) |
| BB-05 | UC-02 A1 | I5 | Password `123` | 400, field `password` | `test_register_rejects_invalid_input` (too short) |
| BB-06 | UC-02 A1 | I6 | Password `password123` | 400, field `password` | `test_register_rejects_invalid_input` (too common) |
| BB-07 | UC-02 A1 | I8 | Role `admin` | 400, field `role`; no account | `test_register_cannot_choose_admin_role` |
| BB-08 | UC-03 M | V6, V7 | Correct password with username, then with e-mail | Session (web) or JWT pair (mobile); `/api/auth/me/` answers 200 | `test_session_login_then_me`, `test_session_login_with_email`, `test_token_login_and_bearer_access` |
| BB-09 | UC-03 A1 | I9, I10 | Wrong password; unknown user | Same generic error for both; no session or token | `test_login_error_is_generic`, `test_token_login_error_is_generic` |
| BB-10 | UC-03 A2 | I11 | Deactivated account, correct password | Login refused | `test_deactivated_user_cannot_log_in` |
| BB-11 | UC-27 M | — | Log out, reuse old refresh token | Old token rejected (blacklisted) | `test_token_logout_blacklists_refresh_token`, `test_session_logout` |
| BB-12 | UC-08 M | V8, V9, V10, V11 | Real `mp3` + `png` cover, rights confirmed | 201; files stored; duration and MIME read from the file | `test_media_upload.py::test_musician_uploads_audio_and_cover`, `test_client_cannot_set_duration_or_mime` |
| BB-13 | UC-08 A1 | I12 | `song.txt` | 400 on `audio_file`; no song | `test_rejects_wrong_extension`, `test_api.py::test_rejects_wrong_file_type` |
| BB-14 | UC-08 A1 | I13 | Text bytes named `fake.mp3` | 400; no song | `test_rejects_fake_audio_with_valid_extension` |
| BB-15 | UC-08 A1 | I14 | Audio of 50 MB + 1 byte (limit lowered in the test) | 400 "too large" | `test_rejects_too_large_audio`, `test_rejects_oversized_file` |
| BB-16 | UC-08 A1 | I15, I16 | Cover `gif`; text named `cover.png` | 400 on `cover` | `test_rejects_wrong_cover_type`, `test_rejects_fake_image` |
| BB-17 | UC-08 A1 | I18 | `is_published=true`, `rights_confirmed=false` | 400; song stays unpublished | `test_cannot_publish_without_rights`, `test_unconfirming_rights_on_published_song_rejected` |
| BB-18 | UC-07 E1 | I19 | Song without `audio_file` | 400 on `audio_file` | `test_audio_file_is_required` |
| BB-19 | UC-07 E1 | I20, I21 | Another musician's album; duplicate track number | 400 with the field named | `test_cannot_add_song_to_another_artists_album`, `test_duplicate_track_number_rejected` |
| BB-20 | UC-07 E1 | I22, I23 | PATCH/DELETE by another musician; by a listener | 403; nothing changes | `test_other_musician_cannot_edit_or_delete`, `test_listener_cannot_edit` |
| BB-21 | UC-26 M (admin removal) | V14 | Admin edits and deletes any song | 200/204; original artist kept | `test_admin_can_edit_and_delete_any_song`, `test_admin_edit_keeps_original_artist` |
| BB-22 | UC-10 M | V15 | Listener asks for a published song's stream | 200 with a read-only, expiring URL; never cached | `test_streaming.py::test_returns_a_url_and_when_it_expires`, `test_is_never_cached`, `test_returns_a_read_only_sas_url_that_expires_with_expires_at` |
| BB-23 | UC-10 E1 | I25, I26, I27 | Anonymous; another musician's draft; song without audio | 401; 404; 404 `audio_unavailable` | `test_login_is_required`, `test_someone_elses_draft_is_not_found`, `test_song_without_audio_is_a_clear_404` |
| BB-24 | UC-10 A1 | V16, I28 | 50 ids; 51 ids | 200 in queue order; 400 | `test_accepts_up_to_50_songs`, `test_rejects_more_than_50` |
| BB-25 | UC-11 A3 | I30, I31 | Room name `""`; 101 characters | 400 on `name` | `test_room_api.py::test_blank_name_is_rejected`, `test_too_long_name_is_rejected` |
| BB-26 | UC-12 M | V18, V19 | Second user joins a public room with 1 person | 200; both listed; no password asked | `test_second_user_joins_without_password` |
| BB-27 | UC-12 E1 | I32 | 11th user joins a room of 10 | 409 `room_full` | `test_access.py::test_the_limit_is_ten`, `test_eleventh_person_is_turned_away` |
| BB-28 | UC-12 A2 / E1 | V20, I33 | Private room with the invite token; without it; with a rotated token | Admitted or waiting; 404; 404 | `test_with_the_invite_and_auto_approve_you_are_in`, `test_without_the_right_invite_looks_like_no_room`, `test_host_can_rotate_invite_and_old_link_stops_working` |
| BB-29 | UC-12 E1 | — | Join a closed room | "no longer available" | `test_join_closed_room_says_no_longer_available` |
| BB-30 | UC-28 A1 / A2 | — | Host leaves; last person leaves | Earliest joiner becomes host; room leaves the list | `test_host_leaving_makes_earliest_joiner_host`, `test_last_one_out_removes_room_from_list` |
| BB-31 | UC-13 M | V21 | 500-character message | Delivered to that room only | `test_chat.py::test_500_characters_is_fine`, `test_everyone_gets_the_message_including_the_sender`, `test_rooms_have_separate_chats` |
| BB-32 | UC-13 A2 | I34, I35, I36 | `""`; 501 characters; a number | Refused with an error to the sender only | `test_empty_too_long_or_non_text_is_refused` |
| BB-33 | UC-13 (step 2) | V22, I37 | 6 messages within 5 s | 6th slowed down; limit is per person | `test_flooding_is_slowed_down`, `test_the_limit_is_per_person` |
| BB-34 | UC-13 (step 2) | — | Waiting joiner (not yet approved) posts | Refused; sees no chat | `test_waiting_joiners_cannot_post`, `test_waiting_joiners_see_no_chat` |
| BB-35 | UC-14 M | V23, V24 | Host loads, plays, pauses, seeks | Everyone gets the new state | `test_playback.py::test_host_loads_a_song_and_everyone_hears_about_it`, `test_pause_and_play`, `test_play_and_seek_send_a_fresh_stream_url` |
| BB-36 | UC-14 E1 | I38 | Non-host sends play/pause/skip | Refused `not_host`; nothing changes | `test_only_the_host_controls_playback`; Go `control_test.go` |
| BB-37 | UC-14 (step 4) | I40 | Seek to −1 s and past the end | Refused | `test_bad_seek_positions_are_refused` |
| BB-38 | UC-14 A1 | — | Listener joins mid-track | Starts at the room's current position | Go `stream_test.go`, `room_test.go`; system ST-14 |
| BB-39 | UC-10 M, UC-14 M (events) | V25 | Play start, skip, complete | One event each, with track, user, time, context | `test_events.py::test_each_playback_action_creates_one_event`, `test_room_event_stores_room_context` |
| BB-40 | UC-10 (events, FR-35) | I41, I42, I43 | Anonymous; another's draft; position past the end | Rejected, not counted | `test_unauthenticated_client_is_rejected`, `test_someone_elses_unpublished_song_is_rejected`, `test_position_beyond_track_end_is_rejected` |
| BB-41 | UC-10 A2 | — | Same event retried after going offline | Stored once | `test_retried_event_is_stored_once`; web `eventQueue`; mobile `listeningOutbox` |
| BB-42 | UC-16 M | V26 | Musician with a known event set; play of 29 s and 30 s | Counts match; only the 30 s play counts | `test_stats.py::test_dashboard_counts_and_ranking_match_known_dataset`, `test_a_play_counts_only_after_30_seconds_or_completion` |
| BB-43 | UC-16 E1 | I44, I45, I46 | Listener; another musician's track; `range=abc` | 403; 403; 400 | `test_listener_cannot_open_dashboard`, `test_musician_cannot_read_another_musicians_track`, `test_invalid_query_is_rejected` |
| BB-44 | UC-16 (step 2) | — | Any dashboard response | Contains no listener identifiers (NFR-14) | `test_responses_contain_no_listener_identifiers` |
| BB-45 | UC-21 M / E1 | V27, I47 | Create `Road trip`; create `""` | 201 hidden by default; 400 | `test_playlist_api.py::test_create_playlist_is_owned_and_hidden_by_default`, `test_blank_name_is_rejected` |
| BB-46 | UC-21 A1 | V29, I48 | Other user opens a displayed and a hidden playlist | 200; 404 | `test_displayed_playlist_can_be_opened_by_others`, `test_hidden_playlist_is_not_found_for_others` |
| BB-47 | UC-21 E1 | — | Song in a playlist is unpublished | Kept but marked not playable | `test_unpublished_song_is_kept_but_not_playable` |
| BB-48 | UC-20 M / A1 | — | Follow, then unfollow | Lists update on both sides without approval | `tests/backend/profiles/test_follow_api.py`; web `FollowIntegration` |
| BB-49 | UC-22 M / A1 | V30, I49, I50 | Report with song + text; without song; without text | 201 and listed for admins; 400; 400 | `tests/backend/moderation/test_reports.py`, `test_admin_reports.py` |
| BB-50 | UC-26 M, UC-03 A2 | — | Admin upholds a report | Song gone everywhere; uploader can't log in | `tests/backend/moderation/test_takedown.py` |
| BB-51 | UC-03 M / A1 (mobile) | V7, I9 | Mobile login with the e-mail of a web account (the app accepts e-mail only); wrong password | Signed in; error shown | mobile `screens/login`, `providers/AuthProvider`, `services/api/authApi` |
| BB-52 | UC-03 E1 / UC-10 E1 (mobile) | — | No network | Network error reported; playback pauses and can be started again | mobile `services/api/authApi`, `services/connectivityService`, `providers/player-recovery` |
| BB-53 | UC-04 M | V31 | Listener promoted to musician | 200; permissions apply on the next request | `test_user_admin_api.py::test_new_role_applies_on_next_request` |
| BB-54 | UC-04 E1 | I51, I52, I53 | Role `superstar`; list opened by a non-admin; admin demotes themselves | Refused; nothing changes | `test_unknown_role_is_rejected`, `test_only_admins_can_list_users`, `test_admin_cannot_demote_or_deactivate_themselves` |
| BB-55 | UC-04 A1 | V31 | Account deactivated, then reactivated | Session and token stop working; login works again | `test_deactivated_user_loses_session_access`, `test_deactivated_user_loses_token_access`, `test_reactivated_user_can_log_in_again` |
| BB-56 | UC-05 M / A2 | V32, I54, I55 | New name and bio; 41-character name; fake or oversized picture | Saved; 400 with field; 400 | `test_edit_display_name_and_bio_returns_user`, `test_edit_rejects_invalid_text`, `test_avatar_must_really_be_an_image`, `test_avatar_too_large` |
| BB-57 | UC-05 A1, UC-20 A2 | I68 | Listening status turned off | Friends no longer see it | `test_live_status.py::test_hidden_by_the_friend` |
| BB-58 | UC-06 M / A2 / E1 | — | Musician with releases; without; deactivated or unknown | Songs and albums; "no releases yet"; not found | `test_musician_profile_shows_popular_songs_and_albums`, `test_deactivated_or_unknown_user_is_not_found`; web `ProfilePage` |
| BB-59 | UC-09 M | V33 | Known title, album and artist name | Matches grouped by type, best first | `test_returns_all_three_sections`, `test_finds_artists_by_name`, `test_exact_match_comes_first` |
| BB-60 | UC-09 A1 / A2 / A3 | V34, V35 | Genre and page; no match; blank; no history | Only that genre; empty results; empty lists | `test_filter_by_genre_ignores_case`, `test_no_match`, `test_blank_query_returns_empty_sections`, `test_new_user_gets_empty_lists` |
| BB-61 | UC-09 E1 | I56 | 101-character query; server failure | 400; error with retry | `test_too_long_query_is_rejected`; web `SearchPage` |
| BB-62 | UC-09 M (step 2) | — | Known listening data (FR-55, FR-56) | Distinct songs, last played first; trending matches the data | `test_recently_played_lists_distinct_songs_last_played_first`, `test_trending_matches_known_dataset`, `test_trending_excludes_unpublished_songs` |
| BB-63 | UC-23 M / A1 / E1 | V36 | Like, like again, unlike | One like kept; then removed | `test_listener_can_like_a_published_song`, `test_liking_twice_keeps_one_like`, `test_unlike_removes_the_like` |
| BB-64 | UC-23 E1 | I57, I58 | Like a draft; like without login | Refused; no like stored | `test_own_draft_cannot_be_liked`, `test_anonymous_cannot_like` |
| BB-65 | UC-12 M (step 5) | — | Join a room with messages (FR-31, DEV-05) | Last 50 messages, older ones by page | `test_snapshot_has_the_last_50_messages_oldest_first`, `test_older_messages_page_by_page` |
| BB-66 | UC-12 M (step 2) | — | Open the live room list (FR-60) | Name, host, count and song; no private rooms | `test_list_shows_name_host_count_and_track`, `test_private_rooms_never_appear_in_the_list` |
| BB-67 | UC-13 A1 | V37, I59 | Whisper to a participant; to yourself; to an outsider | Only the two parties see it, also in history; refused; refused | `test_only_the_two_parties_get_it`, `test_the_history_endpoint_shows_it_only_to_the_two`, `test_to_yourself`, `test_to_someone_not_in_the_room` |
| BB-68 | UC-24 M | V38 | Host approves one request, rejects another (DEV-03) | Only the approved song is queued; everyone sees the status | `test_host_approves_and_the_song_joins_the_queue`, `test_host_rejects_and_nothing_is_queued` |
| BB-69 | UC-24 E1 | I60, I61, I62 | Repeat while pending; unpublished song; decision by a listener | Refused; queue unchanged | `test_the_same_song_cannot_be_requested_twice_while_pending`, `test_unpublished_songs_cannot_be_requested`, `test_only_the_host_decides` |
| BB-70 | UC-25 M / A1 / E1 | V39, I63, I64 | Host kicks, then bans; a listener tries; host targets themselves | Kicked may rejoin, banned may not; refused; refused | `test_a_kicked_user_may_join_again`, `test_a_banned_user_cannot_join_again`, `test_only_the_host_can`, `test_not_yourself` |
| BB-71 | UC-29 M / E1 | V40, I65, I66 | Right password; wrong or missing; admin account | Account and data gone; 400; 403 (DEV-08) | `test_user_deletes_their_account`, `test_personal_data_is_deleted_and_other_peoples_data_stays`, `test_wrong_or_missing_password_deletes_nothing`, `test_admins_cannot_delete_their_own_account` |
| BB-72 | UC-20 M (step 3) | V41, I67 | Friend, one-way follower and stranger look (FR-59, DEV-04) | Only the friend sees the status | `test_on_a_friends_profile`, `test_not_shown_to_someone_they_do_not_follow_back`, `test_not_shown_to_strangers` |
| BB-73 | UC-07 M / A2 | V12, V13 | Create a song; owner edits its title | 201; 200, audio kept | `test_musician_creates_song`, `test_owner_edits_metadata_without_reuploading` |
| BB-74 | UC-10 A1 | I29 | Empty list, `"abc"`, `0`, no list | 400 `validation_error` | `test_rejects_bad_input` |
| BB-75 | UC-11 M | V17 | Valid room name | Creator is host and only participant | `test_creator_is_host_and_only_participant` |
| BB-76 | UC-14 E1 | I39 | Non-participant opens the room socket | Refused with 4403 | `test_non_participant_is_refused_with_4403` |
| BB-77 | UC-21 M | V28 | Owner lists playlists | Own playlists only | `test_list_shows_only_own_playlists` |
| BB-78 | UC-10 A1 | — | Songs queued on mobile (FR-64, DEV-10) | Stream URLs fetched for five songs; audio of the next two preloaded | mobile `services/expoPlayerService`, `providers/player-recovery` |
| BB-79 | UC-14 M | V42 | Co-host starts the next song (DEV-06) | Accepted; listeners still refused | `test_a_cohost_can_move_on_and_the_host_is_then_ignored`, `test_listeners_still_cannot` |
| BB-80 | UC-02 A1 | I2 | Username empty and no display name | 400; no account | None yet |
| BB-81 | UC-02 A1 | I7 | Digits-only password of 8+ characters that is not on the common list | 400, field `password` | None yet |
| BB-82 | UC-02 A1 | I69 | Password nearly equal to the username | 400, field `password` | None yet |
| BB-83 | UC-08 A1 | I17 | Song cover over 5 MB | 400 on `cover` | None yet |
| BB-84 | UC-07 E1 | I24 | PATCH/DELETE of a song without login | 401; nothing changes | None yet |
| BB-85 | UC-21 E1 | I70 | 101-character playlist name | 400 on `name` | None yet |
| BB-86 | UC-22 A1 | I71 | 1,001-character report description | 400 on `description` | None yet |
| BB-87 | UC-09 M (mobile) | V33, V34 | Type a known title; type a text with no match (FR-41) | Results replace the feed; empty state | mobile `screens/browse` |
| BB-88 | UC-10 M (mobile) | V24 | Play, pause and seek a track (FR-42) | State and position follow; seek stops at start and end | mobile `components/player`, `screens/player` |

### 2.4 White Box Testing

#### 2.4.1 Source Code Structure

| Component | Package / module | Main units (classes, functions) | Logic that needs verification |
|---|---|---|---|
| CMP-03 | `src/backend/apps/accounts` | `models.User`, `backends.EmailOrUsernameBackend`, `permissions` (`IsMusician`, `IsPlatformAdmin`), `serializers` (register, login, password/e-mail change), `tokens`, `deletion.delete_account`, `views` | Role checks, generic errors, token rotation, deletion cascade |
| CMP-04 | `apps/profiles` | `services` (follow, friends), `live_status`, `serializers`, `views` | Follow idempotency, mutual follows, hidden live status |
| CMP-05 | `apps/catalogue` | `models.Song/Album/Genre` + `visible_to`, `validators`, `storage`, `streaming.stream_url`, `search`, `filters`, `permissions` | Visibility rules, file validation, URL expiry, search ranking |
| CMP-06 | `apps/playlists`, `apps/library` | `services.append_song/append_new_songs`, `PlaylistViewSet.get_queryset`, `library.services` | Ordering under concurrency, duplicates, visibility |
| CMP-07 | `apps/rooms` | `services` (create, join, leave, capacity, host hand-over), `consumers.RoomConsumer`, `realtime`, `playback`, `media` (JWT for the media server), `song_requests`, `auth` (socket auth) | Capacity races, invite tokens, presence grace period, chat limits, host-only control |
| CMP-08 | `apps/analytics` | `services` (event recording, aggregation), `discovery`, `listener_stats`, `recommendations` | 30-second rule, deduplication, time buckets, query counts |
| CMP-09 | `apps/moderation` | `services` (report, uphold, reject), `views` | Takedown unpublishes songs and deactivates the uploader |
| CMP-01 | `src/frontend/src` | `app/AppRoutes`, `auth/SessionContext`, `features/player` (`PlayerProvider`, `queue`, `streaming`, `restoreQueue`), `features/analytics` (`eventQueue`, `playbackRecovery`), `features/rooms` (`useRoomSocket`, `useRoomMedia`, chat, moderation, song requests), other feature pages | Routing per role, queue logic, URL refresh, offline events, reconnection |
| CMP-02 | `src/mobile/src` | `providers` (Auth, Player, Library), `services` (auth, rooms, `listeningOutbox`, connectivity, `expoPlayerService`, `api/*`), `hooks` (`use-room`, `use-listening-sync`), `stores`, `utils` | Token refresh, offline outbox, player recovery, socket protocol |
| CMP-10 | `src/server` (Go) | `auth.go` (JWT check), `room.go`/`rooms.go` (per-room state), `player.go` (Opus encoding and pacing), `ice.go`/`ice_handler.go`/`turn.go` (ICE and TURN credentials), `network.go`, `cors.go`, `revocations.go` (kick/ban) | Token validation, late-join position, room isolation, peer removal |

#### 2.4.2 Unit Tests and Required Mocks

The tables list every test file by the source artifact it exercises; the number in brackets is its test cases on build `59f1416`. Files that call endpoints, use a socket communicator or render whole pages are integration tests, listed under `IT-`.

**Web client (CMP-01), Vitest — 68 files, 811 tests (64 files with 692 tests below, 4 page integration files with 119 tests in IT-10)**

| Test ID | Source artifact | Test files [cases] |
|---|---|---|
| UNIT-01 | `app/AppRoutes`, `lib/client`, `lib/apiErrors` | AppRoutes [23], client [4], apiErrors [7] |
| UNIT-02 | `features/auth`, `auth/SessionContext` | LoginPage [7], RegisterPage [6], SessionContext [6], SignOut [5], auth api [8] |
| UNIT-03 | `features/analytics` | DashboardPage [10], ListenerStatsPage [10], eventQueue [13], format [12], playbackRecovery [12] |
| UNIT-04 | `features/player`, `lib/audio` | PlayerProvider [52], PlayerQueue [2], queue [19], restoreQueue [11], streaming [16], tabAudioOutput [6] |
| UNIT-05 | `features/catalogue` | AlbumPage [28], CataloguePage [21], SearchBox [8], SearchPage [14], TrackActionsLayout [1], TrackPage [16] |
| UNIT-06 | `features/discovery`, `features/friends` | HomeDiscovery [20], discovery api [3], carouselScroll [3], FriendsListening [11] |
| UNIT-07 | `features/profiles` | Avatar [3], EditProfilePage [7], FollowButton [8], FollowListPages [17], OnRepeat [2], ProfilePage [15], profiles api [7], followApi [6] |
| UNIT-08 | `features/playlists`, `features/library`, `components` | PlaylistPickerCreation [8], SidebarLibrary [3], SidebarAccount [4], Brand [2] |
| UNIT-09 | `features/moderation`, `features/settings`, `features/studio` | AdminReportsPage [9], ReportPage [9], moderation api [6], SettingsPage [15], settings api [4], Studio [19] |
| UNIT-10 | `features/rooms` | RoomChat [16], RoomChatScroll [10], RoomDescription [6], RoomDialogs [13], RoomHostControls [15], RoomLinks [3], RoomModeration [46], RoomNowPlaying [8], RoomParticipantAvatar [3], RoomPlayerMode [24], RoomSongArtwork [5], RoomTile [3], SongRequestLibrary [3], SongRequestSearch [4], SongRequestsPanel [15], chatText [4], useRoomMedia [16] |

**Mobile client (CMP-02), Jest — 78 files, 1,029 tests**

| Test ID | Source artifact | Test files [cases] |
|---|---|---|
| UNIT-11 | `components` | cards [19], library [2], player [22], ui [16] |
| UNIT-12 | `hooks` | use-browse-feed [4], use-connections [3], use-create-room [13], use-friends [14], use-listening-sync [8], use-pending-invite-redirect [4], use-privacy-settings [10], use-profile [5], use-room [66], use-rooms [8], use-search [5], use-studio-analytics [3], use-user-search [3] |
| UNIT-13 | `providers` | AuthProvider [15], LibraryProvider [11], PlayerProvider [48], player-autoplay-preference [10], player-recovery [36] |
| UNIT-14 | `app` screens | browse [12], connections [5], create-room [16], edit-profile [22], friends [9], library [11], login [11], player [9], playlist [3], profile-view [23], room [64], room-links [26], room-moderation [18], rooms [10], settings [10], studio [7], upload-song [4], user-search [5] |
| UNIT-15 | `services` | authService [9], connectivityService [8], expoPlayerService [25], imagePickerService [5], libraryService [4], listeningOutbox [19], listeningService [3], musicService [9], playerService [8], recommendationService [5], roomConnection [35], roomService [37], secureTokenStore [8], storageService [1], studioService [5], userService [22] |
| UNIT-16 | `services/api` | accessToken [3], adapters [5], artistNames [6], authApi [22], catalogAdapters [7], httpClient [25], libraryApi [10], listeningApi [13], musicApi [6], recommendationApi [2], roomApi [14], roomAudioClient [5], roomSocket [27], streamUrls [6], studioApi [5], userApi [7] |
| UNIT-17 | `stores`, `utils` | active-room [2], pending-invite [4], format [3], invite-link [19], native-intent [4], profile-validation [41] |

137 of the mobile tests in UNIT-15 exercise mock service implementations that the app replaces with the `services/api` versions (`authService` 9, `roomService` 37, `roomConnection` 35, `userService` 22, `musicService` 9, `playerService` 8, `recommendationService` 5, `studioService` 5, `libraryService` 4, `listeningService` 3). The mobile client has no integration test group.

**Media server (CMP-10), `go test` — 12 files, 49 tests**

| Test ID | Source artifact | Test files [tests] |
|---|---|---|
| UNIT-18 | `auth.go`, `cors.go`, `network.go` | auth_test [3], cors_test [2], network_test [2] |
| UNIT-19 | `ice.go`, `ice_handler.go`, `turn.go` | ice_test [4], ice_handler_test [4], turn_test [2] |
| UNIT-20 | `player.go`, `room.go`, `rooms.go`, `revocations.go` | player_test [3], room_test [5], rooms_test [2], control_test [11], remove_test [9], stream_test [2] |

**Backend (CMP-03–CMP-09), pytest — 63 files, 1,181 tests (54 unit below, 1,127 integration in IT-01–IT-09)**

| Test ID | Source artifact | Test files [cases] |
|---|---|---|
| UNIT-21 | `accounts.models`, `catalogue.models`, `catalogue.storage`, `init_storage` command, `rooms.services`, demo-genre seeding | accounts/test_models [15], catalogue/test_models [10], test_storage [9], test_init_storage [3], rooms/test_services [10], analytics/test_seed_demo_genres [7] |

**Integration tests: backend (API and WebSocket with the database, pytest) and web pages (Vitest)**

| Test ID | Component and units exercised | Test files [cases] |
|---|---|---|
| IT-01 | CMP-03 Accounts: views, serializers, permissions, tokens, deletion | test_auth_api [27], test_account_settings [16], test_account_deletion [10], test_permissions [16], test_user_admin_api [18] |
| IT-02 | CMP-04 Profiles: follow, friends, live status, privacy | test_follow_api [37], test_live_status [28], test_profile_api [26], test_settings [7] |
| IT-03 | CMP-05 Catalogue: CRUD, visibility, uploads, search, likes, streaming | test_api [41], test_combined_search [73], test_search [33], test_genres [18], test_likes [22], test_media_upload [12], test_streaming [32], test_admin [2], test_smoke [2] |
| IT-04 | CMP-06 Playlists and library | test_playlist_api [28], test_visibility [14], test_add_album_and_hearts [9], test_description_and_cover [12], test_song_covers [2], test_error_format [4], test_library_api [75] |
| IT-05 | CMP-07 Rooms: access, presence, chat, whispers, moderation (REST + `RoomConsumer`) | test_access [41], test_chat [35], test_presence [28], test_room_api [22], test_join_requests [17], test_description [11], test_whispers [20], test_moderation [36], test_cohosts [13] |
| IT-06 | CMP-07 ↔ CMP-10: playback control, room queue, song requests, media tokens | test_playback [25], test_playback_next [12], test_playback_resume [13], test_media_control [12], test_media_token [9], test_queue_add [9], test_queue_move [18], test_queue_remove [11], test_song_requests [20], test_song_requests_socket [21] |
| IT-07 | CMP-08 Analytics and discovery | test_events [20], test_stats [29], test_studio [16], test_listener_stats [17], test_discovery [21], test_browse [11], test_up_next [21], test_popular_genres [9], test_error_format [4] |
| IT-08 | CMP-09 Moderation | test_reports [6], test_admin_reports [7], test_takedown [10] |
| IT-09 | Shared API error format (`config.middleware`) | core/test_api_errors [19] |
| IT-10 | CMP-01 Web pages with the real router and session, mocked network and socket | FollowIntegration [12], PlaylistIntegration [52], RoomIntegration [32], SongRequestsIntegration [23] |

**Mocks and isolation.**

| Dependency replaced | Replaced by | Why | Where |
|---|---|---|---|
| Azure Blob Storage | Django `InMemoryStorage` (autouse fixture); a dummy Azure account in the SAS tests | No credentials, network or cost; empty storage for each test | `src/backend/conftest.py`, `tests/backend/rooms/conftest.py`, `test_streaming.py` |
| Redis channel layer | Channels `InMemoryChannelLayer` | Consumer tests run in one process | `config/settings.py`, room consumer tests |
| Go media server (from Django) | A real `HTTPServer` on `127.0.0.1` that records requests and can fail on purpose | Checks the exact control calls and a down or slow server | `test_media_control.py`, `test_playback.py` |
| Backend REST API (from clients) | Mocked `fetch` with queued responses (web); mocked `@/services` in hook and screen tests, a fake `fetch` in `services/api` tests (mobile) | Checks UI behaviour for each response, including errors, without a server | `src/frontend/tests/setup.ts`, mobile test files |
| WebSocket | Fake socket class driven by the test | Tests push server messages and check replies and reconnection | web room tests, mobile `services/api/roomSocket` |
| Native modules (secure store, router, network, image picker and others) | Jest mocks | Native code does not run in Node | `src/mobile/__tests__/setup.ts` |
| Time | Fake timers in Vitest/Jest; lowered limits and set timestamps in pytest | Grace periods, rate limits and expiry are tested without waiting | room, player and token tests |

The Go tests use **no mocks** for WebRTC: they start real local peers, because timing and ICE cannot be faked meaningfully.

#### 2.4.3 Testing Tools

| Part | Tools (version on the release build) | Command (from the folder) |
|---|---|---|
| Backend `src/backend` | Python 3.14.7, Django 5.2.19, pytest 9.2.0, pytest-django, pytest-asyncio, pytest-cov / coverage.py 7.17.3, Channels test communicators, ruff | `pytest` (coverage on `apps`, CI fails under 70%) |
| Web `src/frontend` | Node 26.10, Vitest 5.1.2 with `@vitest/coverage-v8` 5.1.2, Testing Library, jsdom, ESLint, `tsc` | `npm test -- --coverage`, `npm run lint`, `npm run build` |
| Mobile `src/mobile` | Jest 30.5.2 (jest-expo), React Native Testing Library, ESLint, `tsc` (CI runs Node 22) | `npm test -- --ci --runInBand --coverage`, `npm run lint`, `npm run typecheck` |
| Media server `src/server` | Go 1.27.1, `go test`, `-race`, `go vet`, Pion WebRTC | `go test -race -cover ./...`, `go vet ./...` |
| CI | GitHub Actions: `backend-ci.yml`, `ci.yml`, `mobile-ci.yml`; branch protection on `main` | runs on every pull request; does not include the Go server |
| System | Azure staging, Chrome/Safari, Android device, browser developer tools (`chrome://webrtc-internals`), TURN server logs | manual (Section 3.4) |

---

## 3. Additional Tests (Plan)

### 3.1 Security Testing

| Test ID | Case | Tool / setup | Pass criterion |
|---|---|---|---|
| SEC-01 | Every protected endpoint called without login and with the wrong role (NFR-02, FR-09) | pytest permission tests per app (`test_permissions.py`, `*_requires_login`, `test_listener_cannot_*`) | 401 without login, 403/404 for the wrong role, on every endpoint |
| SEC-02 | WebSocket without a valid session/token (FR-08) | Channels communicator | Connection closed |
| SEC-03 | Passwords stored as Argon2 and never returned (NFR-01) | `tests/backend/accounts/test_models.py`, serializer tests | Hash prefix `argon2`; no password field in any response |
| SEC-04 | Stream URLs are read-only, expire, and never expose the storage key (NFR-04) | `test_streaming.py` | SAS permission `r`, expiry = `expires_at`, no account key in the URL |
| SEC-05 | Uploads validated by content on the server (NFR-05) | BB-13–BB-16 | Fake files rejected even with a valid extension |
| SEC-06 | Media server tokens: short-lived, participant-only, signed with a ≥ 32-character secret | `test_media_token.py`, Go `auth_test.go`, `main.go` start-up check | No token for non-participants; bad tokens and short secrets refused |
| SEC-07 | Whispers, private rooms and listener identities stay private (NFR-14) | `test_whispers.py`, `test_access.py`, `test_live_status.py`, BB-44 | No leak in live messages, history or lists |
| SEC-08 | HTTPS only in deployment (NFR-03); secrets only in environment (NFR-05) | Manual on staging; review of `settings.py` and repository | HTTP redirects to HTTPS; secure cookies; no secret in the repository |

### 3.2 Performance Testing

| Test ID | Case | Tool / setup | Pass criterion |
|---|---|---|---|
| PERF-01 | Fixed number of queries for lists, so response time does not grow with data | pytest with Django's `CaptureQueriesContext` (`*_query_count_does_not_grow_*`, `test_uses_a_fixed_number_of_queries`) | Query count independent of row count |
| PERF-02 | Catalogue/search response time < 500 ms (NFR-06) | Browser developer tools on staging, single user; `test_responds_under_500ms_with_demo_sized_data` checks the search endpoint locally | < 500 ms |
| PERF-03 | Chat delivery < 300 ms (NFR-07) | Two browsers on staging, timestamps | < 300 ms |
| PERF-04 | Room playback drift < 500 ms (NFR-08) | Go `room_test.go`/`player_test.go` (pacing); ST-15 on staging | Drift within budget |
| PERF-05 | Playback starts within 2 s (NFR-09) | Manual on staging | < 2 s from pressing play |

### 3.3 Load/Stress Testing

| Test ID | Case | Tool / setup | Pass criterion |
|---|---|---|---|
| LOAD-01 | Races: last room place, adding one song twice, retrying one event | pytest with threads (`test_two_people_racing_for_the_last_place`, `test_concurrent_adds_of_one_song_make_one_item`, `test_concurrent_retry_returns_stored_event`); the first two need PostgreSQL | Exactly one succeeds; no duplicates |
| LOAD-02 | Abuse limits: chat flooding, listening-event spam | `test_flooding_is_slowed_down`, `test_event_spam_is_throttled` | Excess requests slowed or throttled |
| LOAD-03 | 20 simulated concurrent users against staging (demo load from the Project Plan) | Planned load script | p95 < 500 ms for catalogue/search |

### 3.4 User Acceptance Testing

Team members run ST-01–ST-20 manually on staging, acting as the user types; UAT-01 is the usability walkthrough of NFR-10.

| Test ID | Scenario | Expected | Req. |
|---|---|---|---|
| ST-01 | Sign up, sign out, sign in by e-mail, username and on mobile | Each works; wrong password says only "invalid credentials" | FR-03–07, FR-40 |
| ST-02 | Edit profile; follow a musician from another account | Changes show; follower counts update | FR-12, FR-13, FR-45 |
| ST-03 | Musician uploads a song with cover; listener finds and plays it | Song streams from Blob Storage | FR-14–FR-23 |
| ST-04 | Queue three songs; skip; reload mid-song | Order kept; playback offered at the same point | FR-25, FR-53 |
| ST-05 | Create playlist, add album, reorder, display on profile | Another user can open it | FR-47, FR-48 |
| ST-06 | Listen; open Home and the musician dashboard | Recently played and counts include the plays | FR-35–FR-39, FR-55 |
| ST-07 | Create a public room; second user finds it and joins | Both in the participant list | FR-26, FR-27, FR-51 |
| ST-08 | Private, approval-only room opened by invite link | Request appears live; only approval admits | FR-50, FR-57, FR-65 |
| ST-09 | Fill a room to 10 | 11th refused with "room full" | FR-49 |
| ST-10 | Chat both ways; close and reopen a tab within a minute; close it for longer | Live messages; quiet rejoin; leaves after timeout | FR-29, FR-30, NFR-11 |
| ST-11 | Whisper from listener to host while a third person watches | Only the two see it, also after reload | FR-61, NFR-14 |
| ST-12 | Kick one listener, ban another | Both removed; only the kicked one can rejoin | FR-62 |
| ST-13 | Song request approved and rejected | Live status for both; approved song queued | FR-58 (DEV-03) |
| ST-14 | Host plays; listener on another network joins late | Both hear it in step; pause stops both | FR-32–FR-34 |
| ST-15 | Two listeners (one on eduroam) for 5 minutes | Drift within NFR-08 | NFR-08 |
| ST-16 | Force TURN relay | Audio plays through TURN | WBS-11.2 |
| ST-17 | Listener tries play/pause/skip (UI and crafted message) | Refused `not_host` | FR-34 |
| ST-18 | Delete an account that hosts a live room | Account gone; participants told; room handed on or closed | FR-63, FR-28 |
| ST-19 | ST-01, ST-07, ST-10, ST-14 on the phone | Same as web (room audio needs a development build) | FR-40–FR-42 |
| ST-20 | Home, a room and the player at phone and desktop widths | Nothing cut off or overlapping | NFR-10 |
| UAT-01 | Peer testers complete log in → find a song → play it, and log in → join a room, without help | Completed without help; errors explain what to do | NFR-10 |

---

## 4. Test Results

### 4.1 Implementation Summary and Test Coverage

**Build:** `main` at `59f1416`, which is release v1.0 (tag `v1.0`, commit `1134fbe`, pull request #185) plus later documentation-only commits  
**Test environment:** macOS 27.2 (arm64); Python 3.14.7, Django 5.2.19, SQLite test database; Node 26.10, Vitest 5.1.2, Jest 30.5.2; Go 1.27.1. RUN-11: Linux, Python 3.13.18, Django 5.2.20, PostgreSQL 16.16. System scenarios: Azure staging (`germanywestcentral`). Mobile hand test: final-build Android APK.  
**Execution period and tester(s):** Automated suites on 2026-12-25 by M. Kağan Temur; CI for #185 on 2026-12-24; staging on 2026-12-23–24 by Lara Doğan and M. Kağan Temur (`docs/FinalTestReport.md`); final-build Android APK tested by hand by Ahmet Taha Angın on 2026-12-20; mobile coverage re-measured and RUN-11 on 2026-12-26. The staging report tested commit `62675f5`; only documentation changed between it and `59f1416`, so its results apply to the release build.

Each automated test case counts once, as the test runner reports it (parametrized cases count separately). Black-box cases and automated additional tests (SEC-01–07, PERF-01/04, LOAD-01/02) are carried out by tests already in the Integration and Unit rows, so they are not added to the total; the Additional row counts only the 26 manual items. BB-80–BB-86 and LOAD-03 are not implemented. The 2 race tests that skip themselves on SQLite are counted with their PostgreSQL result (RUN-11).

| Test group | Planned | Implemented | Passed | Failed | Blocked | Not run |
|---|---:|---:|---:|---:|---:|---:|
| Integration (backend IT-01–IT-09: 1,127; web pages IT-10: 119) | 1,246 | 1,246 | 1,246 | 0 | 0 | 0 |
| Black box (BB-01–BB-88, executed through tests in the other rows; not added to the total) | 88 | 81 | 81 | 0 | 0 | 7 |
| Unit and client tests (UNIT-01–UNIT-21: web 692, mobile 1,029, Go 49, backend 54) | 1,824 | 1,824 | 1,824 | 0 | 0 | 0 |
| Additional tests, manual (ST-01–ST-20, PERF-02/03/05, LOAD-03, SEC-08, UAT-01) | 26 | 25 | 13 | 1 | 0 | 12 |
| **Total** (Integration + Unit + Additional) | 3,096 | 3,095 | 3,083 | 1 | 0 | 12 |

**Coverage method:** Option 1 — code coverage using a test tool.

#### Option 1 — Code Coverage Using a Test Tool

**Tool, version, and command:**

- Backend: coverage.py 7.17.3 via pytest-cov — `cd src/backend && pytest` (`--cov=apps` is in `pytest.ini`)
- Web: `@vitest/coverage-v8` 5.1.2 — `cd src/frontend && npx vitest run --coverage`
- Mobile: Jest 30.5.2 (Istanbul) — `cd src/mobile && npx jest --ci --runInBand --coverage --collectCoverageFrom="src/**/*.{ts,tsx}"`
- Media server: `go test -coverprofile=c.out ./... && go tool cover -func=c.out`

**Metric and scope:** **Statement coverage**, the one metric all four tools report. Included: application code in `src/backend/apps`, `src/frontend/src`, `src/mobile/src` and `src/server/*.go`. Excluded: tests, generated Django migrations and configuration, because they are not application logic. CI's backend figure also counts tests and migrations, which gives 98.44% (12,929/13,134). For mobile, Jest's default report (89.08%, also in `FinalTestReport.md`) counts only files that tests load and includes test helpers, so all files under `src` are measured here.

**Code coverage (%) = covered statements ÷ total statements × 100**

| Part | Covered statements | Total statements | Coverage |
|---|---:|---:|---:|
| Backend (`apps`, without tests and migrations) | 4,257 | 4,399 | 96.77% |
| Web client | 4,878 | 5,579 | 87.43% |
| Mobile client | 3,959 | 4,625 | 85.60% |
| Media server | 586 | 700 | 83.71% |
| **Overall (from totals)** | **13,680** | **15,303** | **89.39%** |

For reference: web lines 90.12%, branches 82.17%, functions 89.29%; mobile lines 87.83%, branches 78.53%, functions 82.63%. The Go figure is 82.3% under `-race`. Backend coverage is above the 70% CI gate (NFR-13).

### 4.2 Test Execution Results

| Run ID | Test ID | Expected result | Actual result | Status | Evidence / defect ID |
|---|---|---|---|---|---|
| RUN-01 | UNIT-01–UNIT-10, IT-10, web BB cases | All 811 web tests pass | 811 passed, 0 failed (68 files) | Passed | Local run 2026-12-25 on `59f1416`; `ci.yml` run for #185 |
| RUN-02 | UNIT-11–UNIT-17, BB-51, BB-52, BB-78, BB-87, BB-88 | All 1,029 mobile tests pass | 1,029 passed, 0 failed (78 suites) | Passed | Local run 2026-12-25; `mobile-ci.yml` run for #185 |
| RUN-03 | UNIT-18–UNIT-20, BB-36, BB-38 | All Go tests pass with the race detector | 49 passed, `-race` clean; `go vet` clean | Passed | Local run 2026-12-25 |
| RUN-04 | UNIT-21, IT-01–IT-09, BB-01–BB-50, BB-53–BB-77, BB-79 | All backend tests pass; coverage ≥ 70% | 1,179 passed, 0 failed, 2 skipped (PostgreSQL-only race tests); 96.77% statement coverage of application code | Passed | Local run 2026-12-25; `backend-ci.yml` run for #185 |
| RUN-05 | Migrations | Models and migrations agree | `makemigrations --check`: no changes | Passed | Local run 2026-12-24 on `development` |
| RUN-06 | ST-03 | Upload and stream on staging | 48 songs with covers uploaded by a musician account; four of them played in the browser | Passed | Staging, 2026-12-23 |
| RUN-07 | ST-01, ST-02, ST-04–ST-07, ST-10, ST-14, ST-19, ST-20 | Core flows on staging | Smoke test reports core workflows, WebSocket/WebRTC, mobile web and playback working | Passed | `docs/FinalTestReport.md` §4: one overall result, not one per scenario; WebSocket and WebRTC verified earlier; ST-19 on the mobile web application (Android APK: RUN-13) |
| RUN-08 | ST-16 | Audio through TURN on eduroam and mobile data | After the TURN-over-443 fix, a listener on eduroam heard the room | Passed | Staging retest after the room-audio defect below |
| RUN-08b | ST-08, ST-09, ST-11, ST-12, ST-13, ST-15, ST-17 | Room scenarios on staging | No staging run recorded; covered by IT-05, IT-06 and Go tests | Not run | — |
| RUN-09 | ST-18 | Participants are told when a hosting account is deleted | Account and its hosted room are deleted, but participants are not notified | Failed | Known gap, listed in the test plan |
| RUN-10 | PERF-02, PERF-03, PERF-05, LOAD-03, UAT-01 | Timed and peer-tester checks on staging | No measurement recorded | Not run | — |
| RUN-11 | LOAD-01 (race tests), RUN-01 and RUN-04 repeated | Race tests pass on PostgreSQL; same results as before | 3 race tests passed on PostgreSQL 16.16, including the 2 skipped on SQLite; web 811 passed; backend 1,179 passed, 2 skipped on SQLite | Passed | Linux run of 2026-12-26 on `59f1416` |
| RUN-12 | BB-80–BB-86 | Invalid value refused with the field named | No automated test exists | Not run | — |
| RUN-13 | ST-19, NFR-17, FR-40–FR-42 | Mobile scenarios behave as expected on the Android app | All tried scenarios gave the expected results | Passed | Hand test of the final-build Android APK by Ahmet Taha Angın, 2026-12-20; no mobile code change since 2026-12-17 |

**Failures, blockers, and retests:**

| Defect / issue ID | Affected test ID(s) | Observed problem and impact | Corrective action | Retest build / run | Current status |
|---|---|---|---|---|---|
| Room audio silent for some listeners | ST-14, ST-15, ST-16 | Listeners on eduroam and mobile data heard nothing: no relay path | TURN over TLS on 443, ICE fixes; tests in `turn_test.go`, `ice_test.go` | Staging after the fix; RUN-08 | Resolved |
| Profile pictures missing in rooms | ST-07, ST-10 | Participants showed only initials | Participants carry name and picture; `test_participants_carry_their_name_and_picture`, `RoomParticipantAvatar` | RUN-01, RUN-04 | Resolved |
| ST-18 gap | ST-18 | Participants are not told when the host deletes their account | Planned: notify the room and hand it on first. The plan deletes owned rooms, but FR-28 passes the host role on, so the team must decide which applies | — | Open (not blocking release) |
| Mobile `node_modules` out of date locally | RUN-02 (first attempt) | 78 suites failed to start: environment problem, not a code defect | Fresh `npm ci`, as CI does | RUN-02 | Resolved |

All automated tests pass on the release build. Open risks: ST-18 fails; NFR-06, NFR-07 and NFR-09 and the 20-user load test were not measured; seven room scenarios (ST-08, ST-09, ST-11–ST-13, ST-15, ST-17) rely on automated tests only; native iOS was not tested; the mobile client has no integration tests; BB-80–BB-86 have no test; and six deviations have no recorded decision (DEV-05, DEV-06, DEV-08, DEV-09, DEV-11, DEV-12).

### 4.3 Additional Test Results

| Test ID | Criterion | Observed | Status | Run |
|---|---|---|---|---|
| SEC-01–SEC-07 | Permission, token, storage and privacy rules | All automated cases pass | Passed | RUN-01–RUN-04 |
| SEC-08 | HTTPS only, secrets outside the repository | HTTP answers 301 to HTTPS; secure cookies on in production; review of #185 found no secrets | Passed | Manual check, 2026-12-24/25 |
| PERF-01 | Fixed query counts | All query-count tests pass | Passed | RUN-04 |
| PERF-04 | Drift < 500 ms | Go pacing tests pass; drift on staging not measured (ST-15 not run) | Passed (automated only) | RUN-03 |
| PERF-02, PERF-03, PERF-05 | Timings on staging | Not measured | Not run | RUN-10 |
| LOAD-01 | Races at the limits | Exactly one succeeds and no duplicates, on PostgreSQL | Passed | RUN-11 |
| LOAD-02 | Abuse limits | Pass | Passed | RUN-04 |
| LOAD-03 | 20 users, p95 < 500 ms | No load script was run | Not run | RUN-10 |
| UAT-01 | Peer testers complete core flows | Not run with outside testers | Not run | RUN-10 |

**Interpretation and next steps:**  
The automated evidence is strong: all 3,070 automated tests pass (2 of them only on PostgreSQL), statement coverage is 89.39%, and the backend, which holds all authorization rules, is at 96.77%. The manual evidence is weaker (see the risks in Section 4.2). Next steps: fix ST-18 and add a socket test for it; settle the open deviations; add tests for BB-80–BB-86; add PostgreSQL to `backend-ci.yml`; run the load script and record the NFR-06, NFR-07 and NFR-09 timings on staging; add CI jobs for the Go server and `makemigrations --check`.
