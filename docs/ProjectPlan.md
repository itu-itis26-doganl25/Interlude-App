# Software Engineering Project Plan

## Cover Page

| Field | Details |
| :---- | :---- |
| **Course** | BLG 411E Software Engineering |
| **Report name** | Project Plan |
| **Project title** | Interlude Music App |
| **Group name / number** | Nova |
| **Group members** | Şevval Tüfekçi 150230079,  Lara Doğan 150250706,  Sudenaz Hasret  150230072, M. Kağan Temur 150230093,  Efe Arda Demir 150240078,  Ahmet Taha Angın 150230034 |
| **Instructor** | Ayşe Tosun Kühn |
| **Submission date** | 2026-10-24 |
| **Document version** | 4.0 |
| **Plan revision date** | 2026-11-28 |

---

## Revision Notes (v3.9 → v4)

Version 4 adopts the decisions recorded in the Mobile–Backend Integration Contract (WBS-14.3, 21 November 2026) and adds backend work required by the mobile application. Weeks 1–6 retain the v3.9 plan; changes begin in week 7 (30 November). The repository's earlier v1.1 document predates v3.9, so the new/changed labels below are relative to v3.9, not v1.1.

**Requirement changes (WBS-17.2):**

- **Private rooms (FR-49–FR-51, FR-57):** Invite-link only, with no password. The host can enable auto-approve; otherwise the host approves individual join requests. The 10-participant limit remains.
- **Song requests (FR-58):** The host approves or declines each request; voting is removed.
- **Live status (FR-59, FR-60):** Only friends (mutual follows) can see listening status, and users can hide it with `showListeningActivity`.
- **Proposed FR-61–FR-67:** Account deletion, user settings, up-next recommendations with autoplay, listening history, join approval, kick/ban, and private chat whispers.

**Recorded design decisions:**

- Room audio remains on the Go WebRTC media server (ADR 0001). The room WebSocket carries chat, the queue, requests and moderation, not playback position. The mobile application joins room audio through WebRTC (WBS-14.5); the integration contract's Sync section is revised to match.
- The backend retains `play`, `skip` and `complete` listening events, with `client_event_id` for idempotency. Mobile listens map to these events.
- Backend API conventions remain `/api/`, integer IDs, snake_case fields and DRF page-number pagination, except explicitly cursor-paginated endpoints such as listening history. Stable error codes are introduced in WBS-1.6. The mobile service layer maps fields (for example, `duration_seconds` → `durationMs`).

**Catch-up (as of the v4 revision):** WBS-4.3 (Follow API), originally planned for week 4, moves to week 7 because no implementation was in the repository at the time. The `search-api`, `playlist-api`, `playback-recovery` and `rbac` branches should be merged into `development` in week 7.

**11 December checkpoint — cut order if core work is behind:** WBS-10.5 → WBS-7.6 → WBS-14.4 → WBS-10.3/10.4 → WBS-9.6/9.7. Optional WBS-18.1 remains outside core scope.

---

## 1\. Introduction

### 1.1 Scope

**Project overview:**  
Interlude is a social music platform in the music-streaming and social-listening domain. Listeners lack a simple way to discover music and listen together with others in real time, and independent musicians lack an easy way to see how their music is being listened to. Interlude combines a music catalogue and player, shared listening rooms with real-time presence and chat, and a musician analytics dashboard in one web application, with a native mobile app offering selected core features. Intended users are listeners, communities of music listeners, and independent musicians.

**In scope:**

- User registration, login, authentication, authorization and role-based access control (listener, musician, admin)  
- User and musician profiles, follows and mutual-friend lists, user search, account deletion and settings  
- Music catalogue with song and album metadata, likes, ordered playlists, library and copyright reporting/takedown  
- Media upload and storage integration (Microsoft Azure)  
- Combined music/artist/room search, discovery feeds, recently played, trending, listening history, up-next recommendations, and a music streaming player with queue recovery and offline event synchronization  
- Public and invite-only private listening rooms, 10-participant capacity, host/auto join approval, invite links, host-approved song requests and synchronized WebRTC playback  
- Real-time participant presence, friends-only listening status, persisted chat, whispers and room moderation over WebSocket  
- Idempotent play/skip/complete listening events and analytics for solo and room listening  
- Musician dashboard with play/like counts, popular tracks, unique listeners, listening time, completion/skip rates and room vs solo listens  
- Frontend pages for authentication, profiles, catalogue, player, listening rooms, chat and musician dashboard  
- Native mobile application: authentication, browse/search, player, library, profiles, social and room screens, listening history, settings, Studio, audio streaming/prefetch, and WebRTC room audio  
- Automated tests and coverage reporting, technical documentation, CI/CD, and a demonstrable deployment on Azure  
- Requirements management, issue tracking and release management

**Optional scope:**

- A small AI-powered chatbot / music discovery assistant using an existing AI API, considered only after the core requirements are complete.

**Out of scope:**

- A production grade global music-streaming service or commercial licensing agreements  
- Payment processing, subscriptions, advertising, royalties or artist payouts  
- Advanced recommendation models, model training or a full AI recommendation engine  
- Guaranteed production-scale availability, large-scale load handling or enterprise-grade security certification  
- Uploading or distributing copyrighted music without appropriate permission

**Assumptions and constraints:**

- **Time:** Development runs from 30.10.2026 to the code freeze 24.12.2026 (approx. 8 weeks), followed by the demo (25.12.2026) and presentation (28.12.2026). The code-freeze/demo dates reflect the later course schedule; the v4 PDF specifies week 10 as 21–28 December. Course reports (Requirement Specification 02.11, Requirement Analysis 23.11, Design 07.12, Test 21.12) are produced in parallel and consume part of the team's time.  
- **Team:** Six students, each available on average \~0.3-0.4 FTE (approx. 12-16 h/week) alongside other courses, total capacity approx. 18–24 human-weeks over ten weeks.  
- **Technology:** Django \+ Django ORM (REST), WebSocket for chat/presence, queue, requests and moderation; Go WebRTC media server for low-latency room audio, React \+ TypeScript frontend, Microsoft Azure for hosting, deployment and file storage. The mobile framework is selected in WBS-14.1 (a React-based option such as React Native).  
- **AI tools:** Claude Code and ChatGPT are used as development assistants; estimates already assume this support, and all AI-generated code is reviewed via pull requests.  
- **Budget:** Cloud costs must stay within free/student Azure credits. Claude and ChatGPT Pro subscriptions.   
- **Content:** Only royalty-free, self-produced or explicitly licensed audio is used for testing and the demo.

### 1.2 Deliverables

| Deliverable ID | Deliverable name | Description / contents | Acceptance criterion |
| :---- | :---- | :---- | :---- |
| D-01 | Authentication & User Management Module | Authentication, RBAC, admin user management, profiles, follows/friends, account deletion, user settings and copyright reports (backend + web UI) | Users can log in, edit profiles and manage their account and social settings; protected/admin endpoints enforce the role and privacy rules; module tests pass in CI |
| D-02 | Music Catalogue & Streaming Module | Song/album metadata and Azure uploads; combined search, discovery, likes, library, playlists, streaming API, player, recommendations and playback recovery | A musician can upload tracks; a listener can find, stream, like and queue them, use playlists and restore playback; removed content cannot be streamed; module tests pass |
| D-03 | Listening Rooms & Real-time Communication Module | Public/private rooms, invite links, capacity and join approval, participant lists, host-approved song requests, presence, chat/whispers, moderation and WebRTC synchronized audio | Multiple users can exchange chat messages and hear synchronized audio; access/capacity, host approval, presence privacy and moderation are verified |
| D-04 | Analytics & Musician Dashboard | Idempotent listening events, history, analytics APIs/metrics and Studio dashboard with charts | Listening events are recorded without duplicates; musicians see the agreed aggregate play/like, listener, time, completion/skip and room vs solo metrics for their own music only |
| D-05 | Web Frontend Application | React/TypeScript app: shared layout and routing, authentication, profiles and follows, catalogue/search/discovery, music player, likes, playlists, rooms, room chat, live status and musician dashboard | Each of these pages is reachable via routing and works against the deployed backend |
| D-06 | Native Mobile Application | Mobile core screens, room/social screens, integrated REST mapping layer, audio playback/prefetch and WebRTC room audio | App runs on the chosen platform and completes login → search → play against the deployed API; core screens, room audio and retained social features work on device/emulator |
| D-07 | Infrastructure, CI/CD, Deployment & Release Management | GitHub repository with branch protection, GitHub Projects board for issue tracking, CI/CD pipeline, Azure environment, release management (version tags and release notes), released and deployed version (or an agreed demo environment) | Every merge to main runs CI; all work items are tracked as issues on the board; tagged release v1.0 with release notes is deployed and reachable for the demo |
| D-08 | Test Suite & Coverage Report | Test specification, unit/integration/system tests, coverage reports | All tests pass in CI; backend coverage ≥ 70%; test results feed the Software Test Report |
| D-09 | Documentation & Requirements Management | Requirements, design and technical/module documentation, project-management records; requirements management (customer request log and traceability of each requirement to its task/issue) | Documents are reviewed for consistency and match the delivered system; every requirement is traceable to a task/issue |
| D-10 *(optional)* | AI Music-Discovery Assistant | Small chatbot using an existing AI API, with documented purpose, limitations, error types and privacy review | Only delivered if the go/no-go checkpoint approves it. |

### 1.3 Functional Requirements / Tasks

