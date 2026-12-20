# Software Engineering — Design Specification

## Cover Page

| Field | Details |
| --- | --- |
| **Course** | BLG 411E Software Engineering |
| **Report name** | Design Specification |
| **Project title** | Interlude Music App |
| **Group name / number** | Nova |
| **Group members** | Şevval Tüfekçi — 150230079; Lara Doğan — 150250706; Sudenaz Hasret — 150230072; M. Kağan Temur — 150230093; Efe Arda Demir — 150240078; Ahmet Taha Angın — 150230034 |
| **Instructor** | Ayşe Tosun Kühn |
| **Submission date** | 2026-12-21 |
| **Document version** | 1.1 (release v1.0) |

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
| --- | --- | --- | --- | --- | --- |
| 0.1 | 2026-12-05 | Group Nova | All | Added | Initial design |
| 0.2 | 2026-12-15 | Group Nova | 2, 3.1, 3.2 | Updated | Media/TURN, co-hosts, approval, whispers |
| 1.0 | 2026-12-19 | Group Nova | All | Updated | Course template; development baseline 19 Dec |
| 1.1 | 2026-12-20 | Group Nova | 1–3 | Updated | Review corrections, deployment details and theme-compatible diagrams |

---

## 1. Introduction

Interlude supports discovery, solo/room playback, publishing and analytics. Release v1.0 maps to Requirements v4.0 and Project Plan. FR-44/UC-19 was not approved. Baseline: development, 19 Dec; SHA unverified.

| Topic | Requirements Specification | Design |
| --- | --- | --- |
| Private rooms (FR-50/51) | Password | Invite link; optional host approval |
| Song requests (FR-58/UC-24) | Votes | Host/co-host approval |
| Listening status (FR-59) | Followers | Mutual friends |
| Recovery log (FR-53) | System | Device |
| Chat history (FR-31) | Last hour | Last 50 messages in snapshot |
| Rights confirmation (FR-18) | Before upload | Before publishing |

Verify approval and requirement alignment. Co-hosts control music but cannot remove participants.

**Requirement compliance and known limitations:**

| Requirement | Status | Remaining gap |
| --- | --- | --- |
| FR-07 | Partial | Access JWT valid up to 15 min after logout |
| FR-14 | Partial | Genres on songs only |
| FR-35 | Partial | No web room listening events; room membership unchecked |
| FR-60 | Partial | Room list count refreshes on reload |
| FR-64 | Partial | Web prefetch absent |
| NFR-02 | Partial | Guest catalogue/search accessible |
| FR-44 / UC-19 | Out of scope | Not approved |

Reported 21–26 ms drift and chat target (<300 ms) need test setup, samples, method and report. No new tests or code changes.

---

## 2. System Architecture

### 2.1 System Architecture Diagram

- **Internal components:** Web, mobile, backend, media server, TURN relay, PostgreSQL.
- **External components:** Azure Blob Storage (UT-08), GitHub Actions (UT-07).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/a.png">
  <source media="(prefers-color-scheme: light)" srcset="d/a.png">
  <img alt="System architecture" src="d/a.png">
</picture>

#### Internal Components

| Component | Technology | Role |
| --- | --- | --- |
| Web client | React, TypeScript | Pages, player, rooms |
| Mobile client | React Native, Expo | Core screens, player, rooms |
| Backend | Django REST Framework, Channels | Rules, data, authorization |
| Media server | Go, Pion WebRTC, FFmpeg | One Opus stream per room |
| TURN relay | Coturn, shared-secret credentials | Relay fallback; 1 h credentials |
| PostgreSQL | PostgreSQL 16 on VM | Application data |

#### External Components

| Component | Use |
| --- | --- |
| Azure Blob Storage (UT-08) | Private audio, covers, avatars; signed URLs |
| GitHub Actions (UT-07) | App checks/tests and web build; no Go job |

**System architecture notes:** Clients use REST and room WebSockets. The backend alone writes PostgreSQL on a private Azure network. Solo clients read Blob audio directly; the media server encodes room audio once. Nginx shares the web/API origin.

#### Deployment Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c.png">
  <img alt="Azure deployment architecture" src="d/c.png">
</picture>

Container Apps hosts web/API; media/TURN use a VM for inbound UDP. ACR, managed identities, VNet and NSG support deployment. Verify resource inventory and release configuration.

**Architectural decisions and constraints:**

