# Software Engineering — Design Specification

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E Software Engineering |
| **Report name** | Design Specification |
| **Project title** | Interlude Music App |
| **Group name / number** | Nova |
| **Group members** | Şevval Tüfekçi — 150230079, Lara Doğan — 150250706, Sudenaz Hasret — 150230072, M. Kağan Temur — 150230093, Efe Arda Demir — 150240078, Ahmet Taha Angın — 150230034 |
| **Instructor** | Ayşe Tosun Kühn |
| **Submission date** | 2026-12-19 |
| **Document version** | 1.0 |

---

## 1. Introduction

### 1.1 Purpose and scope

Interlude combines music discovery, social listening, publishing and musician analytics. This document specifies the v1.0 architecture, modules, data, behaviour and interfaces for implementation and test traceability. Optional AI (FR-44) is excluded.

### 1.2 Sources and numbering

Sources: [Requirements Analysis v4.1](https://github.com/itu-itis26-doganl25/Interlude-App/blob/docs/requirements-analysis/docs/RequirementsAnalysis.md), Project Plan v4, ADR 0001 and the `development` branch as inspected on 19 December 2026. Plan v4 supersedes conflicting earlier requirements:

| Topic / Analysis ID | Earlier analysis | V4 design |
|---|---|---|
| FR-50, FR-51, FR-57 | Password or invite | Invite only, optional host approval |
| FR-58 | Votes | Host/co-host approval |
| FR-59 | Followers | Mutual friends, with privacy toggle |
| FR-53 | Recovery log | Device-local position and idempotent event outbox |
| FR-34 | Host only | Host and explicitly delegated co-hosts for music controls; other host privileges unchanged |

The last row records a subsequent implementation extension; it requires reconciliation with the requirement baseline. Unprefixed FR, NFR and UC identifiers refer to Analysis v4.1. V4 plan additions are prefixed P-FR to avoid collisions:

| Plan ID | Analysis ID | Feature |
|---|---|---|
| P-FR-61 | FR-63, UC-29 | Account deletion |
| P-FR-62 | FR-12 / FR-59, UC-05 | Settings |
| P-FR-63 | — | Up-next recommendations |
| P-FR-64 | — | Listening history |
| P-FR-65 | FR-50, FR-57, UC-12 | Join approval |
| P-FR-66 | FR-62, UC-25 | Kick/ban |
| P-FR-67 | FR-61, UC-13 | Whispers |
| — | FR-64, UC-10 | Optional preloading |

Retired FR-02, FR-43 and NFR-13 are delivery commitments (Analysis Appendix A), not product requirements. Listening-event recording and native platform variants are no longer standalone use cases.

### 1.3 Status and evidence

**Built** denotes an implemented design supported by the earlier baseline or current repository; **Integrated** denotes the team's 17–18 December staging/regression observations, not production acceptance; **Partial** identifies remaining gaps; **Proposed** identifies an unconfirmed design choice. Status does not certify every acceptance criterion. Quantitative measurements belong in the Test Specification/Report. Key implementation references: [rooms](https://github.com/itu-itis26-doganl25/Interlude-App/tree/development/src/backend/apps/rooms), [accounts](https://github.com/itu-itis26-doganl25/Interlude-App/tree/development/src/backend/apps/accounts), [moderation](https://github.com/itu-itis26-doganl25/Interlude-App/tree/development/src/backend/apps/moderation), [media server](https://github.com/itu-itis26-doganl25/Interlude-App/tree/development/src/server).


---

## 2. Software Architecture

### 2.1 Architectural drivers

| Driver | Requirement | Consequence |
|---|---|---|
| Everyone in a room hears the same moment | FR-32, NFR-08 (< 500 ms drift) | A media server sends one audio stream to the whole room |
| Presence and chat feel immediate | FR-29, FR-30, NFR-07 (< 300 ms) | WebSocket instead of polling |
| Media is never public | FR-23, NFR-04 | Private storage and time-limited URLs |
| Room capacity must hold under simultaneous joins | FR-49 | ACID transactions and row locks |
| Six developers, eight weeks, two clients | Project constraints, NFR-17 | One backend, one API |

### 2.2 Choosing the architecture

| Criterion | Modular monolith + media server (**chosen**) | Microservices |
|---|---|---|
| Deployment | One backend container and one media server | A container, pipeline and database per service |
| Consistency | One transaction can cover several domains | Sagas and eventual consistency |
| Performance | In-process calls | A network hop for every cross-domain call |
| Scaling | The whole backend scales together | Each service scales alone |
| Fault isolation | A backend crash stops all features | Failures stay within one service |
| Team fit | Six people, 20 simulated users | Suits several independent teams |

Demo load needs no independent scaling; cross-domain deletion/takedown benefits from transactions. We accept weaker fault isolation. UDP and continuous audio encoding justify a separate media service.

**Style.** Interlude is a **client–server** system with a **layered** backend. Clients use **synchronous request–reply** (REST) for actions and **publish–subscribe** (WebSocket) for room events.

### 2.3 Component view

```mermaid
flowchart LR
    subgraph Clients
        Web["Web app<br/>React, TypeScript"]
        Mobile["Mobile app<br/>React Native, Expo"]
    end
    API["Backend<br/>Django REST + Channels"]
    Media["Media server<br/>Go, Pion, ffmpeg"]
    DB[("PostgreSQL")]
    Blob[("Azure Blob Storage")]

    Web -->|"REST, WebSocket"| API
    Mobile -->|"REST, WebSocket"| API
    Web <-->|"WebRTC"| Media
    Mobile <-->|"WebRTC"| Media
    API -->|"SQL"| DB
    API -->|"store files, sign URLs"| Blob
    Web -->|"audio by signed URL"| Blob
    Mobile -->|"audio by signed URL"| Blob
    API -->|"authenticated control"| Media
    Media -->|"read song"| Blob
```

| Component | Responsibility | Status |
|---|---|---|
| Web app | Web pages, player, room client | Integrated |
| Mobile app | Native screens, REST, player, rooms | Integrated; device coverage to document |
| Backend | Data, business rules, authorization | Integrated |
| Media server | Shared audio and timing data per room | Integrated on Azure |
| PostgreSQL | Application data | Built |
| Blob Storage | Audio, covers, avatars | Built |

Django authorizes actions; media and storage validate signed tokens and URLs.

### 2.4 Deployment view

```mermaid
flowchart TB
    Browser["Browser"]
    Phone["Phone"]
    subgraph Azure["Azure, Germany West Central"]
        subgraph ACA["Container Apps"]
            FE["Frontend container<br/>Nginx + React build"]
            BE["Backend container<br/>Uvicorn, one replica"]
        end
        subgraph VM["Virtual machines"]
            PG[("PostgreSQL 16")]
            MS["Go media server<br/>Nginx HTTPS"]
            TURN["coturn<br/>STUN / TURN"]
        end
        BS[("Private blob container")]
    end
    Browser -->|"HTTPS, WSS"| FE
    FE -->|"proxy /api, /ws"| BE
    Phone -->|"HTTPS, WSS"| BE
    BE -->|"TLS, private network"| PG
    BE -->|"HTTPS"| BS
    Browser -->|"HTTPS"| BS
    Browser <-->|"WebRTC direct"| MS
    Phone <-->|"WebRTC direct"| MS
    Browser <-->|"TURN relay"| TURN
    Phone <-->|"TURN relay"| TURN
    TURN <--> MS
    Phone -->|"HTTPS"| BS
    BE -->|"private control"| MS
    MS -->|"HTTPS"| BS
```

- Nginx gives the web app and the API one origin, so session cookies work without CORS.
- Room events use an in-memory channel layer, so the backend runs one replica. Shared channel state (e.g. Redis) would be required before scaling.
- The Go media server and coturn run on an Azure VM for UDP. HTTPS signaling, NAT mapping, authenticated ICE configuration and temporary TURN credentials are configured. Direct/relay audio and Wi-Fi/mobile-data/Eduroam connectivity were exercised on staging (WBS-11.2).
- GitHub Actions checks application code and tests. Azure Container Registry stores version-tagged images; Container Apps receive backend/frontend revisions, and the VM runs the media container. The production v1.0.0 deployment is a separate delivery milestone.

### 2.5 Design decisions

| ID | Decision | Alternative | Reason |
|---|---|---|---|
| DD-01 | Session cookie on web, JWT on mobile | One scheme | Scripts cannot read an HTTP-only cookie; native apps handle tokens more easily |
| DD-02 | Central WebRTC media server | Host streams to peers; each client plays the file | Audio survives the host leaving, and all receive the same packets (ADR 0001) |
| DD-03 | Signed media URLs | Stream through the backend | Keeps audio traffic off the backend; storage supports seeking |
| DD-04 | Join rooms by REST, announce by WebSocket | WebSocket only | Access rules sit in one place and return ordinary HTTP errors |
| DD-05 | Media timing over WebRTC; Django stores recovery checkpoint | Broadcast position over WebSocket | Shared clock; restart recovery |
| DD-06 | Store raw listening events | Keep counters | The 30-second play rule can change without losing data |
| DD-07 | Recovery state on the device | Store it on the server | Works offline and adds no traffic |
| DD-08 | Mobile depends on service interfaces | Call the API from screens | Screens were built and tested before the API existed |

---

## 3. Low-Level Design

### 3.1 Backend modules

Each Django app is a module owning its tables, rules and endpoints.

```mermaid
flowchart TD
    profiles["profiles<br/>profiles, follows"]
    analytics["analytics<br/>events, statistics, discovery"]
    playlists["playlists"]
    rooms["rooms<br/>presence, chat, queue, playback"]
    moderation["moderation<br/>copyright reports"]
    library["library<br/>saved items"]
    catalogue["catalogue<br/>songs, likes, search, streaming"]
    accounts["accounts<br/>users, roles"]

    profiles --> analytics
    profiles --> catalogue
    analytics --> rooms
    analytics --> catalogue
    playlists --> catalogue
    rooms --> catalogue
    moderation --> catalogue
    moderation --> rooms
    library --> catalogue
    library --> playlists
    catalogue --> accounts
    catalogue -.->|"search only"| rooms
    catalogue -.->|"search only"| profiles
```

Every module also uses `accounts`; those arrows are omitted. Inside a module, calls normally go downwards:

| Layer | Files | Responsibility |
|---|---|---|
| Presentation | `views.py`, `consumers.py` | Receive requests, check permission, choose the response |
| Data transfer | `serializers.py` | Validate input, choose which fields leave the server |
| Business | `services.py` | Rules and transactions |
| Data access | `models.py` | Tables, constraints, queries |

Relaxed layering permits direct model access for simple reads/CRUD; see Section 3.6 for violations.

### 3.2 Domain class diagram

```mermaid
classDiagram
    class User {
        +username: str
        +email: str
        +role: Role
        +display_name: str
        +is_active: bool
        +has_role(roles: Role) bool
    }
    class Album {
        +title: str
        +release_date: date
    }
    class Song {
        +title: str
        +genres: Genre[]
        +audio_file: File
        +duration_seconds: int
        +rights_confirmed: bool
        +is_published: bool
        +clean() void
    }
    class Genre {
        +name: str
    }
    class SongQuerySet {
        +visible_to(user: User) SongQuerySet
        +with_like_info(user: User) SongQuerySet
    }
    class SongLike {
        +created_at: datetime
    }
    class Follow {
        +created_at: datetime
    }
    class Playlist {
        +name: str
        +is_displayed: bool
    }
    class PlaylistItem {
        +position: int
    }
    class Room {
        +name: str
        +is_private: bool
        +invite_token: str
        +auto_approve: bool
        +is_active: bool
        +is_playing: bool
        +position_seconds: float
        +playing_since: datetime
    }
    class RoomParticipant {
        +joined_at: datetime
        +is_cohost: bool
    }
    class JoinRequest {
        +created_at: datetime
    }
    class ListeningEvent {
        +event_type: EventType
        +position_seconds: int
        +client_event_id: UUID
        +context: str
    }

    User "1" --> "0..*" Song : publishes
    User "1" --> "0..*" Album : publishes
    Album "0..1" o-- "0..*" Song
    Song "0..*" -- "0..*" Genre
    SongQuerySet ..> Song : selects
    User "1" --> "0..*" SongLike
    SongLike "0..*" --> "1" Song
    User "1" --> "0..*" Follow : follower
    Follow "0..*" --> "1" User : followee
    User "1" --> "0..*" Playlist : owns
    Playlist "1" *-- "0..*" PlaylistItem
    PlaylistItem "0..*" --> "1" Song
    User "1" --> "0..*" Room : hosts
    Room "1" *-- "0..10" RoomParticipant
    RoomParticipant "0..*" --> "1" User
    Room "1" *-- "0..*" JoinRequest
    JoinRequest "0..*" --> "1" User
    ListeningEvent "0..*" --> "1" Song
    ListeningEvent "0..*" --> "0..1" User
    ListeningEvent "0..*" --> "0..1" Room
```

Song/album is aggregation (songs survive deletion); participant/room is composition.

### 3.3 Room module class diagram

In Python, `RoomService` and `RoomEvents` are modules of functions, shown as «module».

```mermaid
classDiagram
    class RoomViewSet {
        +create(request) Response
        +join(request, pk: int) Response
        +leave(request, pk: int) Response
        +cancel_join(request, pk: int) Response
        +regenerate_invite(request, pk: int) Response
        +media_token(request, pk: int) Response
    }
    class RoomConsumer {
        -room_id: int
        -user: User
        +connect() void
        +receive(text_data: str) void
        +disconnect(code: int) void
        -_check_access() tuple
        -_snapshot() dict
        -_leave_if_gone(grace: float) void
    }
    class RoomService {
        <<module>>
        +create_room(host: User, name: str, is_private: bool, auto_approve: bool) Room
        +join_room(room_id: int, user: User, invite: str, approved: bool) RoomOrRequest
        +cancel_join_request(room_id: int, user: User) void
        +decide_join_request(room_id: int, request_id: int, host: User, approve: bool) JoinRequest
        +leave_room(room_id: int, user: User) Room
        +regenerate_invite_token(room_id: int, host: User) str
    }
    class RoomEvents {
        <<module>>
        +participant_joined(room_id: int, participant) void
        +participant_left(room_id: int, user: User, new_host: User, closed: bool) void
        +join_request_created(room: Room, request: JoinRequest) void
        +join_request_resolved(room_id: int, request_id: int, user: User, outcome: str, host_id: int) void
    }
    class MediaAccess {
        <<module>>
        +issue_access(room: Room, user: User) dict
    }
    class Room {
        +name: str
        +is_private: bool
        +is_active: bool
        +is_playing: bool
        +position_seconds: float
        +playing_since: datetime
    }
    class RoomParticipant {
        +joined_at: datetime
        +is_cohost: bool
    }
    class RoomConnection {
        +channel_name: str
    }
    class JoinRequest {
        +created_at: datetime
    }

    RoomViewSet ..> RoomService : calls
    RoomConsumer ..> RoomService : calls
    RoomViewSet ..> MediaAccess : calls
    RoomService ..> RoomEvents : announces after commit
    RoomEvents ..> RoomConsumer : delivers through channel group
    RoomService ..> Room
    RoomService ..> RoomParticipant
    RoomService ..> JoinRequest
    RoomConsumer ..> RoomConnection
    class Playback {
        <<module>>
        +load()
        +play()
        +pause()
        +seek()
    }
    class SongRequests {
        <<module>>
        +create()
        +approve()
        +reject()
    }
    RoomConsumer ..> Playback
    RoomConsumer ..> SongRequests
    Playback ..> MediaAccess
    SongRequests ..> RoomEvents
```

Join returns `Room | JoinRequest`. REST and WebSocket share membership rules; playback and requests are separate modules. Domain exceptions become protocol-specific errors.

### 3.4 Mobile client class diagram

The mobile app follows **MVVM**: screens are views, hooks and providers are view-models, and services are the model.

```mermaid
classDiagram
    class PlayerScreen
    class PlayerProvider {
        -queue: QueueItem[]
        -currentIndex: int
        -repeat: RepeatMode
        +play(song: Song, context: Song[]) void
        +toggle() void
        +next() void
        +seek(positionMs: int) void
    }
    class PlayerService {
        <<interface>>
        +load(song: Song) void
        +play() void
        +pause() void
        +seek(positionMs: int) void
        +prefetch(songs: Song[]) void
        +onProgress(callback) Unsubscribe
        +onEnded(callback) Unsubscribe
    }
    class MockPlayerService
    class AudioPlayerService
    class ListeningOutbox {
        <<interface>>
        +report(event: ListeningReport) Promise
        +start(userId: str) Promise
        +flush() Promise
        +reset() Promise
    }

    PlayerScreen --> PlayerProvider : observes
    PlayerProvider --> PlayerService
    PlayerProvider --> ListeningOutbox : through ListeningService
    PlayerService <|.. MockPlayerService
    PlayerService <|.. AudioPlayerService
```

Other services follow the interface pattern; `services/index.ts` selects implementations without changing screens. Web PlayerProvider persists above routes.

### 3.5 Design patterns

| Pattern | Classification | Realization | Rationale |
|---|---|---|---|
| Strategy | Behavioral (GoF) | `PlayerService` and other mobile services; Django's storage backend | Swap mock for real, or local disk for Azure, without changing callers |
| Observer | Behavioral (GoF) | `onProgress`, `onEnded`; room channel groups | Publishers do not know their listeners |
| Adapter | Structural (GoF) | Mobile API service adapters | Convert API fields to mobile types (`duration_seconds` → `durationMs`) |
| Decorator | Structural (GoF) | `RoomAuthMiddleware` wraps the WebSocket application | Adds authentication without changing the wrapped code |
| Service layer | Architectural | `rooms/services.py` | One copy of each rule for two protocols |
| Data transfer object | Architectural | Serializers | Choose which model fields leave the server |
| Active record | Data access | Django models | Each object maps to one row and saves itself |
| Client-side outbox | Architectural | Web `eventQueue`, mobile `ListeningOutbox` | Events are stored on the device before sending, so they survive a lost connection |

### 3.6 Design principles

| Principle | Application |
|---|---|
| Single responsibility | Views handle HTTP, services handle rules, models handle data |
| Open/closed | A new player engine is a new `PlayerService` class; `PlayerProvider` does not change |
| Liskov substitution | Tests replace `PlayerService` with fakes and the provider's behaviour holds |
| Interface segregation | Mobile has several small service interfaces instead of one API object |
| Dependency inversion | Mobile view-models depend on interfaces, not on HTTP |
| Don't repeat yourself | `visible_to()` defines who may see a song; `counted_play()` defines a play for every statistic |
| Design by contract | `join_room` — *pre:* room active; *post:* the user is a participant or has a pending request; *invariant:* at most 10 participants |

Modules have domain cohesion; analytics has communicational cohesion through shared events. Shared database/model coupling enables joins and transactions but spreads schema changes.

**Known weaknesses:**

- **Upward call.** `rooms/services.py` calls `realtime.py`, which uses serializers from the layer above. Passing plain data to `realtime.py` would remove this.
- **Cyclic dependency.** Search in `catalogue` reads `rooms` and `profiles`, which depend on `catalogue`. A separate `search` module would remove the cycle.
- **God-class tendency.** Large player and room components make changes harder; feature-specific hooks and room panels separate request, participant and playback concerns.

---

## 4. Data Design

### 4.1 Entity–relationship diagram

```mermaid
erDiagram
    USER ||--o{ ALBUM : publishes
    SONG }o--o{ GENRE : tags
    USER ||--o{ SONG : publishes
    ALBUM |o--o{ SONG : contains
    USER ||--o{ SONG_LIKE : gives
    SONG ||--o{ SONG_LIKE : receives
    USER ||--o{ FOLLOW : "is follower in"
    USER ||--o{ FOLLOW : "is followed in"
    USER ||--o{ PLAYLIST : owns
    PLAYLIST ||--o{ PLAYLIST_ITEM : has
    SONG ||--o{ PLAYLIST_ITEM : "appears in"
    USER ||--o{ ROOM : hosts
    SONG |o--o{ ROOM : "plays in"
    ROOM ||--o{ ROOM_PARTICIPANT : has
    USER ||--o{ ROOM_PARTICIPANT : "takes part"
    ROOM ||--o{ ROOM_CONNECTION : has
    USER ||--o{ ROOM_CONNECTION : opens
    ROOM ||--o{ JOIN_REQUEST : receives
    USER ||--o{ JOIN_REQUEST : makes
    SONG ||--o{ LISTENING_EVENT : "played in"
    USER |o--o{ LISTENING_EVENT : generates
    ROOM |o--o{ LISTENING_EVENT : "context of"

    USER {
        bigint id PK
        varchar username UK
        varchar email UK
        varchar password
        varchar role
        varchar display_name
        varchar bio
        varchar avatar
        json links
        boolean is_active
        boolean show_listening_now
        boolean show_recently_played
        boolean autoplay
        boolean data_saver
        timestamp copyright_banned_at
    }
    GENRE {
        bigint id PK
        varchar name
    }
    ALBUM {
        bigint id PK
        bigint artist_id FK
        varchar title
        text description
        varchar cover
        date release_date
    }
    SONG {
        bigint id PK
        bigint artist_id FK
        bigint album_id FK
        varchar title
        smallint track_number
        varchar audio_file
        varchar cover
        int duration_seconds
        bigint file_size
        varchar mime_type
        boolean rights_confirmed
        boolean is_published
    }
    SONG_LIKE {
        bigint id PK
        bigint user_id FK
        bigint song_id FK
        timestamp created_at
    }
    FOLLOW {
        bigint id PK
        bigint follower_id FK
        bigint followee_id FK
        timestamp created_at
    }
    PLAYLIST {
        bigint id PK
        bigint owner_id FK
        varchar name
        boolean is_displayed
    }
    PLAYLIST_ITEM {
        bigint id PK
        bigint playlist_id FK
        bigint song_id FK
        int position
    }
    ROOM {
        bigint id PK
        bigint host_id FK
        bigint current_song_id FK
        varchar name
        varchar description
        boolean is_private
        varchar invite_token UK
        boolean auto_approve
        boolean is_playing
        float position_seconds
        timestamp playing_since
        boolean is_active
        timestamp closed_at
    }
    ROOM_PARTICIPANT {
        bigint id PK
        bigint room_id FK
        bigint user_id FK
        timestamp joined_at
        boolean is_cohost
    }
    ROOM_CONNECTION {
        bigint id PK
        bigint room_id FK
        bigint user_id FK
        varchar channel_name UK
    }
    JOIN_REQUEST {
        bigint id PK
        bigint room_id FK
        bigint user_id FK
        timestamp created_at
    }
    LISTENING_EVENT {
        bigint id PK
        bigint user_id FK
        bigint song_id FK
        bigint room_id FK
        varchar event_type
        int position_seconds
        uuid client_event_id
        timestamp created_at
    }
```

Passwords are stored as hashes, files as storage paths. Settings live on User. The extended room and moderation models are shown separately for readability; song requests are persisted as chat messages of kind `request`, not a separate entity.

```mermaid
erDiagram
    ROOM ||--o{ CHAT_MESSAGE : contains
    USER |o--o{ CHAT_MESSAGE : authors
    USER |o--o{ CHAT_MESSAGE : receives
    SONG |o--o{ CHAT_MESSAGE : requested
    ROOM ||--o{ QUEUED_SONG : queues
    SONG ||--o{ QUEUED_SONG : waits
    USER |o--o{ QUEUED_SONG : requested_by
    ROOM ||--o{ ROOM_BAN : has
    USER ||--o{ ROOM_BAN : receives
    SONG ||--o{ COPYRIGHT_REPORT : reported
    USER |o--o{ COPYRIGHT_REPORT : files
    USER |o--o{ COPYRIGHT_REPORT : handles

    CHAT_MESSAGE {
        bigint id PK
        bigint room_id FK
        bigint author_id FK
        bigint recipient_id FK
        bigint song_id FK
        varchar kind
        varchar text
        varchar request_status
        timestamp created_at
    }
    QUEUED_SONG {
        bigint id PK
        bigint room_id FK
        bigint song_id FK
        bigint requested_by_id FK
        timestamp added_at
        int position
    }
    ROOM_BAN {
        bigint id PK
        bigint room_id FK
        bigint user_id FK
        timestamp created_at
    }
    COPYRIGHT_REPORT {
        bigint id PK
        bigint song_id FK
        bigint reporter_id FK
        bigint handled_by_id FK
        text description
        varchar status
        timestamp created_at
        timestamp handled_at
    }
```

Email/username identify an account; genre names are case-insensitively unique. Optional foreign keys include a system message's author, whisper recipient, requested song and deleted report participants.

### 4.2 Integrity and concurrency

The database enforces the rules that must hold even if application code is wrong:

| Rule | Mechanism | Requirement |
|---|---|---|
| A role is listener, musician or admin | Check constraint | FR-09 |
| A published song has confirmed rights | Check constraint (Section 5.6 tightens it) | FR-18 |
| One like per user and song | Unique pair | FR-54 |
| One follow per pair; no self-follow | Unique pair, check | FR-45 |
| An event is stored once, even if resent | Unique (user, client_event_id) | FR-53 |
| At most 10 people in a room | **Pessimistic lock** (Section 5.1) | FR-49 |
| Playlist positions never collide | Pessimistic lock and unique pair | FR-47 |
| One pending request per room/author/song | Conditional unique constraint on request messages | FR-58 |
| One participant/ban per room/user | Unique pairs | FR-49, P-FR-66 |
| Copyright-banned user is inactive | Check constraint | FR-11 |

Row locking serializes simultaneous joins; counting alone could admit an eleventh participant.

Indexes cover publication/date, song/type events, user/date events and both follow directions.

### 4.3 Deletion rules

| Deleted | Effect |
|---|---|
| Song | Likes, playlist entries and events cascade; files removed after commit |
| Album | Songs remain with a null album |
| Empty room | Marked inactive; listening events retain their context |
| Account | Follows, likes, saved items, own playlists/music, memberships, hosted rooms and authored chat cascade; surviving listening events and report identities are anonymized |

**Account deletion (P-FR-61 / FR-63, UC-29).** Password confirmation precedes the atomic deletion. Refresh tokens are blacklisted, database relations handle cleanup, and storage files are deleted after commit. The implementation currently cascades hosted rooms rather than transferring them, unlike ordinary room departure; preserving occupied rooms after host account deletion is a possible improvement. Copyright reports retain nullable reporter/handler references; reports on deleted songs cascade.

---

## 5. Behavioural Design

### 5.1 Joining a private room (UC-12)

```mermaid
sequenceDiagram
    autonumber
    actor G as Guest
    participant V as RoomViewSet
    participant S as RoomService
    participant DB as PostgreSQL
    participant E as RoomEvents
    actor H as Host

    G->>V: POST /api/rooms/3/join/ (invite)
    V->>S: join_room(3, user, invite)
    S->>DB: BEGIN, SELECT room 3 FOR UPDATE
    DB-->>S: room, now locked
    alt user is banned
        S-->>V: raise RoomBanned
        V-->>G: 403 room_banned
    else invite is wrong
        S-->>V: raise RoomPrivate
        V-->>G: 404 room_private
    else invite is correct
        S->>DB: SELECT COUNT(*) of participants
        DB-->>S: count
        alt count is 10
            S-->>V: raise RoomFull
            V-->>G: 409 room_full
        else auto-approve is on
            S->>DB: INSERT participant, COMMIT
            S->>E: participant_joined
            E-->>H: WebSocket participant.joined
            S-->>V: Room
            V-->>G: 200 room and media token
        else host approves each joiner
            S->>DB: INSERT join_request, COMMIT
            S->>E: join_request_created
            E-->>H: WebSocket join_request.created
            S-->>V: JoinRequest
            V-->>G: 202 pending
        end
    end
```

Events follow commit, preventing phantom joins. Pending users wait on WebSocket; approval rechecks capacity under lock.

### 5.2 Playing a song (UC-10)

```mermaid
sequenceDiagram
    autonumber
    actor L as Listener
    participant P as PlayerProvider
    participant Q as EventQueue
    participant V as SongViewSet
    participant A as ListeningEventCreateView
    participant DB as PostgreSQL
    participant B as Blob Storage

    L->>P: press play
    P->>V: GET /api/catalogue/songs/12/stream/
    V->>DB: Song.objects.visible_to(user)
    alt not visible to this user
        V-->>P: 404
        P-->>L: "not available"
    else visible
        V->>B: does the file exist?
        B-->>V: yes
        V-->>P: signed URL, expires_at
        P->>B: GET audio with Range header
        B-->>P: 206 Partial Content
        P->>Q: track("play")
        Q->>Q: save on device
        Q->>A: POST /api/analytics/events/
        L->>P: skip at 45 s
        P->>Q: track("skip", 45)
        Q->>A: POST /api/analytics/events/
        A->>DB: INSERT, ignored if already stored
    end
```

A 45-second skip counts as a play. Expired URLs are refreshed, preserving position.

### 5.3 Synchronized playback (UC-14)

Web and mobile join the Go media server using short-lived room tokens. The room WebSocket carries commands, not audio or continuously sampled position. The media server runs ffmpeg and shares Opus frames; its data channel reports timing and synchronization state.

```mermaid
sequenceDiagram
    autonumber
    actor H as Host or co-host
    participant D as Django / RoomConsumer
    participant M as Go media server
    participant B as Blob Storage
    actor P as Participants
    P->>D: Join / media-token
    D-->>P: Media URL and token
    P->>M: GET ICE config, POST offer
    M-->>P: ICE servers and SDP answer
    H->>D: playback.load (song_id)
    D->>D: Check controller and song
    alt not authorized
        D-->>H: error (not_host)
    else authorized
        D->>M: POST control (load, signed URL)
        M->>B: GET audio
        B-->>M: audio
        M-->>P: Shared WebRTC audio + timing
        D-->>P: playback.changed
    end
    loop During playback
        P->>M: Receiver delay
        M-->>P: Shared delay target
    end
```

Django authenticates play/pause/seek/load and stores recovery fields (`is_playing`, `position_seconds`, `playing_since`); the media server owns live timing. Only a backend-issued control token can invoke control operations. On kick/ban, a remove command disconnects that user's media peers and revokes previously issued tokens. A legitimate later token can reconnect a kicked user. The reported staging checks include synchronized playback across networks; numerical drift against NFR-08 remains a test measurement. FR-35 listening events distinguish solo and room contexts; validation and analytics accuracy require dedicated tests.

### 5.4 State models

**A person in a room:**

```mermaid
stateDiagram-v2
    [*] --> Waiting : join, approval needed
    [*] --> Offline : join accepted, start 30 s timer (proposed)
    Waiting --> Online : host approves on open socket
    Waiting --> [*] : declined or withdrawn
    Offline --> Online : socket opens
    Online --> Offline : last socket drops, start 30 s timer
    Offline --> [*] : timer ends, leave room
    Online --> [*] : leaves
    Online --> Removed : kicked or banned
    Offline --> Removed : kicked or banned
    Removed --> [*]
```

**The room itself:**

```mermaid
stateDiagram-v2
    [*] --> Active : create, creator becomes host
    Active --> Active : host leaves, co-host first, then earliest joiner
    Active --> Closed : last person leaves
    Closed --> [*]
```

A kicked person may rejoin; a banned one cannot. The host alone moderates and delegates co-host status. On departure, the earliest co-host succeeds the host, otherwise the earliest participant. Starting a grace timer for joins without sockets and clearing stale connections on backend restart remain proposed reliability improvements.

On reconnecting, a client replaces its whole room state with the snapshot it receives, so missed events need no replay (NFR-11).

### 5.5 Room chat, whispers and song requests (UC-13, UC-24)

```mermaid
sequenceDiagram
    autonumber
    actor S as Sender
    participant C as RoomConsumer
    participant V as RoomService
    participant DB as PostgreSQL
    participant E as RoomEvents
    actor P as Participants
    S->>C: chat.send or chat.whisper
    C->>V: Validate membership, text, recipient
    alt invalid or rate limited
        V-->>C: error
        C-->>S: error with action
    else valid
        V->>DB: INSERT chat_message, COMMIT
        alt whisper
            V->>E: Sender and recipient groups only
            E-->>S: chat.message
            E-->>P: Recipient only
        else public
            V->>E: Room group
            E-->>P: chat.message
        end
    end
```

Messages are trimmed and limited to 500 characters. Snapshots include the last 50 visible messages; older messages are paginated. Whispers are filtered for both snapshot and history. This differs from FR-31's last-hour window; acceptance must clarify the history policy. The client restores failed message drafts where the error identifies the action.

```mermaid
sequenceDiagram
    actor L as Listener
    participant C as RoomConsumer
    participant R as SongRequests
    participant DB as PostgreSQL
    actor H as Host/co-host
    L->>C: song_request.create (song_id)
    C->>R: Check membership and published song
    R->>DB: Insert pending request message
    R-->>H: chat.message
    H->>C: song_request.approve or reject
    C->>R: Verify controller and pending request
    alt approve
        R->>DB: Mark queued; append QueuedSong
    else reject
        R->>DB: Mark rejected
    end
    R-->>L: song_request.updated
    R-->>H: queue.changed on queue change
```

The conditional unique constraint rejects duplicate pending requests (`already_requested`); updates after commit synchronize clients. On reconnect the snapshot includes the queue and all pending requests. Playback consumes the first queue item; concurrent end-of-track notifications are deduplicated.

### 5.6 Publishing and takedown (UC-07, UC-08, UC-22, UC-26)

```mermaid
stateDiagram-v2
    [*] --> Draft : validated upload
    Draft --> Published : rights confirmed, publish
    Published --> Draft : unpublish or takedown
    Draft --> [*] : delete
```

Uploads require type, size and content validation. FR-18 requires rights confirmation before accepting audio; the database constraint guarantees it at publication, not for drafts. This remains an acceptance gap unless upload validation enforces the earlier check.

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant V as ReportViewSet
    participant S as ModerationService
    participant DB as PostgreSQL
    A->>V: POST /api/reports/7/remove/
    V->>V: Authorize admin
    alt not admin
        V-->>A: 403
    else admin
        V->>S: Takedown
        S->>DB: BEGIN; unpublish all uploader songs
        S->>DB: Deactivate uploader; copyright_banned_at
        S->>DB: Clear affected room song; resolve open reports
        S->>DB: COMMIT
        S-->>V: result
        V-->>A: success
    end
```

A listener creates a report (UC-22); an admin may remove content or reject the complaint (UC-26). Copyright bans are permanent, unlike ordinary deactivation. Existing signed URLs may remain valid until expiry; new stream requests are denied. Open room sockets are not necessarily notified immediately, a known takedown limitation. Verify queue/ongoing playback behaviour in acceptance testing.

---

## 6. Interface Design

### 6.1 REST conventions

Resources live under `/api/`, use integer ids, `snake_case` fields, ISO 8601 times and seconds. Lists use page-number pagination (normally 20 items); history uses endpoint-specific cursors. The OpenAPI schema at `/api/docs/` is generated from code. Web clients send the session cookie and a CSRF token; mobile clients send `Authorization: Bearer`. Errors share one shape, and clients act on `code`:

```json
{ "error": { "code": "room_full", "message": "The room is full." } }
```

| Status | Meaning |
|---|---|
| 400 | Invalid input; `fields` names the problem |
| 401 / 403 | Not signed in / not allowed |
| 404 | Does not exist, or the user may not see it |
| 409 | Conflicts with current state |
| 429 / 503 | Too many requests / storage unavailable |

### 6.2 REST endpoints

| Area | Endpoints under `/api/` | Status |
|---|---|---|
| Web sign-in | `POST auth/register/`, `auth/login/`, `auth/logout/`; `GET auth/me/` | Built |
| Mobile sign-in | `POST auth/token/`, `auth/token/refresh/`, `auth/token/logout/` | Built |
| Accounts | `GET auth/users/`; `GET, PATCH auth/users/{id}/` (admin) | Built |
| Profiles, follows | `GET profiles/{id}/`; `profiles/me/`; `profiles/{id}/follow/`, `followers/`, `following/`; `me/friends/` | Built |
| Catalogue | `catalogue/songs/`, `catalogue/albums/` (CRUD, `mine/`); `songs/{id}/like/`; `songs/liked/` | Built |
| Streaming | `GET catalogue/songs/{id}/stream/`; `POST stream-urls/` (up to 50 songs) | Built |
| Search | `GET search/?q=&type=` | Built |
| Playlists | `playlists/` (CRUD); `playlists/{id}/items/` | Built |
| Rooms | `GET, POST rooms/`; `GET rooms/{id}/`; `POST rooms/{id}/join/`, `leave/`, `invite-token/`, `media-token/`; `DELETE rooms/{id}/join/` (withdraw a request) | Built |
| Analytics | `POST analytics/events/`; `GET analytics/dashboard/`, `studio/` | Built |
| Discovery | `GET analytics/browse/`, `trending/`, `recently-played/`, `history/`, `up-next/` | Built |
| Account/settings | `DELETE auth/me/`; `auth/password/`, `auth/email/`; account preferences | Built |
| Reports | `POST reports/`; admin GET list/detail; `POST reports/{id}/remove/`, `reject/` | Integrated |
| Room history | `GET rooms/{id}/messages/?before={id}` | Built |
| Library | Saved items and personal library (see OpenAPI) | Built |

### 6.3 Room WebSocket

`/ws/rooms/{id}/` accepts a web session cookie or mobile `?token=`. Messages have a `type` and `payload`.

| Direction | Messages |
|---|---|
| Client → server | `ping` (25 s), `room.leave`, `join_request.approve`, `join_request.decline` |
| Client → server | `chat.send`, `chat.whisper`, `participant.kick`, `participant.ban`, `participant.cohost` |
| Client → server | `song_request.create`, `song_request.approve`, `song_request.reject`, `queue.add`, `queue.move`, `queue.remove` |
| Client → server | `playback.load`, `playback.play`, `playback.pause`, `playback.seek`, `playback.next` |
| Server → client | `room.snapshot`, `participant.joined/online/offline/left`, `participant.cohost`, `host.changed`, `room.closed`, `room.removed`, `join_request.*`, `pong`, `error` |
| Server → client | `chat.message`, `song_request.updated`, `queue.changed`, `playback.changed` |

Close codes: **4401** unauthorized, **4403** no membership or declined/removed, **4404** closed/missing room. Reconnect restores a snapshot; pending joiners receive only join-request events until admission. Errors provide `code`, `message` and optional `action`. Playback/queue/request decisions allow host or co-host; join approvals, moderation, invites and delegation remain host only.

### 6.4 Media server

| Route | Purpose |
|---|---|
| `GET /rooms/{id}/ice` | Authenticated ICE configuration; STUN/TURN |
| `POST /rooms/{id}/offer` | SDP offer/answer for WebRTC |
| `POST /rooms/{id}/control` | `load`, `play`, `pause`, `seek`, `remove`; backend only |
| `GET /rooms/{id}/state` | Playback/listener state |

The backend signs short-lived room-bound JWTs (audience `interlude-media`, listener TTL two minutes). A control token has `role: control` and is never returned to clients. ICE relay credentials expire; the VM supports direct UDP and TURN over TCP/TLS for restricted networks. HTTPS signaling and the media data channel are separate from Django's WSS room events.

### 6.5 Mobile mapping layer (WBS-14.3)

| Topic | Mobile | API | Conversion |
|---|---|---|---|
| Identifiers | String | Integer | Convert in the service |
| Durations | `durationMs` | `duration_seconds` | × 1000 |
| Tokens | One access token | Access (15 min) and refresh (30 days) | Extend `AuthSession`, refresh on 401 |
| Audio | `audioUrl` in the song | Separate stream endpoint | Request when a song loads |
| Listens | One report per listen | `play`, then `skip` or `complete` | One report becomes two events |
| Room audio | WebRTC client | ICE, SDP, control via room socket | Native development build (WBS-14.5) |

---

## 7. User Interface Design

### 7.1 Principles

| Usability principle | Design |
|---|---|
| Consistency | One layout and player on every web page; tabs and mini player on main mobile screens |
| Feedback | Every screen handles loading, empty, error and content states |
| Recoverability | Errors offer a retry; deleting an account asks for confirmation |
| User guidance | Messages say what to do next, such as "The room is full" |
| Minimal effort | One tap joins a public room or plays a song |
| Accessibility | Text labels on icon buttons, visible keyboard focus and a skip link on web |

Dark/violet theme; mobile tokens: background `#0B0B0F`, primary `#8B5CF6`, error `#F87171`; spacing 4–48 px, text 12–34 px.

### 7.2 Navigation

```mermaid
flowchart LR
    SignIn["Log in / Sign up"] --> Home
    Home --> Search
    Home --> Library["Library / Playlists"]
    Home --> Rooms
    Home --> Profile
    Search --> Song["Song / Album"]
    Library --> Song
    Song --> Player["Now playing"]
    Rooms --> Create["Create room"]
    Rooms --> Room["Room page"]
    Profile --> Edit["Edit profile / Settings"]
    Profile -->|"musician"| Studio["Studio / Dashboard"]
    Profile -->|"musician profile"| Report["Report song"]
    Profile -->|"admin, web"| Reports["Copyright reports"]
```

Web uses a side menu with a bottom player bar; mobile uses four tabs (Home, Library, Rooms, Profile).

### 7.3 Screens

Analysis v4.1 Section 4 contains UI-01–UI-09 including distinct web Home, Studio, Rooms and Dashboard mockups. The current web room uses a chat-first layout, participant/request sidebar, compact now-playing panel, mute, persistent player and independent scrolling. A single active audio session avoids overlapping playback across tabs. The following distinguishes baseline scope from additional mobile integration.

| Screen | Use cases | Web | Mobile |
|---|---|---|---|
| Sign up, login/logout (UI-01/02) | UC-02, UC-03, UC-27 | Built | Integrated core |
| Home/search (UI-03/04) | UC-09 | Built | Integrated core |
| Now playing (UI-05) | UC-10, UC-23 | Built | Integrated core |
| Playlists, library | UC-21 | Built | Extended scope |
| Profile/settings (UI-06) | UC-05/06/20/29 | Built | Extended scope |
| Studio and upload (UI-07) | UC-07/08 | Built; recheck upload rules | Extended scope |
| Rooms (UI-08) | UC-11/12/28 | Integrated | Extended scope |
| Live room: chat, requests, playback | UC-13/14/24/25 | Integrated | Room audio integrated; device checks |
| Dashboard (UI-09) | UC-16 | Built | Extended scope |
| Report / admin review | UC-22/26 | Integrated | Web baseline |

FR-40–FR-42 define native core; Plan v4 adds social, library and rooms. Extended flows require separate acceptance.

---

## 8. Quality Attributes

### 8.1 Values fixed by this document

| Value | Decision |
|---|---|
| Password (FR-04) | At least 8 characters; not common, not only digits, not similar to the username or e-mail |
| Audio (FR-17) | MP3, WAV, OGG, FLAC or M4A; at most 50 MB |
| Images (FR-17) | JPEG, PNG or WebP; at most 5 MB |
| Recently played (FR-55) | 10 distinct songs |
| Deleted musician (FR-63 / P-FR-61) | Music removed; surviving listening events anonymized |
| Browsers | Latest two versions of Chrome, Edge, Firefox and Safari (*proposed*). Drift alignment needs Chrome or Edge |

### 8.2 Security

| Threat | Response | Status |
|---|---|---|
| Stolen password database | Argon2 hashes | Built |
| Acting beyond one's role | Access denied by default; role and ownership checked on the server | Partial: some published catalogue reads permit guests; verify protected read/search rules against NFR-02 and the baseline |
| Cross-site request forgery | CSRF token; WebSocket origin check | Built |
| Media leaking | Private container, random file names, URLs valid for one hour | Built |
| Malicious upload | Extension, size and content checked on the server | Built |
| Uninvited room guests | Random invite token that the host can regenerate | Built |
| Stolen mobile token | 15-minute access token; refresh token replaced on each use | Built |
| Access token used after sign-out (FR-07) | Give each token a session id and refuse ended sessions (*proposed*) | Planned |
| Password guessing | Rate limit on sign-in | Planned |
| Interception, leaked secrets | HTTPS and WSS in production; secrets only in environment variables | Built |

**Permissions in the target design:**

| Action | Guest | Listener | Musician | Admin |
|---|:---:|:---:|:---:|:---:|
| Register, sign in | ✓ | – | – | – |
| Play, search, like, follow, playlists, rooms | – | ✓ | ✓ | ✓ |
| Music / queue control | – | host/co-host | host/co-host | host/co-host |
| Admit, moderate, delegate | – | host | host | host |
| Upload and edit music | – | – | own | remove infringing content |
| See statistics | – | – | own | – |
| Manage accounts and reports | – | – | – | ✓ |

### 8.3 Performance

| Target | Design | Evidence so far |
|---|---|---|
| API < 500 ms (NFR-06) | Indexes; like counts as subqueries, avoiding a query per song | Not measured |
| Chat < 300 ms (NFR-07) | WebSocket delivery | Staging functional check; latency not quantified |
| Drift < 500 ms (NFR-08) | Shared packets, delay alignment | 21–26 ms reported in earlier local tests; Azure audio functional, formal drift measurement pending |
| Playback < 2 s (NFR-09) | Audio direct from storage; queue URLs fetched in one call | Not measured |

Cold starts can exceed targets; keep one replica warm for testing/demo.

### 8.4 Reliability and privacy

| Event | Response |
|---|---|
| Connection drops | Automatic reconnection; 30 seconds before the user leaves the room |
| Device offline | Events wait on the device and are sent once each |
| App closed mid-song | Player offers to resume |
| Backend restarts | Clients reconnect; stale connections are cleared at start-up (planned, Section 5.4) |

Musicians see totals, never listeners (NFR-14). Search and profiles never show e-mail addresses. Listening status targets mutual friends and respects the account privacy toggle. No data goes to an external AI service (NFR-15). Demo audio is self-produced, royalty-free or licensed (NFR-16). Budget monitoring is a project constraint.

### 8.5 Testability

Backend tests cover ASGI and WebSockets; CI requires 70% coverage. Mobile services accept fakes and media tests use WebRTC clients. Team-reported staging regression checks (17–18 December) included room roles, private/public admission, moderation, requests, playback and reports. Functional connectivity is not evidence of load, latency or drift compliance.

---

## 9. Requirements Traceability

### 9.1 Functional requirements

| Requirement (Analysis unless prefixed P-) | Use cases | Designed in | Status |
|---|---|---|---|
| FR-01 Layout | UC-09 | 7.2 | Built |
| FR-03–FR-06 Registration, sign-in | UC-02/03 | 6.2, 8.1 | Built |
| FR-07 Sign-out | UC-27 | 8.2 | Partial: access token lifetime |
| FR-08 Room authentication | UC-12 | 6.3 | Built |
| FR-09/10 Roles, accounts | UC-04 | 8.2 | Built |
| FR-11/52 Copyright | UC-22/26 | 4.1, 5.6 | Integrated; active streams caveat |
| FR-12/13 Profiles | UC-05/06 | 6.2 | Built |
| FR-14–FR-19 Publish/upload | UC-07/08 | 4.1, 5.6 | Partial: album genre and confirmation gaps |
| FR-20/21 Search/browse | UC-09 | 6.2 | Built |
| FR-22/55/56 Home lists | UC-09 | 6.2, 7.3 | Built; integration checks |
| FR-23–FR-25 Player | UC-10 | 5.2 | Built |
| FR-26–FR-29 Rooms/presence | UC-11/12/28 | 5.1, 5.4 | Integrated |
| FR-30/31 Chat | UC-13 | 4.1, 5.5 | Integrated; history policy differs |
| FR-32–FR-34 Sync playback | UC-14 | 5.3, 6.4 | Integrated; co-host extension |
| FR-35/36 Events/plays | UC-10/14/16 | 5.2, 5.3 | Built; room attribution verify |
| FR-37–FR-39 Dashboard/privacy | UC-16 | 6.2, 8.4 | Built |
| FR-40–FR-42 Mobile core | UC-03/09/10/27 | 3.4, 6.5 | Integrated; device checks |
| FR-44 Optional AI | UC-19 | 1.1 | Out of v1.0 design |
| FR-45/46 Follow | UC-20 | 6.2 | Built |
| FR-47/48 Playlists | UC-21 | 6.2 | Built |
| FR-49–FR-51/57, P-FR-65 Access | UC-11/12 | 5.1 | Integrated; invite policy |
| FR-53 Recovery | UC-10 | 8.4 | Built (web) |
| FR-54 Likes | UC-23 | 4.2 | Built |
| FR-58 Song requests | UC-24 | 4.1, 5.5, 6.3 | Integrated |
| FR-59 Activity | UC-20 | 8.4 | Designed; privacy verify |
| FR-60 Live rooms | UC-12 | 6.2 | Built; live counts verify |
| FR-63/P-FR-61 Account deletion | UC-29 | 4.3 | Built |
| P-FR-62 Settings | UC-05 | 4.1, 6.2 | Built |
| P-FR-63/64 Up-next/history | UC-09/10 | 6.2 | Built (API) |
| FR-62/P-FR-66 Moderation | UC-25 | 4.1, 5.4, 6.3 | Integrated |
| FR-61/P-FR-67 Whispers | UC-13 | 5.5, 6.3 | Integrated |
| FR-64 Optional preloading | UC-10 | 3.4 | Design; device verification |

### 9.2 Non-functional requirements

| Requirement | Designed in | Verification |
|---|---|---|
| NFR-01–NFR-05 Security | 8.2 | Permission tests, config review; NFR-01 room passwords superseded by invites |
| NFR-06–NFR-09 Performance | 8.3 | Load and timing measurements on Azure |
| NFR-10 Usability | 7.1 | Five peer walkthroughs |
| NFR-11/12 Reliability | 5.4, 8.4 | Disconnect and error tests |
| NFR-14/15 Privacy | 8.4 | API response and data-flow review |
| NFR-16 Copyright | 5.6, 8.4 | Dataset rights review |
| NFR-17 Portability | 3.4, 6.5 | Device/emulator test |

**Delivery traceability (not product requirements):** WBS-1.2 CI (former FR-02), WBS-16.1 release/deployment (former FR-43), WBS-15.x and WBS-17.x review, test coverage, documentation and maintainability (former NFR-13); cloud-budget tracking under WBS-16.1.

---

## 10. Design Risks

| Risk | Effect | Response |
|---|---|---|
| Restrictive network / relay outage | Room audio unavailable | TURN, retry, verify direct and relay (R-10 fallback per Plan) |
| Cold start or media restart | Playback delay / stale state | Warm demo replica, recovery checkpoint, full reconnect snapshot |
| Guest catalogue access or lingering token | Baseline access gap | Permission regression and session revocation review |
| Copyright URL already issued | Temporary continued access | Short-lived links; verify takedown and room state |
| Multiple clients send end-of-track | Double advancement | Server-side deduplication and single-tab audio |
| Late mobile or optional features | Demo scope risk | Prioritize core journeys and preserve Plan v4 cut order |