| Task ID | Functional requirement / task | Description | Related deliverable ID(s) |
| :---- | :---- | :---- | :---- |
| T-01 | Project infrastructure & foundation | Repository, branch strategy, CI pipeline, Azure environment, backend skeleton/data model, frontend layout/routing, stable API errors and conventions | D-07, D-05 |
| T-02 | Registration, login & authentication | Users register and log in; sessions/tokens authenticate API and WebSocket requests; mobile token login accepts e-mail and returns the user | D-01, D-05 |
| T-03 | Role-based access control | Listener, musician and admin roles restrict access; admins manage accounts and copyright reports; account deletion cleans up data | D-01 |
| T-04 | User & musician profiles | Users view/edit role-specific profiles, follow/unfollow, find users and mutual friends, manage account and listening settings | D-01, D-05 |
| T-05 | Music catalogue & metadata | Create, read, update and delete songs and albums with metadata; like songs and retrieve the user library | D-02 |
| T-06 | Media upload & storage | Musicians upload audio/cover files to Azure storage with validation | D-02, D-07 |
| T-07 | Search & browsing | Combined search and catalogue browsing; discovery, likes UI, history and up-next recommendations | D-02, D-05 |
| T-08 | Music player & streaming | Range-based streaming, URL refresh, batch song lookup, player controls/queue, playlists and playback recovery | D-02, D-05 |
| T-09 | Listening rooms | Create, join and leave public or invite-only rooms with capacity, join approval, invite links and host-approved song requests | D-03, D-05 |
| T-10 | Real-time presence & chat | Real-time presence, chat, queue, requests, moderation, whispers, friends-only live status and discovery via WebSocket/REST | D-03, D-05 |
| T-11 | Synchronized room playback | Room participants hear synchronized audio from the Go WebRTC media server, including mobile clients | D-03 |
| T-12 | Listening-event collection & analytics | Idempotent play/skip/complete events (solo or room), history, analytics and offline event synchronization | D-04 |
| T-13 | Musician dashboard | Musicians see agreed aggregate metrics and charts for their music; frontend integration and polish | D-04, D-05 |
| T-14 | Native mobile application | Mobile core and social/room screens, service-layer API mapping, audio playback/prefetch and room WebRTC | D-06 |
| T-15 | Testing & coverage | Test-first specification, module tests, system integration tests, coverage tracking | D-08 |
| T-16 | Deployment, release & demo | Release v1.0 deployed on Azure, demo and presentation prepared | D-07 |
| T-17 | Documentation & project management | Planning, meetings, risk tracking, issue tracking, requirements management, requirements/design/technical documentation | D-09, D-07 |
| T-18 *(optional)* | AI music discovery assistant | Small chatbot using an existing AI API, if time permits | D-10 |

### 1.4 Non-functional Issues

| Quality attribute | Requirement / concern | How it will be assessed |
| :---- | :---- | :---- |
| Security | Passwords hashed with Argon2 password hashing; authenticated APIs and WebSockets, RBAC enforced server-side, HTTPS in deployment, upload type/size validation, media served via time-limited storage URLs, secrets kept out of the repository | Unit tests for every permission rule, secret scanning in CI |
| Performance | Catalogue/search API responses \< 500 ms under demo load, chat message delivery \< 300 ms, playback drift between room participants \< 500 ms, playback starts \< 2 s | Timed API tests; simple load script with 20 simulated users; measured drift in a multi-client room test |
| Usability | Consistent layout across pages, responsive web UI, core flows (log in → find a song → play / join a room), clear error messages | Short usability walkthrough with 5 peer testers, checklist review of each page |
| Reliability | WebSocket clients reconnect automatically, graceful error handling for failed uploads/streams, main branch always deployable | Integration tests for full reconnect snapshots, error paths, offline event idempotency and playback recovery; CI must be green before merge |
| Maintainability | PR-based code review, formatting, documented modules | CI lint checks, backend coverage ≥ 70% reported in CI |
| Privacy | Analytics shown to musicians only as aggregates; listening status visible only to mutual friends and can be hidden; whispers limited to sender/recipient; account deletion anonymizes listening events; no personal data sent to external AI APIs without review | Review of analytics API responses, privacy review in the optional AI evaluation |

---

## 2\. Project Plan \- Work Breakdown Structure (WBS)

Size scale: **T = Tiny · S = Small · M = Medium · L = Large · XL = Extra-large**

V4 contains 8 new and 21 changed activities relative to v3.9; the v4 column reproduces these markers. There are 64 core activities and one optional activity.

| WBS activity ID | Parent task ID | Activity / subtask | Description / completion condition | Size (T/S/M/L/XL) | v4 |
| :---- | :---- | :---- | :---- | :---- | :---- |
| WBS-1.1 | T-01 | Repository & branch strategy | Repo created, branch protection rules, PR template, GitHub Projects board set up | S | – |
| WBS-1.2 | T-01 | CI pipeline | Pipeline runs lint, backend and frontend tests and coverage on every PR | S | – |
| WBS-1.3 | T-01 | Azure environment provisioning | App hosting, database and Blob Storage created, staging deploy works | S | – |
| WBS-1.4 | T-01 | Backend skeleton & core data model | Django project structure, apps, core models (User, Song, Album, Room, ListeningEvent) and migrations merged | M | – |
| WBS-1.5 | T-01 | Frontend foundation | React/TS project with shared layout, routing and API client merged | S | – |
| WBS-1.6 | T-01 | API error codes & conventions | Every non-2xx response is `{"error": {"code", "message"}}` with stable codes (e.g. `room_private`, `room_banned`); conventions for ids, times, pagination and paths documented in the backend README; tests pass | T | **New** |
| WBS-2.1 | T-02 | Authentication API | Register/login/logout endpoints with token/session auth; mobile token login also returns the user and accepts e-mail; tests pass | M | **Changed** |
| WBS-2.2 | T-02 | Login & registration UI | Login and registration pages connected to the API | S | – |
| WBS-3.1 | T-03 | Role & permission enforcement | Listener/musician/admin roles applied to all protected endpoints, permission tests pass | S | – |
| WBS-3.2 | T-03 | Admin user management (FR-10) | Admin lists users, changes roles, deactivates/reactivates accounts (Django admin based); a deactivated user's login is rejected; tests pass | S | – |
| WBS-3.3 | T-03, T-05 | Copyright report & takedown (FR-11, FR-52) | Report form on musician profiles, report list for admins; removed content disappears from search, profiles, queues and rooms, its stream URL is refused and the uploader is deactivated without a reactivation option; tests pass | M | – |
| WBS-4.1 | T-04 | Profile APIs | User and musician profile endpoints (view/edit); listener profile includes recently played and followed artists, musician profile includes popular songs, albums, bio and links | S | **Changed** |
| WBS-4.2 | T-04 | Profile UI | Profile view/edit pages for users and musicians | S | – |
| WBS-4.3 | T-04 | Follow API (FR-45, FR-46) | Follow model, idempotent follow/unfollow endpoints, followers/following lists; one-directional without approval; friends list (mutual follows, computed on the server) and user search by name; tests pass | S | **Changed** |
| WBS-4.4 | T-04 | Follow UI (FR-45, FR-46) | Follow/unfollow button on profiles, followers and following list pages | S | – |
| WBS-4.5 | T-03, T-04 | Account deletion (FR-61) | DELETE on the current user after an in-app confirmation; follows, likes, playlists, owned rooms and chat messages are deleted, listening events are anonymized; the rule is documented; tests pass | S | **New** |
| WBS-4.6 | T-04 | User settings API (FR-62) | GET / PATCH settings: `showListeningActivity` (default on, friends only), autoplay default, data saver; read by presence (WBS-10.3); tests pass | T | **New** |
| WBS-5.1 | T-05 | Catalogue & metadata API | Song/album CRUD with metadata, validation and tests | M | – |
| WBS-5.2 | T-05 | Like API (FR-54) | Like model (one like per user per song); idempotent like/unlike endpoints; liked-songs list (newest like first); like count included in song responses; tests pass | S | **Changed** |
| WBS-5.3 | T-05 | Library API | One endpoint returns the user's liked songs, followed artists and playlists for the mobile Library screen; tests pass | T | **New** |
| WBS-6.1 | T-06 | Media upload & Azure storage integration | Audio and cover uploads stored in Blob Storage with validation | M | – |
| WBS-7.1 | T-07 | Search & listing API | Search/filter/paginate songs and albums; one combined search returning songs, albums, artists and public live rooms | S | **Changed** |
| WBS-7.2 | T-07 | Homepage, catalogue & search pages | Pages display and search the catalogue | M | – |
| WBS-7.3 | T-07, T-12 | Discovery API (FR-55, FR-56, FR-64) | Recently played: the user's last N distinct songs from ListeningEvent. Trending: top 10 most-played songs in the last 7 days, ties broken by likes, excluding removed content (WBS-3.3). Browse feed: live public rooms, trending and new releases in one response. Listening history: every listen, newest first, cursor-paginated. Tests pass | M | **Changed** |
| WBS-7.4 | T-07 | Likes UI (FR-54) | Heart button in the player and song rows, Liked Songs page | T | – |
| WBS-7.5 | T-07 | Discovery UI (FR-55, FR-56) | "Recently played" and "Trending this week" sections on the homepage | T | – |
| WBS-7.6 | T-07, T-12 | Up-next recommendations (FR-63) | Given a seed song and songs to exclude, returns up to 10 playable songs, best first (same artist and genre first, then trending); the mobile app falls back to trending if it is cut; tests pass | S | **New** |
| WBS-8.1 | T-08 | Streaming API | Tracks streamed from storage with HTTP range requests and time-limited URLs; each song exposes a stream URL, with an endpoint to refresh an expired one; batch song lookup by ids (in request order, missing ids omitted) for queue restore; audio format and bitrate documented; streaming a file never counts as a play | M | **Changed** |
| WBS-8.2 | T-08 | Music player UI | Player with play/pause/seek/queue integrated with the streaming API | M | – |
| WBS-8.3 | T-08 | Playlist API (FR-47, FR-48) | Playlist and ordered playlist-item models; create, rename, delete, add/remove songs; public-profile display flag (others see only displayed playlists); tests pass | M | – |
| WBS-8.4 | T-08 | Playlist UI (FR-47, FR-48) | Playlist pages, add-to-playlist action from catalogue/player, play a playlist through the player queue, display toggle and playlists on public profiles | M | – |
| WBS-9.1 | T-09 | Room model & REST API | Create/join/leave/list rooms | S | – |
| WBS-9.2 | T-09 | Room UI | Room list, room page and controls | M | – |
| WBS-9.3 | T-09 | Room access & capacity API (FR-49–FR-51, FR-65) | 10-participant limit enforced on REST and WebSocket join; public rooms or invite-only private rooms (no password); private rooms never appear in the room list; with auto-approve off, a join request waits for the host's approval; room search by name; multi-client tests pass | S | **Changed** |
| WBS-9.4 | T-09 | Room access UI (FR-49–FR-51, FR-65) | Public/private and auto-approve options on room creation, join-request prompt for the host and waiting screen for the joiner, room search box, "room is full" message | S | **Changed** |
| WBS-9.5 | T-09 | Room invite links (FR-57) | Private rooms get an invite token (the only way to join them); the owner can regenerate the link; capacity limit still enforced; copy-link button in the room UI; tests pass | T | **Changed** |
| WBS-9.6 | T-09, T-10 | Song requests API (FR-58) | Participants request catalogue songs; the host approves or declines each request over WebSocket, and approval adds the song to the room queue; voting removed; tests pass | S | **Changed** |
| WBS-9.7 | T-09 | Song requests UI (FR-58) | Request button in the room page; host sees pending requests and approves or declines them | S | **Changed** |
| WBS-10.1 | T-10 | WebSocket infrastructure & presence | Authenticated WebSocket connections, join/leave presence broadcast; `{type, payload}` envelope, 25 s ping, full snapshot on every (re)connect | M | **Changed** |
| WBS-10.2 | T-10 | Chat backend & UI | Real-time room chat with message persistence and UI; message kinds: text, request, system | M | **Changed** |
| WBS-10.3 | T-10, T-04 | Live status & room discovery API (FR-59, FR-60) | "Now playing" status per user from the player and presence; room list returns live participant count and current song; status visible only to friends (mutual follows); users can hide their status (WBS-4.6); tests pass | S | **Changed** |
| WBS-10.4 | T-10, T-04 | Live status & room discovery UI (FR-59, FR-60) | "Live now" section in the room list; "Listening now / In room X" on profiles with a join button; friends menu on Home; hide-status toggle in settings | S | **Changed** |
| WBS-10.5 | T-10 | Room moderation & whispers (FR-66, FR-67) | Host can kick (may rejoin) and ban (blocked from that room only) over WebSocket; the host cannot kick or ban themselves; whispers are delivered to sender and recipient only, not the host; host-only checks on the server; tests pass | S | **New** |
| WBS-11.1 | T-11 | WebRTC technical spike | Prototype proves low-latency shared audio between two clients; decision recorded | M | – |
| WBS-11.2 | T-11 | Synchronized playback integration | Room host controls playback; all participants stay in sync (< 500 ms drift) | L | – |
| WBS-12.1 | T-12 | Listening-event collection | Play/skip/complete events recorded from the player; idempotent on `client_event_id`; events carry the room when the listen happened in a room | S | **Changed** |
| WBS-12.2 | T-12 | Analytics API & metrics | Endpoints for play counts, like counts, popular tracks and agreed statistics; adds unique listeners, listening time, completion and skip rate, and room vs solo listens for the Studio screen | M | **Changed** |
| WBS-12.3 | T-12, T-08 | Playback recovery & offline event sync (FR-53) | Recovery log of current track/position updated during playback; events created offline are buffered and sent once on reconnection (idempotent); player offers to resume at the saved position; tests pass | M | – |
| WBS-13.1 | T-13 | Dashboard UI & charts | Musician dashboard with charting library visualizations, including play and like counts | M | – |
| WBS-13.2 | T-13 | Frontend integration & UI polish | Consistent styling, navigation and integration across all pages | M | – |
| WBS-14.1 | T-14 | Mobile framework selection & setup | Framework/platform chosen and documented, project builds and runs | S | – |
| WBS-14.2 | T-14 | Mobile core screens | Login, browse/search, player, library, profiles, follow lists, user search and Studio screens against mocks, with tests | L | **Changed** |
| WBS-14.3 | T-14 | Mobile API integration & testing | Core screens work against the deployed backend through a mapping layer in the service implementations, tested on device/emulator | M | **Changed** |
| WBS-14.4 | T-14 | Mobile rooms & social screens | Room list, room page with chat and requests, invite links, friends menu, listening history and settings screens against the backend; tests pass | L | **New** |
| WBS-14.5 | T-14, T-11 | Mobile audio playback & prefetch | Real audio from stream URLs; prefetch of the first 10 s of the next 5 songs by range request, off on mobile data; room audio over WebRTC (development build); tested on device | M | **New** |
| WBS-15.1 | T-15 | Test specification & test-first plan | Test plan and test cases per module agreed before implementation | S | – |
| WBS-15.2 | T-15 | Module unit/integration tests | Each owner writes tests for their module, coverage tracked in CI | L | – |
| WBS-15.3 | T-15 | System integration & regression testing | End-to-end scenarios pass on staging, final coverage report produced | M | – |
| WBS-16.1 | T-16 | Production deployment & release v1.0 | Tagged release deployed to Azure and verified | T | – |
| WBS-16.2 | T-16 | Demo & presentation preparation | Demo script, demo data and presentation ready | S | – |
| WBS-17.1 | T-17 | Project management | Weekly meetings, board upkeep, risk tracking throughout | M | – |
| WBS-17.2 | T-17 | Requirements specification & analysis | Requirement Specification and Analysis reports, customer notes; v4 changes to FR-49–FR-60 and new FR-61–FR-67 written into the spec | M | **Changed** |
| WBS-17.3 | T-17 | Design specification & documentation review | Design report coordinated and reviewed for consistency | M | – |
| WBS-17.4 | T-17 | Module & technical documentation | Each module documented (API, setup, usage) | S | – |
| WBS-18.1 *(optional)* | T-18 | AI assistant evaluation & prototype | Use-case, cost, privacy and risk review, small prototype if approved | M | – |