| ID | Decision | Requirement addressed |
| --- | --- | --- |
| AD-01 | Modular monolith; shared transactions | NFR-13 |
| AD-02 | Central WebRTC media; independent of host | FR-32/33, NFR-08 |
| AD-03 | Signed URLs/ranges; bypass backend audio | FR-23, NFR-04/09 |
| AD-04 | REST join, WS actions, shared services | FR-08/09 |
| AD-05 | Backend-only 30 s control token | FR-34 |
| AD-06 | Web session; mobile JWT 15 min/30 d | FR-05/07, NFR-02 |
| AD-07 | Raw events; reusable counting rule | FR-35/36 |

Constraints: one backend replica without Redis, browser-dependent drift alignment and limited Azure credits (NFR-16).

### 2.2 Component (Package) Diagram

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/b.png">
  <source media="(prefers-color-scheme: light)" srcset="d/b.png">
  <img alt="Component diagram" src="d/b.png">
</picture>

**Component diagram notes:** Django apps own rules and tables. Solid arrows show requests; dashed arrows show dependencies. All use CMP-03 for users; search crosses catalogue, rooms and profiles.

#### Component and Service Responsibilities

| ID | Component | Responsibilities | Inputs | Outputs | Tasks |
| --- | --- | --- | --- | --- | --- |
| CMP-01 | Web client | Pages, player, recovery, events, rooms | Actions, JSON, audio | REST/WS, events | T-01/08; WBS-9.2/13.2 |
| CMP-02 | Mobile client | Screens, player, room services | Actions, JSON, audio | REST/WS, events | T-14 |
| CMP-03 | Accounts | Auth, roles, settings, deletion | Credentials, roles | Sessions, tokens, users | T-02/03 |
| CMP-04 | Profiles and social | Profiles, follows, friends | Edits, follows | Profiles, status | T-04 |
| CMP-05 | Catalogue and media | Songs, albums, uploads, likes, search | Files, queries | Catalogue, signed URLs | T-05–T-07; WBS-8.1 |
| CMP-06 | Playlists and library | Playlists, saved items | Edits | Ordered lists | T-08 |
| CMP-07 | Rooms and real time | Access, chat, requests, queue, moderation | REST/WS | State, events, control | T-09–T-11 |
| CMP-08 | Analytics and discovery | Events, dashboards, home, history | Events, ranges | Aggregates, lists | T-12/13 |
| CMP-09 | Moderation | Reports, decisions, takedown | Reports, decisions | Status, unpublished songs | T-03 |
| CMP-10 | Media server | ICE, encoding, synchronization, peers | Offers, commands, audio | Opus, state | WBS-11.1/11.2 |

---

## 3. Low Level Design

Views/consumers → serializers → services → models. Reads may skip services. Python function modules use «module»; domain errors map to HTTP/WS code and message.

### 3.1 Class Diagrams

#### CMP-01 Web client

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c1.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c1.png">
  <img alt="CMP-01 class diagram" src="d/c1.png">
</picture>

PlayerProvider persists across routes; EventQueue stores events locally. Web does not preload next URLs (FR-64).

#### CMP-02 Mobile client

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c2.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c2.png">
  <img alt="CMP-02 class diagram" src="d/c2.png">
</picture>

MVVM and Strategy select services; mobile prefetches URLs. WebRTC requires a development build.

#### CMP-03 Accounts

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c3.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c3.png">
  <img alt="CMP-03 class diagram" src="d/c3.png">
</picture>

HasRole enforces permissions; Argon2 hashes passwords.

#### CMP-04 Profiles and social

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c4.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c4.png">
  <img alt="CMP-04 class diagram" src="d/c4.png">
</picture>

Unique pairs and self-follow constraints; status only for consenting mutual friends.

#### CMP-05 Catalogue and media

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c5.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c5.png">
  <img alt="CMP-05 class diagram" src="d/c5.png">
</picture>

visible_to() centralizes visibility. Deactivation alone does not hide published songs. Album genres are absent.

#### CMP-06 Playlists and library

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c6.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c6.png">
  <img alt="CMP-06 class diagram" src="d/c6.png">
</picture>

Row locking protects playlist order during concurrent additions.

#### CMP-07 Rooms and real time

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c7.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c7.png">
  <img alt="CMP-07 class diagram" src="d/c7.png">
</picture>

JoinRequest, QueuedSong, RoomBan and RoomConnection are omitted from the figure. controls_music() allows hosts/co-hosts; events follow commit.

#### CMP-08 Analytics and discovery

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c8.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c8.png">
  <img alt="CMP-08 class diagram" src="d/c8.png">
</picture>

Unique (user, client_event_id) deduplicates retries; counted_play() applies the 30 s rule.

#### CMP-09 Moderation

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c9.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c9.png">
  <img alt="CMP-09 class diagram" src="d/c9.png">
</picture>

Report decisions lock open reports and run transactionally.

#### CMP-10 Media server

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/c10.png">
  <source media="(prefers-color-scheme: light)" srcset="d/c10.png">
  <img alt="CMP-10 class diagram" src="d/c10.png">
</picture>

Idle rooms close; shared delay is slowest peer need + 20 ms, capped at 500 ms.

### 3.2 Sequence or Collaboration Diagrams

#### 3.2.1 Use Case Design Coverage Matrix

| Use case ID | Use case name | Related functional requirement ID(s) | Participating component ID(s) | Diagram reference |
| --- | --- | --- | --- | --- |
| UC-02 | Register an Account | FR-03, FR-04 | CMP-01, CMP-03 | 3.2.2 |
| UC-03 | Log In and Log Out | FR-05–FR-07, FR-10 | CMP-01, CMP-02, CMP-03 | 3.2.3 |
| UC-04 | Manage User Accounts and Roles | FR-09, FR-10 | CMP-01, CMP-03 | 3.2.4 |
| UC-05 | Manage Own Profile and Account | FR-12, FR-59, FR-63 | CMP-01, CMP-03, CMP-04 | 3.2.5 |
| UC-06 | View a Musician’s Profile | FR-13 | CMP-01, CMP-04, CMP-05 | 3.2.6 |
| UC-07 | Manage Songs and Albums | FR-11, FR-14–FR-16 | CMP-01, CMP-05 | 3.2.7 |
| UC-08 | Upload Audio and Cover Files | FR-17–FR-19 | CMP-01, CMP-05 | 3.2.8 |
| UC-09 | Search and Browse the Catalogue | FR-01, FR-20–FR-22, FR-55, FR-56 | CMP-01, CMP-05, CMP-08 | 3.2.9 |
| UC-10 | Play a Track | FR-23–FR-25, FR-35, FR-53, FR-64 | CMP-01, CMP-05, CMP-08 | 3.2.10 |
| UC-11 | Create a Listening Room | FR-26, FR-50, FR-57 | CMP-01, CMP-07 | 3.2.11 |
| UC-12 | Join and Leave a Listening Room | FR-08, FR-27–FR-29, FR-31, FR-33, FR-49–FR-51, FR-57, FR-60 | CMP-01, CMP-02, CMP-07, CMP-10 | 3.2.12 |
| UC-13 | Chat in a Listening Room | FR-30, FR-31, FR-61 | CMP-01, CMP-02, CMP-07 | 3.2.13 |
| UC-14 | Control Synchronized Room Playback | FR-32–FR-35 | CMP-01, CMP-07, CMP-10 | 3.2.14 |
| UC-15 | Record Listening Events | FR-35, FR-36, FR-53 | CMP-01, CMP-02, CMP-08 | 3.2.15 |
| UC-16 | View Musician Dashboard | FR-36–FR-39 | CMP-01, CMP-08 | 3.2.16 |
| UC-17 | Use Core Features on Mobile | FR-35, FR-40–FR-42 | CMP-02, CMP-03, CMP-05, CMP-08 | 3.2.17 |
| UC-19 | Ask the music-discovery assistant | FR-44 | — | Not designed (not approved) |
| UC-20 | Follow Users and See Their Activity | FR-45, FR-46, FR-59 | CMP-01, CMP-04, CMP-07 | 3.2.18 |
| UC-21 | Create and Manage Playlists | FR-47, FR-48 | CMP-01, CMP-06 | 3.2.19 |
| UC-22 | Report and Handle a Copyright Violation | FR-10, FR-11, FR-52 | CMP-01, CMP-05, CMP-07, CMP-09 | 3.2.20 |
| UC-23 | Like a Song | FR-54 | CMP-01, CMP-05 | 3.2.21 |
| UC-24 | Request Room Songs | FR-58 | CMP-01, CMP-07 | 3.2.22 |
| UC-25 | Moderate Room Participants | FR-62 | CMP-01, CMP-07, CMP-10 | 3.2.23 |

Web lifelines may represent mobile (Bearer tokens). Confirm UC-01/18 scope in the final requirements; the supplied design omits them.

#### 3.2.2 UC-02 — Register an Account

| Field | Description |
| --- | --- |
| **Use case ID** | UC-02 |
| **Use case name** | Register an Account |
| **Related Project Plan task(s)** | T-02 / WBS-2.1, WBS-2.2 |
| **Related functional requirement(s)** | FR-03, FR-04 |
| **Actor(s)** | UT-01 Guest |
| **Participating components** | CMP-01, CMP-03 |
| **Pre-condition(s)** | Guest on sign-up page |
| **Post-condition(s)** | One account and role |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u2.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u2.png">
  <img alt="UC-02 sequence diagram" src="d/u2.png">