**WBS decomposition notes:**

- Activities were split along the module ownership defined in the charter, so each activity has one clear lead.  
- WBS-1.4 defines the shared data model up front because every backend module depends on it.  
- UI activities may start against agreed API contracts and mocked responses, then integrate once the real endpoint is merged.  
- Testing is split into a test-first specification (WBS-15.1), continuous module testing by every owner (WBS-15.2), and a final system test (WBS-15.3).  
- WBS-18.1 is optional and excluded from the core estimate and schedule.

>   
> **Course guideline note:** User stories for these subtasks will be written in the separate requirements document; this project plan defines and sizes the subtasks.

---

## 3\. Estimates

Size-to-effort conversion: **T \= 0.25 · S \= 0.5 · M \= 1 · L \= 2 · XL \= 3 human-weeks**

**Sizing criteria:** Each activity was sized against four drivers: **(1) scope** — how many models, endpoints, pages or screens it produces; **(2) novelty** — whether the technology is new to the team; **(3) dependencies** — how many other modules it must integrate with; **(4) uncertainty** — how open the technical solution still is. Scope sets the starting size; high novelty, many dependencies or high uncertainty move it up one class, and strong framework support (e.g. Django auth, GitHub Actions templates) can move it down one class.

| Size | Effort (human-weeks) | Criteria | Reference activities |
| :---- | :---- | :---- | :---- |
| T (Tiny) | 0.25 | Configuration or verification only, no new code, fully automated steps, no uncertainty | WBS-16.1 |
| S (Small) | 0.5 | One component (about 1–2 endpoints, 1–2 pages or one setup task), familiar technology or strong framework support, few dependencies, low uncertainty | WBS-2.2, WBS-4.1, WBS-9.1 |
| M (Medium) | 1 | Several related entities/pages (about 3+), **or** one technology new to the team, **or** needs agreement/integration with another module; moderate uncertainty | WBS-5.1, WBS-10.1, WBS-12.2 |
| L (Large) | 2 | Spans several modules or a new platform, many states and edge cases, high technical uncertainty | WBS-11.2, WBS-14.2 |
| XL (Extra-large) | 3 | A whole module on unknown technology — not used: any XL candidate was split (T-11 into spike + integration, T-14 into setup, screens and integration) | – |

Level-of-effort activities (WBS-15.2, 16.2, 17.1–17.4) are not features; their size was derived from the planned FTE × duration and then mapped to the nearest size class.