</picture>

**Main success flow:** Validate fields and password; store Argon2 hash.

**Alternative / exception flows:** Invalid/duplicate fields: 400; failed insert rolls back.

#### 3.2.3 UC-03 — Log In and Log Out

| Field | Description |
| --- | --- |
| **Use case ID** | UC-03 |
| **Use case name** | Log In and Log Out |
| **Related Project Plan task(s)** | T-02 / WBS-2.1 |
| **Related functional requirement(s)** | FR-05–FR-07, FR-10 |
| **Actor(s)** | UT-01, UT-02, UT-03, UT-05 |
| **Participating components** | CMP-01, CMP-02, CMP-03 |
| **Pre-condition(s)** | Active account |
| **Post-condition(s)** | Session/token issued; logout ends session or revokes refresh token |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u3.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u3.png">
  <img alt="UC-03 sequence diagram" src="d/u3.png">
</picture>

**Main success flow:** Web HTTP-only session; mobile secure storage and JWT refresh.

**Alternative / exception flows:** Generic invalid credentials; 401 refresh once. Access JWT can survive logout/password change for 15 min.

#### 3.2.4 UC-04 — Manage User Accounts and Roles

| Field | Description |
| --- | --- |
| **Use case ID** | UC-04 |
| **Use case name** | Manage User Accounts and Roles |
| **Related Project Plan task(s)** | T-03 / WBS-3.1 |
| **Related functional requirement(s)** | FR-09, FR-10 |
| **Actor(s)** | UT-05 Admin |
| **Participating components** | CMP-01, CMP-03 |
| **Pre-condition(s)** | Admin signed in |
| **Post-condition(s)** | Role/status applies on next request |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u4.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u4.png">
  <img alt="UC-04 sequence diagram" src="d/u4.png">
</picture>

**Main success flow:** Admin lists and updates users.

**Alternative / exception flows:** 403 for non-admin; self-demotion and copyright-ban reactivation refused.

#### 3.2.5 UC-05 — Manage Own Profile and Account

| Field | Description |
| --- | --- |
| **Use case ID** | UC-05 |
| **Use case name** | Manage Own Profile and Account |
| **Related Project Plan task(s)** | T-04, T-02 / WBS-4.1, WBS-4.2 |
| **Related functional requirement(s)** | FR-12, FR-59, FR-63 |
| **Actor(s)** | UT-02, UT-03 |
| **Participating components** | CMP-01, CMP-03, CMP-04 |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | Profile updated or account deleted |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u5.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u5.png">
  <img alt="UC-05 sequence diagram" src="d/u5.png">
</picture>

**Main success flow:** Own profile/privacy; password-confirmed deletion; files removed after commit.

**Alternative / exception flows:** Admins cannot delete themselves. Hosted-room deletion can omit room.closed and misclassify past room listens.

#### 3.2.6 UC-06 — View a Musician’s Profile

| Field | Description |
| --- | --- |
| **Use case ID** | UC-06 |
| **Use case name** | View a Musician’s Profile |
| **Related Project Plan task(s)** | T-04 / WBS-4.1 |
| **Related functional requirement(s)** | FR-13 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-04, CMP-05 |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | No data changed |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u6.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u6.png">
  <img alt="UC-06 sequence diagram" src="d/u6.png">
</picture>

**Main success flow:** Return visible releases, counts and displayed playlists.

**Alternative / exception flows:** Empty releases; inactive/missing profile: 404.

#### 3.2.7 UC-07 — Manage Songs and Albums

| Field | Description |
| --- | --- |
| **Use case ID** | UC-07 |
| **Use case name** | Manage Songs and Albums |
| **Related Project Plan task(s)** | T-05, T-03 / WBS-5.1 |
| **Related functional requirement(s)** | FR-11, FR-14–FR-16 |
| **Actor(s)** | UT-03 Musician; UT-05 Admin |
| **Participating components** | CMP-01, CMP-05 |
| **Pre-condition(s)** | Musician/admin signed in |
| **Post-condition(s)** | Items saved, published or removed |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u7.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u7.png">
  <img alt="UC-07 sequence diagram" src="d/u7.png">
</picture>

**Main success flow:** Create drafts; enforce ownership, rights and album track uniqueness.

**Alternative / exception flows:** Singles allowed; deletion cleans files after commit. Album genres absent.

#### 3.2.8 UC-08 — Upload Audio and Cover Files

| Field | Description |
| --- | --- |
| **Use case ID** | UC-08 |
| **Use case name** | Upload Audio and Cover Files |
| **Related Project Plan task(s)** | T-06 / WBS-6.1 |
| **Related functional requirement(s)** | FR-17–FR-19 |
| **Actor(s)** | UT-03 Musician; UT-08 Blob Storage |
| **Participating components** | CMP-01, CMP-05 |
| **Pre-condition(s)** | Musician in UC-07 |
| **Post-condition(s)** | File privately stored and linked |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u8.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u8.png">
  <img alt="UC-08 sequence diagram" src="d/u8.png">
</picture>

**Main success flow:** Validate audio (50 MB) and image (5 MB) type/content; store privately.

**Alternative / exception flows:** Reject invalid files; storage failure leaves no song. Rights confirmed at publishing.

#### 3.2.9 UC-09 — Search and Browse the Catalogue

| Field | Description |
| --- | --- |
| **Use case ID** | UC-09 |
| **Use case name** | Search and Browse the Catalogue |
| **Related Project Plan task(s)** | T-01, T-07, T-12 / WBS-7.1, WBS-7.2 |
| **Related functional requirement(s)** | FR-01, FR-20–FR-22, FR-55, FR-56 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-05, CMP-08 |
| **Pre-condition(s)** | Catalogue accessible (guests currently allowed) |
| **Post-condition(s)** | No data changed |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u9.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u9.png">
  <img alt="UC-09 sequence diagram" src="d/u9.png">
</picture>

**Main success flow:** Rank matches; home lists history, trending and releases.

**Alternative / exception flows:** Empty states and pagination. Guest reads/search deviate from NFR-02.

#### 3.2.10 UC-10 — Play a Track

| Field | Description |
| --- | --- |
| **Use case ID** | UC-10 |
| **Use case name** | Play a Track |
| **Related Project Plan task(s)** | T-08 / WBS-8.1, WBS-8.2 |
| **Related functional requirement(s)** | FR-23–FR-25, FR-35, FR-53, FR-64 |
| **Actor(s)** | UT-02 Listener; UT-08 Blob Storage |
| **Participating components** | CMP-01, CMP-05, CMP-08 |
| **Pre-condition(s)** | Song selected |
| **Post-condition(s)** | Playback events recorded |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u10.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u10.png">
  <img alt="UC-10 sequence diagram" src="d/u10.png">
</picture>

**Main success flow:** Signed URL (1 h), range requests, local resume and event queue.

**Alternative / exception flows:** Renew expired URL; mobile prefetches URLs, web does not.

#### 3.2.11 UC-11 — Create a Listening Room

| Field | Description |
| --- | --- |
| **Use case ID** | UC-11 |
| **Use case name** | Create a Listening Room |
| **Related Project Plan task(s)** | T-09 / WBS-9.1 |
| **Related functional requirement(s)** | FR-26, FR-50, FR-57 |
| **Actor(s)** | UT-02 → UT-04 |
| **Participating components** | CMP-01, CMP-07 |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | Active room; creator host |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u11.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u11.png">
  <img alt="UC-11 sequence diagram" src="d/u11.png">
</picture>

**Main success flow:** Create room/host; private invite and optional join approval.

**Alternative / exception flows:** Empty name rejected; regenerated invite invalidates old; WS retries.

#### 3.2.12 UC-12 — Join and Leave a Listening Room

| Field | Description |
| --- | --- |
| **Use case ID** | UC-12 |
| **Use case name** | Join and Leave a Listening Room |
| **Related Project Plan task(s)** | T-09–T-11 / WBS-9.1, WBS-10.1 |
| **Related functional requirement(s)** | FR-08, FR-27–FR-29, FR-31, FR-33, FR-49–FR-51, FR-57, FR-60 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-02, CMP-07, CMP-10 |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | Participant in sync or left |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u12.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u12.png">
  <img alt="UC-12 sequence diagram" src="d/u12.png">
</picture>

**Main success flow:** Lock room; check ban/invite/capacity (10); approve, snapshot, ICE and audio.

**Alternative / exception flows:** 30 s reconnect grace; host handover; last departure closes room. List counts refresh on reload.

#### 3.2.13 UC-13 — Chat in a Listening Room