| WBS activity ID | Size | Estimated effort (man-weeks) | Basis / assumptions (scope · novelty · dependencies · uncertainty) |
| :---- | :---- | :---- | :---- |
| WBS-1.1 | S | 0.5 | One setup task (repo, rules, PR template, board); GitHub already known to the team; no dependencies |
| WBS-1.2 | S | 0.5 | One pipeline; GitHub Actions templates reduce work; depends only on WBS-1.1 |
| WBS-1.3 | S | 0.5 | Three managed services (hosting, DB, Blob); first-time Azure setup adds learning, managed services keep it small |
| WBS-1.4 | M | 1 | Five core models across several apps; every backend module depends on it, so team agreement on the schema is needed |
| WBS-1.5 | S | 0.5 | Standard React/TS scaffolding with router and API client; familiar stack, no backend dependency |
| WBS-1.6 | T | 0.25 | Stable error envelope and backend conventions documentation; compact cross-cutting change with tests |
| WBS-2.1 | M | 1 | REST/session/token authentication plus mobile e-mail login and returned user; auth tests across clients |
| WBS-2.2 | S | 0.5 | Two forms with validation; familiar React work; depends only on WBS-2.1 contract |
| WBS-3.1 | S | 0.5 | Three roles; Django permission classes/groups do most of the work; low uncertainty |
| WBS-3.2 | S | 0.5 | Django admin list/role/status customization and disabled-login tests |
| WBS-3.3 | M | 1 | Copyright report workflow and cascading takedown across catalogue, streaming, queue and room permissions |
| WBS-4.1 | S | 0.5 | Role-specific view/edit endpoints; related listening, follow, song and album data |
| WBS-4.2 | S | 0.5 | Two pages (view/edit) for two user types sharing one layout; familiar stack |
| WBS-4.3 | S | 0.5 | Follow model, idempotent follow/unfollow, list queries, mutual friends and user search |
| WBS-4.4 | S | 0.5 | Follow controls and two list pages; builds on Follow API |
| WBS-4.5 | S | 0.5 | Account DELETE, confirmation, related-data cleanup and event anonymization; regression tests |
| WBS-4.6 | T | 0.25 | GET/PATCH settings and presence integration; few fields and focused tests |
| WBS-5.1 | M | 1 | Two related entities (song, album) with metadata and validation; base for upload, search and streaming |
| WBS-5.2 | S | 0.5 | Like model, idempotent like/unlike, ordered list and aggregate count |
| WBS-5.3 | T | 0.25 | One library endpoint composing existing likes, follows and playlists |
| WBS-6.1 | M | 1 | One feature but new SDK (Azure Blob) plus file-type/size validation; depends on WBS-1.3 and WBS-5.1 |
| WBS-7.1 | S | 0.5 | ORM filtering, pagination and combined search across songs, albums, artists and public rooms |
| WBS-7.2 | M | 1 | Three pages (homepage, catalogue, search) with loading/empty/result states |
| WBS-7.3 | M | 1 | Multiple discovery/history queries, ranking rules, pagination and exclusion of takedowns |
| WBS-7.4 | T | 0.25 | Reusable like button and Liked Songs page |
| WBS-7.5 | T | 0.25 | Two homepage sections using the discovery endpoints |
| WBS-7.6 | S | 0.5 | One ranked recommendation endpoint using artist, genre and trending fallback |
| WBS-8.1 | M | 1 | Range streaming, signed URL refresh, batch queue lookup and audio contract; media/storage integration |
| WBS-8.2 | M | 1 | Player state, controls and queue; integrates with streaming API and later with rooms (WBS-11.2) |
| WBS-8.3 | M | 1 | Playlist and ordered item models, CRUD, visibility rules and tests |
| WBS-8.4 | M | 1 | Playlist pages and catalogue/player integration, queue and public-profile display |
| WBS-9.1 | S | 0.5 | Simple CRUD for one entity; familiar Django REST work |
| WBS-9.2 | M | 1 | Two pages (room list, live room) with real-time updates; depends on WebSocket events (WBS-10.1) |
| WBS-9.3 | S | 0.5 | Capacity and invite/join-approval enforcement across REST and WebSocket; multi-client tests |
| WBS-9.4 | S | 0.5 | Creation settings, host approval prompt, waiting state, search and capacity errors |
| WBS-9.5 | T | 0.25 | Invite token regeneration and copy-link control; builds on room access API |
| WBS-9.6 | S | 0.5 | Request events and approval/decline; queue update and host authorization tests |
| WBS-9.7 | S | 0.5 | Request input and approval panel integrated with room WebSocket events |
| WBS-10.1 | M | 1 | Authenticated WebSocket infrastructure, presence, envelope, ping and reconnect snapshot |
| WBS-10.2 | M | 1 | Backend and UI with persisted text/request/system messages; depends on WebSocket |
| WBS-10.3 | S | 0.5 | Now-playing and room discovery queries plus mutual-friend privacy and settings |
| WBS-10.4 | S | 0.5 | Live room/profile indicators, friend menu, join action and privacy toggle |
| WBS-10.5 | S | 0.5 | WebSocket kick/ban and private whispers; role/privacy checks and tests |
| WBS-11.1 | M | 1 | Research-heavy spike on new technology (WebRTC); time-boxed, so uncertainty is capped at M |
| WBS-11.2 | L | 2 | Hardest feature: new technology, converges three workstreams (streaming, WebSocket, spike), many sync edge cases, high uncertainty |
| WBS-12.1 | S | 0.5 | Three event types with idempotency and room attribution |
| WBS-12.2 | M | 1 | Aggregate metrics including unique listeners, listening time, completion/skip and room vs solo breakdown |
| WBS-12.3 | M | 1 | Playback-state recovery, resume UX and idempotent offline event synchronization |
| WBS-13.1 | M | 1 | Dashboard charts for play and like counts; analytics integration |
| WBS-13.2 | M | 1 | Touches all pages (cross-page consistency); depends on every UI activity |
| WBS-14.1 | S | 0.5 | Framework comparison and one project setup; time-boxed decision |
| WBS-14.2 | L | 2 | Multiple mobile screens (auth, browse, player, library, profile, social and Studio) against mocks |
| WBS-14.3 | M | 1 | Service-layer field/ID mapping and device/emulator integration against deployed REST |
| WBS-14.4 | L | 2 | Multiple room/social screens integrating REST/WebSocket, history and settings |
| WBS-14.5 | M | 1 | Mobile streaming, range prefetch, data saver and WebRTC development build/device tests |
| WBS-15.1 | S | 0.5 | One test plan document with test cases per module |
| WBS-15.2 | L | 2 | Level-of-effort: ~0.33 man-weeks for each of six members |
| WBS-15.3 | M | 1 | End-to-end scenarios across all modules plus final coverage report |
| WBS-16.1 | T | 0.25 | Deployment automated by CI, release is mostly verification |
| WBS-16.2 | S | 0.5 | Level-of-effort shared by all members (demo script, data, slides) |
| WBS-17.1 | M | 1 | Level-of-effort: ~0.1 FTE over 10 weeks |
| WBS-17.2 | M | 1 | Requirements reports, customer notes and v4 FR-49–FR-67 reconciliation |
| WBS-17.3 | M | 1 | Design report coordination and review (~0.33 FTE over 3 weeks) |
| WBS-17.4 | S | 0.5 | Level-of-effort shared by all module owners |
| WBS-18.1 *(optional)* | M | 1 | Optional, time-boxed evaluation and prototype; excluded from core totals |
| **Total** | – | **48.75** | Core scope only; optional WBS-18.1 excluded |

**Estimation method:**  
The effort conversion and AI adjustment remain the assumptions of the original plan. The v4 WBS sizes give **48.75 man-weeks** of nominal work content, compared with the 32.25 reported in the earlier repository document. Using the original planning factor of 0.55 gives **26.81 human-weeks**. This factor is an estimation assumption, not measured AI usage or achieved productivity. Available capacity is 6 members × 10 weeks × 0.3–0.4 FTE = 18–24 human-weeks. The revised scope exceeds this range by approximately 2.81 human-weeks even at the upper bound; the 11.12 checkpoint, scope cuts and workload redistribution are therefore necessary if capacity is insufficient.

**Effort versus duration:** Nominal effort is computed from size. FTE allocations in Section 4.2 are the v4 planned allocation levels; calendar durations are taken from the weekly schedule. Because parallel work, catch-up, and fixed release milestones affect actual allocations, the size-based estimates should not be treated as exact FTE × scheduled-duration totals.

---

## 4\. Resources

### 4.1 Team Structure and Member Roles

| Member | ID | Student ID | Role(s) | Main responsibilities |
| :---- | :---- | :---- | :---- | :---- |
| Şevval Tüfekçi | A | 150230079 | Product Owner, Project Manager, Catalogue & Media Developer | Project planning, weekly meetings, risk tracking; song/album catalogue, metadata, media upload and storage, search/listing and streaming APIs; homepage, catalogue/search pages and music-player UI |
| Lara Doğan  | B | 150250706 | DevOps & Integration Lead | Repository, branch strategy and protection, Azure cloud services, CI/CD, deployment, releases, GitHub Projects; shared frontend foundation (layout, routing); technical integration, playlist/room access/invite/request UIs and API conventions |
| Sudenaz Hasret  | C | 150230072 | Requirements Lead, Auth & Profiles Developer | Requirements specification/analysis, customer meeting notes and request tracking, documentation review; authentication, RBAC, user/musician profiles, account deletion and settings, admin and copyright management, song request API |
| M. Kağan Temur   | D | 150230093 | Real-time Developer, Test Coordinator | WebSocket communication, listening rooms, presence and chat, room/chat UI, WebRTC synchronization; test specification, test-first coordination, coverage tracking, room access, moderation/whispers and mobile media-server support |
| Efe Arda Demir  | E | 150240078 | Analytics & Frontend Developer | Listening-event collection, analytics APIs and metrics, musician dashboard and charts, statistical analysis, shared frontend UI work, playlist/discovery APIs, recovery and recommendations; optional AI evaluation |
| Ahmet Taha Angın   | F | 150230034 | Documentation Coordinator, Mobile & Frontend Developer | Documentation coordination and Design Specification review; native mobile app (including rooms, social screens and audio); Follow API/UI, discovery/live status UI, shared frontend UI work; statistical analysis support; optional AI evaluation (privacy, limitations, risks) |

All members own the implementation, tests and documentation of their assigned modules.

### 4.2 Member-to-Activity Assignment

Allocation = planned average FTE of that member during an activity. V4 reports 2.975 additional FTE relative to v3.9: 2.25 in new activities and 0.725 in widened ones. F takes the largest share of the increase (1.0 FTE). The table below preserves the v4 allocations and change markers.

| WBS activity ID | Assigned member | Responsibility | Allocation to activity (FTE) | v4 |
| :---- | :---- | :---- | :---- | :---- |
| WBS-1.1 | B | Set up repo, protection rules, project board | 0.5 | – |
| WBS-1.2 | B | Build CI pipeline | 0.25 | – |
| WBS-1.3 | B | Provision Azure services | 0.25 | – |
| WBS-1.4 | A | Catalogue/media models, Django skeleton | 0.125 | – |
| WBS-1.4 | C | User/role models | 0.25 | – |
| WBS-1.4 | E | ListeningEvent model | 0.125 | – |
| WBS-1.5 | B | Layout, routing, API client | 0.25 | – |
| WBS-1.6 | B | Error format, stable error codes, API conventions doc | 0.125 | **New** |
| WBS-2.1 | C | Auth endpoints and tests; user in mobile token response, e-mail login | 0.5 | **Changed** |
| WBS-2.2 | C | Login/registration pages | 0.25 | – |
| WBS-3.1 | C | Roles and permissions | 0.5 | – |
| WBS-3.2 | C | Admin user management | 0.5 | – |
| WBS-3.3 | C | Copyright reports, takedown and report form | 0.5 | – |
| WBS-4.1 | C | Profile endpoints (role-specific profile content) | 0.5 | **Changed** |
| WBS-4.2 | C | Profile pages | 0.5 | – |
| WBS-4.3 | F | Follow API, friends list and user search | 0.5 | **Changed** |
| WBS-4.4 | F | Follow UI | 0.5 | – |
| WBS-4.5 | C | Account deletion endpoint and data cleanup | 0.25 | **New** |
| WBS-4.6 | C | User settings API | 0.125 | **New** |
| WBS-5.1 | A | Catalogue API | 0.5 | – |
| WBS-5.2 | A | Like model, like/unlike endpoints, liked-songs list | 0.25 | – |
| WBS-5.3 | A | Library endpoint | 0.125 | **New** |
| WBS-6.1 | A | Upload and Azure storage | 0.5 | – |
| WBS-7.1 | A | Search/listing API and combined search | 0.375 | **Changed** |
| WBS-7.2 | A | Homepage/catalogue/search pages (lead) | 0.25 | – |
| WBS-7.2 | E | Page implementation support | 0.25 | – |
| WBS-7.3 | E | Recently played and trending endpoints, browse feed, listening history | 0.5 | **Changed** |
| WBS-7.4 | A | Heart button and Liked Songs page | 0.25 | – |
| WBS-7.5 | F | Homepage "Recently played" and "Trending" sections | 0.25 | – |
| WBS-7.6 | E | Up-next recommendations endpoint | 0.25 | **New** |
| WBS-8.1 | A | Streaming API, stream URL refresh, batch song lookup | 0.625 | **Changed** |
| WBS-8.2 | A | Player UI design and review (lead) | 0.125 | – |
| WBS-8.2 | B | Player implementation and integration with frontend foundation | 0.375 | – |
| WBS-8.3 | E | Playlist API | 0.5 | – |
| WBS-8.4 | B | Playlist UI and player-queue integration | 0.5 | – |
| WBS-9.1 | D | Room API | 0.5 | – |
| WBS-9.2 | D | Room UI (lead) | 0.125 | – |
| WBS-9.2 | E | Room UI implementation support | 0.25 | – |
| WBS-9.2 | B | Room UI integration with frontend foundation | 0.125 | – |
| WBS-9.3 | D | Room capacity, invite-only private rooms, join requests and room search API | 0.5 | **Changed** |
| WBS-9.4 | B | Room access UI (auto-approve, join requests) | 0.25 | **Changed** |
| WBS-9.5 | B | Invite token API and copy-link button (extends WBS-9.3/9.4) | 0.25 | – |
| WBS-9.6 | C | Song request approval API and WebSocket events (D reviews) | 0.25 | **Changed** |
| WBS-9.7 | B | Request button and host approval panel in the room UI | 0.25 | **Changed** |
| WBS-10.1 | D | WebSocket consumers and presence (envelope, ping, snapshot) | 0.375 | **Changed** |
| WBS-10.1 | B | WebSocket server (ASGI) deployment configuration on Azure | 0.125 | – |
| WBS-10.2 | D | Chat backend and UI | 0.5 | – |
| WBS-10.3 | D | Now-playing status and live room data API (friends only) | 0.25 | **Changed** |
| WBS-10.4 | F | "Live now" room list, profile status, friends menu and hide toggle | 0.25 | **Changed** |
| WBS-10.5 | D | Kick, ban and whispers over WebSocket | 0.25 | **New** |
| WBS-11.1 | D | WebRTC spike | 0.5 | – |
| WBS-11.2 | D | Synchronization logic (lead) | 1.0 | – |
| WBS-11.2 | A | Integration with streaming/player | 0.5 | – |
| WBS-11.2 | B | WebRTC deployment configuration (STUN/TURN) | 0.5 | – |
| WBS-12.1 | E | Event collection | 0.5 | – |
| WBS-12.2 | E | Analytics API and metrics (incl. like counts and Studio metrics) | 0.625 | **Changed** |
| WBS-12.3 | E | Recovery log, offline event buffer and resume prompt | 0.5 | – |
| WBS-13.1 | E | Dashboard and charts (incl. like counts) | 0.5 | – |
| WBS-13.2 | E | UI integration and polish | 0.5 | – |
| WBS-13.2 | F | UI integration and polish | 0.5 | – |
| WBS-14.1 | F | Mobile framework selection | 0.5 | – |
| WBS-14.2 | F | Mobile core screens | 0.5 | – |
| WBS-14.3 | F | Mobile API integration and testing | 0.5 | – |
| WBS-14.4 | F | Mobile rooms and social screens | 0.625 | **New** |
| WBS-14.5 | F | Mobile audio playback, prefetch and room WebRTC client | 0.375 | **New** |
| WBS-14.5 | D | Media-server support for mobile clients (review) | 0.125 | **New** |
| WBS-15.1 | D | Test specification | 0.5 | – |
| WBS-15.2 | A, B, C, D, E, F | Tests for own modules (\~0.33 man-weeks each) | \~0.05 each | – |
| WBS-15.3 | D | System test scenarios, coverage report | 0.8 | – |
| WBS-15.3 | B | Staging environment and regression runs | 0.8 | – |
| WBS-16.1 | B | Release and production deployment | 0.6 | – |
| WBS-16.2 | A, B, C, D, E, F | Demo script and presentation (A coordinates) | \~0.15 each | – |
| WBS-17.1 | A | Meetings, board, risk tracking | 0.1 | – |
| WBS-17.2 | C | Requirements reports, customer notes, v4 requirement changes | 0.3 | **Changed** |
| WBS-17.3 | F | Design report coordination and review | 0.33 | – |
| WBS-17.4 | A, B, C, D, E, F | Module documentation (F reviews consistency) | \~0.04 each | – |
| WBS-18.1 *(optional)* | E, F | AI evaluation and prototype | 0.5 each (only if approved) | – |

### 4.3 Workload Distribution per Member

V4 supplies sizes and allocation levels, but not an updated per-member work-content total. For this reconciliation, each activity's nominal effort (Section 3) is distributed among its assigned member(s) in proportion to the FTE values in Section 4.2. Activities with equal team-wide allocation are split equally; the resulting member totals add up to the core WBS estimate (subject to display rounding). This is a workload estimate, not actual logged hours or a literal sum of FTE × calendar duration. The original 0.55 AI planning factor is retained.

| Member | Lead activities | Support / shared activities | Work content (man-weeks) | Share of total | Human effort (× 0.55) |
| :---- | :---- | :---- | :---- | :---- | :---- |
| A – Şevval Tüfekçi | WBS-5.1, WBS-5.2, WBS-5.3, WBS-6.1, WBS-7.1, WBS-7.2, WBS-7.4, WBS-8.1, WBS-8.2, WBS-17.1 | WBS-1.4, WBS-11.2, WBS-15.2, WBS-16.2, WBS-17.4 | 7.50 | 15.4% | 4.12 |
| B – Lara Doğan | WBS-1.1, WBS-1.2, WBS-1.3, WBS-1.5, WBS-1.6, WBS-8.4, WBS-9.4, WBS-9.5, WBS-9.7, WBS-16.1 | WBS-8.2, WBS-9.2, WBS-10.1, WBS-11.2, WBS-15.2, WBS-15.3, WBS-16.2, WBS-17.4 | 7.50 | 15.4% | 4.12 |
| C – Sudenaz Hasret | WBS-2.1, WBS-2.2, WBS-3.1, WBS-3.2, WBS-3.3, WBS-4.1, WBS-4.2, WBS-4.5, WBS-4.6, WBS-9.6, WBS-17.2 | WBS-1.4, WBS-15.2, WBS-16.2, WBS-17.4 | 7.75 | 15.9% | 4.26 |
| D – M. Kağan Temur | WBS-9.1, WBS-9.2, WBS-9.3, WBS-10.1, WBS-10.2, WBS-10.3, WBS-10.5, WBS-11.1, WBS-11.2, WBS-15.1 | WBS-14.5, WBS-15.2, WBS-15.3, WBS-16.2, WBS-17.4 | 7.75 | 15.9% | 4.26 |
| E – Efe Arda Demir | WBS-7.3, WBS-7.6, WBS-8.3, WBS-12.1, WBS-12.2, WBS-12.3, WBS-13.1, WBS-13.2 | WBS-1.4, WBS-7.2, WBS-9.2, WBS-15.2, WBS-16.2, WBS-17.4 | 8.25 | 16.9% | 4.54 |
| F – Ahmet Taha Angın | WBS-4.3, WBS-4.4, WBS-7.5, WBS-10.4, WBS-14.1, WBS-14.2, WBS-14.3, WBS-14.4, WBS-14.5, WBS-17.3 | WBS-13.2, WBS-15.2, WBS-16.2, WBS-17.4 | 10.00 | 20.5% | 5.50 |
| **Total** |  |  | **48.75** | **100%** | **26.81** |

**Balance check:** The v4 nominal workload exceeds the original 18–24 human-week capacity using the assumed factor. In particular, F is assigned a dense schedule in weeks 9–10 (WBS-13.2, 14.3, 10.4, 14.5 and 14.4 in week 9). Review redistribution of F's WBS-13.2 allocation to B or E, and E's recommendation work (WBS-7.6), at the checkpoint. No reassignment is assumed until the team agrees; see Open Decisions.

**Availability or allocation constraints:**

- All members are part-time students (\~0.3-0.4 FTE average) with other courses and exams.  
- Course report deadlines (02.11, 23.11, 07.12, 21.12) reduce coding time in those weeks, documentation activities are scheduled to run alongside development.  
- Azure usage is limited to student/free credits.

---

## 5\. Schedule

### 5.1 PERT Chart — Activity Sequence

Dependency view reconciled to the v4 weekly assignment plan. Durations are planned calendar windows (w = weeks, d = days), not size-based effort. Solid arrows show core prerequisites; dashed arrows show final integration/acceptance dependencies where implementation can overlap or start against mocks. Continuous level-of-effort work (WBS-15.2, 17.1–17.4) is not shown. The original core release-driving chain is highlighted in red.