| Field | Description |
| --- | --- |
| **Use case ID** | UC-13 |
| **Use case name** | Chat in a Listening Room |
| **Related Project Plan task(s)** | T-10 / WBS-10.2 |
| **Related functional requirement(s)** | FR-30, FR-31, FR-61 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-02, CMP-07 |
| **Pre-condition(s)** | Participant |
| **Post-condition(s)** | Message stored and delivered |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u13.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u13.png">
  <img alt="UC-13 sequence diagram" src="d/u13.png">
</picture>

**Main success flow:** Validate/rate-limit chat; whispers reach only sender and recipient.

**Alternative / exception flows:** Invalid/flooding messages rejected; last 50 in snapshot; older messages paginated.

#### 3.2.14 UC-14 — Control Synchronized Room Playback

| Field | Description |
| --- | --- |
| **Use case ID** | UC-14 |
| **Use case name** | Control Synchronized Room Playback |
| **Related Project Plan task(s)** | T-11 / WBS-11.1, WBS-11.2 |
| **Related functional requirement(s)** | FR-32–FR-35 |
| **Actor(s)** | UT-04 Host/co-host |
| **Participating components** | CMP-01, CMP-07, CMP-10 |
| **Pre-condition(s)** | WebRTC peers connected; controller authorized |
| **Post-condition(s)** | Participants receive synchronized audio |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u14.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u14.png">
  <img alt="UC-14 sequence diagram" src="d/u14.png">
</picture>

**Main success flow:** Backend controls media server; shared delay capped at 500 ms; same Opus stream.

**Alternative / exception flows:** Late join/reconnect; restart recovery; guarded next; non-controller rejected.

#### 3.2.15 UC-15 — Record Listening Events

| Field | Description |
| --- | --- |
| **Use case ID** | UC-15 |
| **Use case name** | Record Listening Events |
| **Related Project Plan task(s)** | T-12 / WBS-12.1 |
| **Related functional requirement(s)** | FR-35, FR-36, FR-53 |
| **Actor(s)** | UT-02 indirect |
| **Participating components** | CMP-01, CMP-02, CMP-08 |
| **Pre-condition(s)** | Playback starts/skips/ends |
| **Post-condition(s)** | Each event stored once |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u15.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u15.png">
  <img alt="UC-15 sequence diagram" src="d/u15.png">
</picture>

**Main success flow:** Store locally, retry with unique ID; counted plays ≥30 s.

**Alternative / exception flows:** Offline outbox; unknown songs rejected. Web room events absent; room membership not verified.

#### 3.2.16 UC-16 — View Musician Dashboard

| Field | Description |
| --- | --- |
| **Use case ID** | UC-16 |
| **Use case name** | View Musician Dashboard |
| **Related Project Plan task(s)** | T-13 / WBS-12.2, WBS-13.1 |
| **Related functional requirement(s)** | FR-36–FR-39 |
| **Actor(s)** | UT-03 Musician |
| **Participating components** | CMP-01, CMP-08 |
| **Pre-condition(s)** | Musician signed in |
| **Post-condition(s)** | Only own aggregates shown |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u16.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u16.png">
  <img alt="UC-16 sequence diagram" src="d/u16.png">
</picture>

**Main success flow:** Aggregate own tracks by selected range; no listener IDs.

**Alternative / exception flows:** Empty charts; unauthorized users: 403.

#### 3.2.17 UC-17 — Use Core Features on Mobile

| Field | Description |
| --- | --- |
| **Use case ID** | UC-17 |
| **Use case name** | Use Core Features on Mobile |
| **Related Project Plan task(s)** | T-14 / WBS-14.2, WBS-14.3 |
| **Related functional requirement(s)** | FR-35, FR-40–FR-42 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-02, CMP-03, CMP-05, CMP-08 |
| **Pre-condition(s)** | App installed; account exists |
| **Post-condition(s)** | Login, search and play completed |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u17.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u17.png">
  <img alt="UC-17 sequence diagram" src="d/u17.png">
</picture>

**Main success flow:** Services adapt API types; expo-audio player; offline outbox.

**Alternative / exception flows:** Invalid credentials, empty results, network errors.

#### 3.2.18 UC-20 — Follow Users and See Their Activity

| Field | Description |
| --- | --- |
| **Use case ID** | UC-20 |
| **Use case name** | Follow Users and See Their Activity |
| **Related Project Plan task(s)** | T-04, T-10 / WBS-4.1 |
| **Related functional requirement(s)** | FR-45, FR-46, FR-59 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-04, CMP-07 |
| **Pre-condition(s)** | Another user profile |
| **Post-condition(s)** | Follow created or removed |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u20.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u20.png">
  <img alt="UC-20 sequence diagram" src="d/u20.png">
</picture>

**Main success flow:** Mutual friends see allowed song/public-room status.

**Alternative / exception flows:** No self-follow; idempotent follows; hidden/private status omitted.

#### 3.2.19 UC-21 — Create and Manage Playlists

| Field | Description |
| --- | --- |
| **Use case ID** | UC-21 |
| **Use case name** | Create and Manage Playlists |
| **Related Project Plan task(s)** | T-08, T-04 / WBS-8.2 |
| **Related functional requirement(s)** | FR-47, FR-48 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-06 |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | Ordered playlist; display only if public |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u21.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u21.png">
  <img alt="UC-21 sequence diagram" src="d/u21.png">
</picture>

**Main success flow:** Lock additions; save tracks/albums and display settings.

**Alternative / exception flows:** Unavailable songs hidden/skipped; edit/remove via same viewset.

#### 3.2.20 UC-22 — Report and Handle a Copyright Violation

| Field | Description |
| --- | --- |
| **Use case ID** | UC-22 |
| **Use case name** | Report and Handle a Copyright Violation |
| **Related Project Plan task(s)** | T-03–T-05 / WBS-3.1 |
| **Related functional requirement(s)** | FR-10, FR-11, FR-52 |
| **Actor(s)** | UT-02 Listener; UT-05 Admin |
| **Participating components** | CMP-01, CMP-05, CMP-07, CMP-09 |
| **Pre-condition(s)** | Reporter on musician profile |
| **Post-condition(s)** | Report resolved |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u22.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u22.png">
  <img alt="UC-22 sequence diagram" src="d/u22.png">
</picture>

**Main success flow:** Lock report; unpublish uploader songs, deactivate account, clear affected rooms.

**Alternative / exception flows:** Reject report without action; banned account cannot reactivate; issued URLs expire naturally.

#### 3.2.21 UC-23 — Like a Song

| Field | Description |
| --- | --- |
| **Use case ID** | UC-23 |
| **Use case name** | Like a Song |
| **Related Project Plan task(s)** | T-05, T-07 / WBS-5.1 |
| **Related functional requirement(s)** | FR-54 |
| **Actor(s)** | UT-02 Listener |
| **Participating components** | CMP-01, CMP-05 |
| **Pre-condition(s)** | Song visible |
| **Post-condition(s)** | At most one like per user/song |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u23.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u23.png">
  <img alt="UC-23 sequence diagram" src="d/u23.png">
</picture>

**Main success flow:** Create/delete unique like; update count.

**Alternative / exception flows:** Repeated actions safe; unavailable song: 404.

#### 3.2.22 UC-24 — Request Room Songs

| Field | Description |
| --- | --- |
| **Use case ID** | UC-24 |
| **Use case name** | Request Room Songs |
| **Related Project Plan task(s)** | T-09, T-10 / WBS-10.2 |
| **Related functional requirement(s)** | FR-58 |
| **Actor(s)** | UT-02 Listener; UT-04 Host/co-host |
| **Participating components** | CMP-01, CMP-07 |
| **Pre-condition(s)** | Participant |
| **Post-condition(s)** | Approved songs queued |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u24.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u24.png">
  <img alt="UC-24 sequence diagram" src="d/u24.png">
</picture>

**Main success flow:** Request stored in chat; host/co-host decides and reorders.

**Alternative / exception flows:** Duplicate pending or already-decided request refused; no voting.

#### 3.2.23 UC-25 — Moderate Room Participants

| Field | Description |
| --- | --- |
| **Use case ID** | UC-25 |
| **Use case name** | Moderate Room Participants |
| **Related Project Plan task(s)** | T-09, T-10 / WBS-10.1 |
| **Related functional requirement(s)** | FR-62 |
| **Actor(s)** | UT-04 Host |
| **Participating components** | CMP-01, CMP-07, CMP-10 |
| **Pre-condition(s)** | User is host |
| **Post-condition(s)** | Target removed from room and audio |

**Sequence diagram:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/u25.png">
  <source media="(prefers-color-scheme: light)" srcset="d/u25.png">
  <img alt="UC-25 sequence diagram" src="d/u25.png">
</picture>

**Main success flow:** Kick/ban removes participant, closes peer, revokes media token.

**Alternative / exception flows:** Ban prevents rejoin; co-hosts and self-removal denied.

### 3.3 Data Flow Diagram

External entities, processes and data stores are represented by rectangles, rounded boxes and cylinders respectively.

#### 3.3.1 Level 0 — Context Diagram

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/f0.png">
  <source media="(prefers-color-scheme: light)" srcset="d/f0.png">
  <img alt="Level 0 context diagram" src="d/f0.png">