```mermaid
flowchart LR
    START((Start<br/>19.10))
    FINISH((Finish<br/>28.12))
    W11["WBS-1.1<br/>Repo & branching<br/>1w"]
    W12["WBS-1.2<br/>CI pipeline<br/>2w"]
    W13["WBS-1.3<br/>Azure provisioning<br/>2w"]
    W14["WBS-1.4<br/>Backend & data model<br/>2w"]
    W15["WBS-1.5<br/>Frontend foundation<br/>2w"]
    W16["WBS-1.6<br/>Stable errors & API conventions<br/>1w"]
    W21["WBS-2.1<br/>Auth API<br/>2w"]
    W22["WBS-2.2<br/>Auth UI<br/>2w"]
    W31["WBS-3.1<br/>RBAC<br/>1w"]
    W32["WBS-3.2<br/>Admin user management<br/>1w"]
    W33["WBS-3.3<br/>Copyright report & takedown<br/>2w"]
    W41["WBS-4.1<br/>Profile API<br/>1w"]
    W42["WBS-4.2<br/>Profile UI<br/>1w"]
    W43["WBS-4.3<br/>Follow API & friends (catch-up)<br/>week 7"]
    W44["WBS-4.4<br/>Follow UI<br/>1w"]
    W45["WBS-4.5<br/>Account deletion<br/>1w"]
    W46["WBS-4.6<br/>Settings API<br/>1w"]
    W51["WBS-5.1<br/>Catalogue API<br/>2w"]
    W52["WBS-5.2<br/>Like API<br/>1w"]
    W53["WBS-5.3<br/>Library API<br/>1w"]
    W61["WBS-6.1<br/>Media upload & storage<br/>2w"]
    W71["WBS-7.1<br/>Search & combined search API<br/>3w"]
    W72["WBS-7.2<br/>Catalogue pages<br/>2w"]
    W73["WBS-7.3<br/>Discovery API & history<br/>1w"]
    W74["WBS-7.4<br/>Likes UI<br/>1w"]
    W75["WBS-7.5<br/>Discovery UI<br/>1w"]
    W76["WBS-7.6<br/>Up-next recommendations<br/>1w"]
    W81["WBS-8.1<br/>Streaming & URL refresh<br/>1w"]
    W82["WBS-8.2<br/>Player UI<br/>2w"]
    W83["WBS-8.3<br/>Playlist API<br/>2w"]
    W84["WBS-8.4<br/>Playlist UI<br/>2w"]
    W91["WBS-9.1<br/>Room API<br/>1w"]
    W92["WBS-9.2<br/>Room UI<br/>2w"]
    W93["WBS-9.3<br/>Room access & join approval API<br/>weeks 5, 7"]
    W94["WBS-9.4<br/>Room access UI<br/>2w"]
    W95["WBS-9.5<br/>Invite links<br/>1w"]
    W96["WBS-9.6<br/>Song request approval API<br/>1w"]
    W97["WBS-9.7<br/>Song request approval UI<br/>1w"]
    W101["WBS-10.1<br/>WebSocket & presence<br/>2w"]
    W102["WBS-10.2<br/>Chat<br/>2w"]
    W103["WBS-10.3<br/>Live status API<br/>1w"]
    W104["WBS-10.4<br/>Live status UI<br/>1w"]
    W105["WBS-10.5<br/>Moderation & whispers<br/>1w"]
    W111["WBS-11.1<br/>WebRTC spike<br/>2w"]
    W112["WBS-11.2<br/>Synchronized WebRTC playback<br/>1w"]
    W121["WBS-12.1<br/>Event collection<br/>1w"]
    W122["WBS-12.2<br/>Analytics & Studio metrics<br/>weeks 5–6, 8"]
    W123["WBS-12.3<br/>Recovery & offline sync<br/>2w"]
    W131["WBS-13.1<br/>Dashboard UI<br/>2w"]
    W132["WBS-13.2<br/>UI integration<br/>1w"]
    W141["WBS-14.1<br/>Mobile setup<br/>1w"]
    W142["WBS-14.2<br/>Mobile core screens<br/>4w"]
    W143["WBS-14.3<br/>Mobile API integration<br/>2w"]
    W144["WBS-14.4<br/>Mobile rooms & social screens<br/>weeks 9–10"]
    W145["WBS-14.5<br/>Mobile audio & WebRTC<br/>1w"]
    W151["WBS-15.1<br/>Test specification<br/>1w"]
    W153["WBS-15.3<br/>System & regression testing<br/>3d"]
    W161["WBS-16.1<br/>Release v1.0<br/>1d"]
    W162["WBS-16.2<br/>Demo & presentation<br/>25–28 Dec"]
    START --> W11
    START --> W13
    START --> W151
    W11 --> W12
    W11 --> W14
    W11 --> W15
    W11 --> W111
    W11 --> W141
    W14 --> W21
    W14 --> W51
    W14 --> W71
    W14 --> W91
    W14 --> W121
    W14 --> W83
    W14 -.-> W16
    W15 -.-> W22
    W15 -.-> W42
    W15 -.-> W72
    W15 -.-> W82
    W15 -.-> W84
    W15 -.-> W92
    W21 -.-> W31
    W21 -.-> W22
    W31 -.-> W32
    W31 -.-> W33
    W31 -.-> W41
    W31 -.-> W43
    W31 -.-> W45
    W31 -.-> W46
    W41 -.-> W42
    W43 -.-> W44
    W43 -.-> W103
    W43 -.-> W53
    W51 --> W61
    W13 --> W61
    W51 -.-> W52
    W51 -.-> W71
    W51 -.-> W83
    W61 --> W81
    W71 -.-> W72
    W52 -.-> W73
    W52 -.-> W74
    W52 -.-> W53
    W73 -.-> W75
    W73 -.-> W76
    W83 -.-> W84
    W83 -.-> W53
    W81 -.-> W82
    W81 --> W112
    W91 --> W101
    W91 --> W93
    W93 -.-> W94
    W93 -.-> W95
    W91 -.-> W92
    W101 -.-> W92
    W101 -.-> W102
    W101 -.-> W96
    W101 -.-> W103
    W101 -.-> W105
    W94 -.-> W95
    W96 -.-> W97
    W46 -.-> W103
    W103 -.-> W104
    W101 --> W112
    W111 --> W112
    W121 -.-> W122
    W121 -.-> W73
    W121 -.-> W123
    W122 -.-> W131
    W131 -.-> W132
    W141 --> W142
    W142 -.-> W143
    W16 -.-> W143
    W21 -.-> W143
    W41 -.-> W143
    W71 -.-> W143
    W83 -.-> W143
    W143 -.-> W144
    W93 -.-> W144
    W102 -.-> W144
    W95 -.-> W144
    W97 -.-> W144
    W104 -.-> W144
    W73 -.-> W144
    W46 -.-> W144
    W53 -.-> W144
    W81 -.-> W145
    W112 -.-> W145
    W143 -.-> W145
    W123 -.-> W82
    W12 -.-> W153
    W16 -.-> W153
    W22 -.-> W153
    W32 -.-> W153
    W33 -.-> W153
    W42 -.-> W153
    W44 -.-> W153
    W45 -.-> W153
    W46 -.-> W153
    W53 -.-> W153
    W72 -.-> W153
    W74 -.-> W153
    W75 -.-> W153
    W76 -.-> W153
    W82 -.-> W153
    W84 -.-> W153
    W92 -.-> W153
    W94 -.-> W153
    W95 -.-> W153
    W97 -.-> W153
    W102 -.-> W153
    W104 -.-> W153
    W105 -.-> W153
    W112 --> W153
    W123 -.-> W153
    W132 -.-> W153
    W143 -.-> W153
    W144 -.-> W153
    W145 -.-> W153
    W151 -.-> W153
    W153 --> W161
    W161 --> W162
    W162 --> FINISH

    classDef critical fill:#ffe1e1,stroke:#d33,stroke-width:3px;
    class W11,W14,W51,W61,W81,W112,W153,W161,W162 critical;
```

**PERT notes:**

- Five workstreams run in parallel after foundation: authentication/profiles, catalogue/streaming, rooms/real-time, analytics/dashboard, and mobile. UI work can start with agreed contracts/mocks.
- WBS-11.2 remains the core WebRTC convergence point (streaming, WebSocket and the spike). WBS-14.5 adds the mobile audio acceptance dependency; the Go media-server integration and mobile client may be developed in parallel in week 9, but the room-audio test must pass before release.
- WBS-14.4 spans weeks 9 and 10, so retained room/social scope must be integrated into staging before release. If scope is cut at the 11.12 checkpoint, the corresponding acceptance gates are removed and the decision documented.
- Week 10 is the shared release gate: retained features and platform integrations feed WBS-15.3 staging/system tests, then WBS-16.1 production release, then WBS-16.2 demo/presentation.

### 5.2 Critical Path and Total Project Duration

**Core release-driving path (original dependency baseline, retained in v4):**  
`WBS-1.1 → WBS-1.4 → WBS-5.1 → WBS-6.1 → WBS-8.1 → WBS-11.2 → WBS-15.3 → WBS-16.1 → WBS-16.2`

| Critical-path activity ID | Planned window | Reason it is critical |
| :---- | :---- | :---- |
| WBS-1.1 | Week 1 | All development needs the repository and branch rules |
| WBS-1.4 | Weeks 2–3 | Every backend module builds on the shared data model |
| WBS-5.1 | Weeks 4–5 | Song/album entities are needed for media and streaming |
| WBS-6.1 | Weeks 6–7 | Tracks must be stored before streaming integration |
| WBS-8.1 | Week 8 | Room playback requires working media source and stream handling |
| WBS-11.2 | Week 9 | Both web and mobile room-audio acceptance depend on WebRTC integration |
| WBS-15.3 | 21–23 Dec | Staging integration and regression release gate |
| WBS-16.1 | 24 Dec | Tagged release and production verification by code freeze |
| WBS-16.2 | 25–28 Dec | Demo on 25.12; presentation on 28.12 |

**Total planned project schedule:** 10 weekly planning periods, from **2026-10-19** to **2026-12-28** (code freeze 24 December; demo 25 December).