</picture>

**Diagram notes:** Listener exchanges credentials, catalogue, audio and room activity; musician uploads metadata/files and receives statistics; admin exchanges roles/reports; Blob supplies files/audio. The optional AI API is removed.

#### 3.3.2 Level 1 — Main System Processes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/f1.png">
  <source media="(prefers-color-scheme: light)" srcset="d/f1.png">
  <img alt="Level 1 DFD" src="d/f1.png">
</picture>

| Process ID | Process name | Input data flows | Output data flows | Related data store(s) | Related FR / UC ID(s) |
| --- | --- | --- | --- | --- | --- |
| 1.0 | Manage accounts and social | Credentials, profile, follows, roles | Tokens, profiles | D1, D2 | FR-03–FR-13, 45/46/59/63; UC-02–UC-06, 20 |
| 2.0 | Manage catalogue | Metadata, files, reports | Files, reports | D3, D8 | FR-11, 14–19, 52; UC-07/08/22 |
| 3.0 | Search and play | Searches, likes, playlist edits | Results, signed URLs, play actions | D3, D4 | FR-20–FR-25, 47/48/54/64; UC-09/10/21/23 |
| 4.0 | Record listening | Play actions | Stored events | D5 | FR-35/53; UC-15 |
| 5.0 | Run listening rooms | Commands, chat | Room state, audio, play actions | D3, D6, D7 | FR-26–FR-34, 49–51, 57–62; UC-11–UC-14/24/25 |
| 6.0 | Produce analytics | Events, likes | Stats, home lists | D4, D5 | FR-36–FR-39, 55/56; UC-09/16 |

**Diagram notes:** Processes 1.0–6.0 map to CMP-03/04, 05/09, 05/06, 08, 07/10 and 08. D1/D2 hold users/follows; D3/D4 catalogue/library; D5 events; D6/D7 rooms/chat; D8 reports. Solo audio bypasses the backend. Logical user and Blob exchanges match Level 0.

#### 3.3.3 Level 2 — Run Listening Rooms

| Field | Description |
| --- | --- |
| **Parent process ID and name** | 5.0 — Run listening rooms |
| **Related Project Plan subtask** | T-09–T-11 / WBS-9.1, WBS-10.1, WBS-10.2, WBS-11.2 |
| **Related use case(s)** | UC-11–UC-14, 24, 25 |
| **Related functional requirement(s)** | FR-26–FR-34, 49–51, 57–62 |
| **Reason for decomposition** | Concurrency, realtime delivery and separate media server |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="d/dark/f2.png">
  <source media="(prefers-color-scheme: light)" srcset="d/f2.png">
  <img alt="Level 2 DFD" src="d/f2.png">
</picture>

| Subprocess ID | Subprocess name | Input data | Output data | Purpose |
| --- | --- | --- | --- | --- |
| 5.1 | Create and join room | Room, invite, approval | Join result, token | Check access/capacity; create membership |
| 5.2 | Track presence | Member, socket, removal | Participants, host changes | Grace, handover, snapshot |
| 5.3 | Relay chat | Message, whisper | Stored/delivered message | Validate and route |
| 5.4 | Handle song requests | Request, decision | Queue | Approve/reject and queue |
| 5.5 | Synchronize playback | Commands, queue, audio | Audio, state, events | Media control and recovery |
| 5.6 | Moderate | Kick, ban, co-host | Updated members, removal | Remove member/audio |

**Diagram notes:** 5.1 admits users to 5.2; 5.3/5.4 share chat/request store D7; 5.4 queues songs for 5.5; 5.6 removes peers from 5.2/5.5. Level 2 retains parent flows; room events to 4.0 are mobile-only. Kick/ban/co-host appointment is host-only.

#### DFD Updates from Requirements Analysis

| Diagram / process affected | Change from Requirements Specification | Reason for change | Related requirement or design component |
| --- | --- | --- | --- |
| Level 0 | Remove AI API | Not approved | FR-44 |
| L1 / 4.0 | Recovery on device | Offline support | FR-53 / CMP-01/02 |
| L1 / 3.0 | Direct Blob audio | Reduce backend load | FR-23 / CMP-05 |
| L1/L2 / 5.0 | Blob feeds 5.5 | Central media server | FR-32 / CMP-10 |
| L2 / 5.1 | Invite and approval | Team decision | FR-50/51/57 |
| L2 / 5.4 | Approval instead of voting | Team decision | FR-58 |
| L2 / 5.6 | Co-hosts and audio removal | Enforce permissions | FR-62 / CMP-07/10 |