**Critical-path explanation:** The highlighted chain preserves the original strict core dependencies and still drives the planned release window. V4 introduces additional near-critical or potentially critical mobile work: WBS-14.3 and WBS-14.5 end in week 9, while WBS-14.4 continues into week 10. The latter must be accepted in staging before production deployment if retained. Because the v4 PDF does not supply a revised CPM forward/backward pass, task-level start/finish times, or exact slack values, the chart is an updated dependency/target schedule rather than a mathematically verified zero-slack CPM. The team should review this chain and the added integration gates at weekly checkpoints, with the v4 cut order used if the core deadline is threatened.

### 5.3 Weekly Assignment Table

V4 weekly assignment plan. Weeks 1–6 reproduce the v3.9 baseline (including the original week 4 Follow API plan); week 7 explicitly schedules the catch-up. Bold items identify new or widened work in weeks 7–10. Continuous level-of-effort work is not repeated in every cell: WBS-17.1 project management (A, weeks 1–10), WBS-15.2 module tests (all, weeks 3–9) and WBS-17.4 module documentation (all, weeks 8–9).

| Week | Dates | A – Şevval | B – Lara | C – Sudenaz | D – Kağan | E – Efe Arda | F – Ahmet Taha |
| :---- | :---- | :---- | :---- | :---- | :---- | :---- | :---- |
| 1 | 19.10–25.10 | 17.1 Project kick-off & board | 1.1 Repo & branching; 1.3 Azure provisioning | 17.2 Requirement reports | 15.1 Test specification | – \* | – \* |
| 2 | 26.10–01.11 | 1.4 Catalogue models & Django skeleton | 1.2 CI pipeline; 1.3 Azure provisioning; 1.5 Frontend foundation | 1.4 User/role models; 17.2 Requirement reports | 11.1 WebRTC spike | 1.4 ListeningEvent model | – \* |
| 3 | 02.11–08.11 | 1.4 Catalogue models & Django skeleton | 1.2 CI pipeline; 1.5 Frontend foundation | 1.4 User/role models; 17.2 Requirement reports | 11.1 WebRTC spike | 1.4 ListeningEvent model | 14.1 Mobile setup |
| 4 | 09.11–15.11 | 5.1 Catalogue API | 15.2 Foundation tests & CI upkeep \* | 2.1 Auth API; 17.2 Requirement reports | 9.1 Room API | 12.1 Event collection; 8.3 Playlist API | 14.2 Mobile screens; 4.3 Follow API |
| 5 | 16.11–22.11 | 5.1 Catalogue API; 7.1 Search API | 10.1 WebSocket deployment config | 2.1 Auth API; 2.2 Auth UI; 17.2 Requirement reports | 10.1 WebSocket & presence; 9.3 Room access API | 12.2 Analytics API; 8.3 Playlist API | 14.2 Mobile screens; 17.3 Design spec |
| 6 | 23.11–29.11 | 6.1 Media upload & storage; 7.1 Search API; 5.2 Like API | 10.1 WebSocket deployment config; 8.4 Playlist UI | 2.2 Auth UI; 3.1 RBAC | 10.1 WebSocket & presence | 12.2 Analytics API (incl. like counts); 12.3 Recovery & offline sync | 14.2 Mobile screens; 17.3 Design spec |
| 7 | 30.11–06.12 | 6.1 Media upload & storage; 7.2 Catalogue pages; **7.1 Combined search** | 9.2 Room UI integration; 8.4 Playlist UI; **9.4 Room access UI**; **1.6 Error codes & conventions** | **4.1 Profile API**; 3.3 Copyright report & takedown; **17.2 v4 requirement changes** | 9.2 Room UI; 10.2 Chat; **10.3 Live status API (friends only)**; **9.3 Invite-only rooms & join requests** | 7.2 Catalogue pages; 9.2 Room UI; 12.3 Recovery & offline sync; **7.3 Discovery API (+ browse feed, history)** | **14.2 Mobile screens**; 17.3 Design spec; **4.3 Follow API + friends + user search (moved from week 4)** |
| 8 | 07.12–13.12 | 7.2 Catalogue pages; **8.1 Streaming API (+ URL refresh, batch lookup)**; 8.2 Player UI; 7.4 Likes UI | 8.2 Player UI; 9.2 Room UI integration; **9.4 Room access UI**; **9.5 Invite links** | 4.2 Profile UI; 3.3 Copyright report & takedown; **9.6 Song request approval API**; **4.5 Account deletion** | 9.2 Room UI; 10.2 Chat; **10.5 Kick, ban & whispers** | 7.2 Catalogue pages; 9.2 Room UI; 13.1 Dashboard UI; **12.2 Studio metrics** | **14.3 Mobile integration**; 4.4 Follow UI; 7.5 Discovery UI |
| 9 | 14.12–20.12 | 8.2 Player UI; 11.2 Synchronized playback; **5.3 Library API** | 8.2 Player UI; 11.2 STUN/TURN configuration; **9.7 Request approval UI** | 3.2 Admin user management; 15.2 Module tests; 17.4 Module documentation; **4.6 Settings API** | 11.2 Synchronized playback; **14.5 Media-server support for mobile** | 13.1 Dashboard UI (incl. like counts); 13.2 UI integration; **7.6 Recommendations** | 13.2 UI integration; **14.3 Mobile integration**; **10.4 Live status UI (+ friends menu)**; **14.5 Mobile audio & prefetch**; **14.4 Mobile rooms & social screens** |
| 10 | 21.12–28.12 | 16.2 Demo & presentation (coord.) | 15.3 Regression runs; 16.1 Release v1.0; 16.2 Demo | 16.2 Demo & presentation | 15.3 System testing; 16.2 Demo | 16.2 Demo & presentation | **14.4 Mobile rooms & social screens**; 16.2 Demo & presentation |

\* No feature activity is scheduled for this member in this week. The time goes to input for the Requirement Specification report (due 02.11, coordinated by C under WBS-17.2) and onboarding to the stack in weeks 1–2, and to foundation tests and CI upkeep for B in week 4; it also serves as buffer for risk R-08.

### 5.4 Gantt Chart — Project Timeline

The chart maps v4 weekly assignments to calendar windows. Disjoint baseline and catch-up work is shown as separate bars. Week 10 day-level dates align to the code freeze and demo calendar; the final mobile social-screen bar is targeted to end before the freeze. These are planned windows, not actual completion statuses.

```mermaid
gantt
    title Interlude Music App — Project Timeline v4
    dateFormat YYYY-MM-DD
    axisFormat %d %b

    section Milestones
    Requirement Spec Report       :milestone, m1, 2026-11-02, 0d
    Requirement Analysis Report   :milestone, m2, 2026-11-23, 0d
    Software Design Report        :milestone, m3, 2026-12-07, 0d
    Core scope & AI checkpoint    :milestone, m4, 2026-12-11, 0d
    Software Test Report          :milestone, m5, 2026-12-21, 0d
    Code freeze                   :milestone, m6, 2026-12-24, 0d
    Demo                          :milestone, m7, 2026-12-25, 0d
    Presentation                  :milestone, m8, 2026-12-28, 0d

    section Foundation (B, A, C, E)
    WBS-1.1 Repo & branching :crit, w11, 2026-10-19, 1w
    WBS-1.3 Azure provisioning :w13, 2026-10-19, 2w
    WBS-1.2 CI pipeline :w12, 2026-10-26, 2w
    WBS-1.4 Backend & data model :crit, w14, 2026-10-26, 2w
    WBS-1.5 Frontend foundation :w15, 2026-10-26, 2w
    WBS-1.6 Stable errors & API conventions :w16, 2026-11-30, 1w

    section Auth, profiles & social (C, F)
    WBS-2.1 Auth API :w21, 2026-11-09, 2w
    WBS-2.2 Auth UI :w22, 2026-11-16, 2w
    WBS-3.1 RBAC :w31, 2026-11-23, 1w
    WBS-4.1 Profile API :w41, 2026-11-30, 1w
    WBS-4.2 Profile UI :w42, 2026-12-07, 1w
    WBS-4.3 Follow API & friends (catch-up) :w43, 2026-11-30, 1w
    WBS-4.4 Follow UI :w44, 2026-12-07, 1w
    WBS-3.3 Copyright report & takedown :w33, 2026-11-30, 2w
    WBS-4.5 Account deletion :w45, 2026-12-07, 1w
    WBS-3.2 Admin user management :w32, 2026-12-14, 1w
    WBS-4.6 Settings API :w46, 2026-12-14, 1w

    section Catalogue, discovery & player (A, B, E, F)
    WBS-5.1 Catalogue API :crit, w51, 2026-11-09, 2w
    WBS-7.1 Search & combined search API :w71, 2026-11-16, 3w
    WBS-6.1 Media upload & storage :crit, w61, 2026-11-23, 2w
    WBS-5.2 Like API :w52, 2026-11-23, 1w
    WBS-7.2 Catalogue pages :w72, 2026-11-30, 2w
    WBS-7.3 Discovery API & history :w73, 2026-11-30, 1w
    WBS-7.4 Likes UI :w74, 2026-12-07, 1w
    WBS-7.5 Discovery UI :w75, 2026-12-07, 1w
    WBS-7.6 Up-next recommendations :w76, 2026-12-14, 1w
    WBS-5.3 Library API :w53, 2026-12-14, 1w
    WBS-8.1 Streaming & URL refresh :crit, w81, 2026-12-07, 1w
    WBS-8.2 Player UI :w82, 2026-12-07, 2w
    WBS-8.3 Playlist API :w83, 2026-11-09, 2w
    WBS-8.4 Playlist UI :w84, 2026-11-23, 2w

    section Rooms & real-time (D, B, C, F, A)
    WBS-11.1 WebRTC spike :w111, 2026-10-26, 2w
    WBS-9.1 Room API :w91, 2026-11-09, 1w
    WBS-10.1 WebSocket & presence :w101, 2026-11-16, 2w
    WBS-9.3 Room access & join approval API (part 1) :w93_1, 2026-11-16, 1w
    WBS-9.3 Room access & join approval API (part 2) :w93_2, 2026-11-30, 1w
    WBS-10.2 Chat :w102, 2026-11-30, 2w
    WBS-9.2 Room UI :w92, 2026-11-30, 2w
    WBS-9.4 Room access UI :w94, 2026-11-30, 2w
    WBS-9.5 Invite links :w95, 2026-12-07, 1w
    WBS-9.6 Song request approval API :w96, 2026-12-07, 1w
    WBS-9.7 Song request approval UI :w97, 2026-12-14, 1w
    WBS-10.3 Live status API :w103, 2026-11-30, 1w
    WBS-10.4 Live status UI :w104, 2026-12-14, 1w
    WBS-10.5 Moderation & whispers :w105, 2026-12-07, 1w
    WBS-11.2 Synchronized WebRTC playback :crit, w112, 2026-12-14, 1w

    section Analytics & dashboard (E, F)
    WBS-12.1 Event collection :w121, 2026-11-09, 1w
    WBS-12.2 Analytics & Studio metrics (part 1) :w122_1, 2026-11-16, 2w
    WBS-12.2 Analytics & Studio metrics (part 2) :w122_2, 2026-12-07, 1w
    WBS-12.3 Recovery & offline sync :w123, 2026-11-23, 2w
    WBS-13.1 Dashboard UI :w131, 2026-12-07, 2w
    WBS-13.2 UI integration :w132, 2026-12-14, 1w

    section Mobile (F, D)
    WBS-14.1 Mobile setup :w141, 2026-11-02, 1w
    WBS-14.2 Mobile core screens :w142, 2026-11-09, 4w
    WBS-14.3 Mobile API integration :w143, 2026-12-07, 2w
    WBS-14.4 Mobile rooms & social screens :w144, 2026-12-14, 2026-12-24
    WBS-14.5 Mobile audio & WebRTC :w145, 2026-12-14, 1w

    section Testing & release (D, B, all)
    WBS-15.1 Test specification :w151, 2026-10-19, 1w
    WBS-15.2 Module tests :w152, 2026-11-02, 7w
    WBS-15.3 System & regression testing :crit, w153, 2026-12-21, 3d
    WBS-16.1 Release v1.0 :crit, w161, 2026-12-24, 1d
    WBS-16.2 Demo & presentation :crit, w162, 2026-12-25, 4d

    section Documentation & PM
    WBS-17.1 Project management :w171, 2026-10-19, 2026-12-29
    WBS-17.2 Requirements reports (part 1) :w172_1, 2026-10-19, 5w
    WBS-17.2 Requirements reports (part 2) :w172_2, 2026-11-30, 1w
    WBS-17.3 Design spec & review :w173, 2026-11-16, 3w
    WBS-17.4 Module documentation :w174, 2026-12-07, 2w
```

**Schedule consistency check:**

- Every core activity in Sections 2, 3 and 4.2 appears in the Gantt chart; optional WBS-18.1 is excluded.
- WBS-4.3 is shown in week 7 rather than its original week 4 slot. The week 4 entry in the weekly table records the original plan.
- The red `crit` bars match the core release-driving chain in Section 5.2; integration dependencies may overlap against mocks or agreed contracts, but acceptance precedes release.
- Course report milestones align with requirements, design and testing work. WBS-17.2 includes the week 7 v4 requirements revision.
- Week 10 mobile social work (WBS-14.4) must finish and pass retained acceptance tests before code freeze/release; otherwise apply the documented checkpoint cut order.
- Optional WBS-18.1 is only scheduled if the 11.12 checkpoint confirms all retained core work is on track.

---

## 6\. Risks

### 6.1 Risk Impact / Probability Chart

| Risk ID | Risk description | Probability (1–5) | Impact (1–5) | Risk score (P × I) | Affected WBS activity ID(s) |
| :---- | :---- | :---- | :---- | :---- | :---- |
| R-01 | Scope creep from the optional AI feature or extra features | 2 | 2 | 4 | WBS-18.1, WBS-17.1 |
| R-02 | Copyrighted music accidentally uploaded or used in the demo | 2 | 3 | 6 | WBS-6.1, WBS-16.2 |
| R-03 | Azure credits exhausted or service limits block deployment/storage | 2 | 4 | 8 | WBS-1.3, WBS-6.1, WBS-16.1 |
| R-04 | Security weaknesses in authentication, permissions or uploads | 2 | 4 | 8 | WBS-2.1, WBS-3.1, WBS-6.1 |
| R-05 | Learning curve of the mobile framework delays the mobile app | 3 | 3 | 9 | WBS-14.1–14.5 |
| R-06 | Defects or inconsistent quality in AI-generated code | 3 | 3 | 9 | All development activities, WBS-15.2 |
| R-07 | Test coverage target (≥ 70%) not reached | 3 | 3 | 9 | WBS-15.1, WBS-15.2, WBS-15.3 |
| R-08 | Team member unavailable (illness, exams, other courses) | 3 | 4 | 12 | All activities |
| R-09 | Late integration problems between modules or with deployment | 3 | 4 | 12 | WBS-1.2, WBS-15.3, WBS-16.1 |
| R-10 | WebRTC synchronized playback harder than expected | 4 | 4 | 16 | WBS-11.1, WBS-11.2, WBS-14.5 |

| Impact ↓ / Probability → | 1 (Very low) | 2 (Low) | 3 (Medium) | 4 (High) | 5 (Very high) |
| :---- | :---- | :---- | :---- | :---- | :---- |
| **1 (Very low)** | \- | \- | \- | \- | \- |
| **2 (Low)** | \- | R-01 | \- | \- | \- |
| **3 (Medium)** | \- | R-02 | R-05, R-06, R-07 | \- | \- |
| **4 (High)** | \- | R-03, R-04 | R-08, R-09 | R-10 | \- |
| **5 (Very high)** | \- | \- | \- | \- | \- |

### 6.2 Risk Mitigation / Aversion Plan

| Risk ID | Related WBS activity ID(s) | Mitigation / avoidance strategy | Responsible member | Contingency if risk occurs |
| :---- | :---- | :---- | :---- | :---- |
| R-01 | WBS-18.1, WBS-17.1 | Optional AI work only starts after a go/no-go decision on 11.12; new requests go through the GitHub Projects backlog and are prioritized by the Product Owner | A | Drop AI work and apply the v4 checkpoint cut order if core scope is behind; document the decisions |
| R-02 | WBS-6.1, WBS-16.2 | Use only royalty-free, self-produced or licensed audio; upload terms require musicians to confirm rights; curated demo dataset | E | Remove the content immediately and replace with royalty-free tracks |
| R-03 | WBS-1.3, WBS-6.1, WBS-16.1 | Use free/low tiers, set Azure budget alerts, keep media files small, shut down unused resources | B | Run the demo on a local or alternative environment agreed with the instructor; reduce storage to a small demo set |
| R-04 | WBS-2.1, WBS-3.1, WBS-6.1 | Rely on Django's built-in auth and hashing, permission tests for every protected endpoint, upload validation, secrets in environment variables | C | Fix and add regression tests; temporarily disable the affected feature until fixed |
| R-05 | WBS-14.1–14.5 | Pick a framework close to the team's React/TS skills; limit the app to selected core features, reuse existing APIs, AI-assisted development | F | Prioritize mobile core integration and audio; cut WBS-14.4 in the stated order if necessary; review workload redistribution |
| R-06 | All development, WBS-15.2 | Every PR reviewed by another member; tests required for merged code; CI linting; authors must understand and explain AI-generated code | B | Revert the faulty change and rewrite the affected part manually |
| R-07 | WBS-15.1–15.3 | Test-first plan, coverage reported on every PR, weekly coverage review by D | D | Dedicate part of 14.12-18.12 to writing missing tests for the least-covered modules |
| R-08 | All activities | Every module has a designated backup, code and documentation kept in the repo; weekly progress tracking | A | Reassign activities to backups, review F and E workload, and use the v4 cut order for lower-priority scope |
| R-09 | WBS-1.2, WBS-15.3, WBS-16.1 | Agree API contracts early, merge small PRs often, continuous deployment to staging, integration tests in CI | B | Hold an integration sprint in week 9, freeze new features until integration is fixed |
| R-10 | WBS-11.1, WBS-11.2, WBS-14.5 | Early WebRTC spike (26.10–06.11) with a documented decision; D, A and B jointly own integration | D | Prioritize Go WebRTC and mobile audio troubleshooting; reduce retained room scope if needed. Any alternative synchronization architecture requires a documented ADR/contract change, not an implicit switch to WebSocket playback-position sync. |



---

## 7. Open Decisions (v4)

The following decisions were open at the time of the 28 November v4 revision. They remain recorded as open in this plan unless the team documents a subsequent resolution.

| Decision | Options / question |
| :---- | :---- |
| F's workload, weeks 9–10 | Should F's 0.5 share of WBS-13.2 move to B or E? F has five activities in week 9, including the new large WBS-14.4. |
| Play-count rule (WBS-12.2) | Count a play when the play event arrives (merged implementation), or only after 30 seconds or completion (contract proposal)? |
| Recommendations owner (WBS-7.6) | E is full in week 9. Retain E, move the work to A, or cut it and fall back to trending? |
| Saved albums | The contract's Library includes saved albums, but no requirement or model covers them. Add them or drop them from the Library screen? |
| Host disconnect | The existing implementation passes host to the earliest joiner; the contract ends the room when the host leaves. Which rule applies? |
| Friends and private rooms | Can a friend join a friend's private room without an invite? |
| Recovery state (WBS-12.3) | Retain the server-side playback-state endpoint in `feature/playback-recovery`, or store state on the device only as proposed in the contract? |

**Source:** Interlude Project Plan v4, 28 November 2026, reconciled with the repository's ProjectPlan.md. The WBS, allocations, weekly plan and open decisions follow the v4 source. The linked sections (scope, estimates, member workload, PERT/Gantt and risk references) are reconciled from the earlier repository plan; day-level week 10 scheduling reflects the updated code-freeze/demo calendar.
