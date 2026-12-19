# Software Engineering: Requirements Specification

## Cover Page

Field|Details
---|---
**Course**|BLG 411E Software Engineering
**Report name**|Requirements Specification
**Project title**|Interlude Music App
**Group name / number**|Nova
**Group members**|Şevval Tüfekçi — 150230079, Lara Doğan — 150250706, Sudenaz Hasret — 150230072, M. Kağan Temur — 150230093, Efe Arda Demir — 150240078, Ahmet Taha Angın — 150230034
**Instructor**|Ayşe Tosun Kühn
**Submission date**|2026-11-29
**Document version**|4.1

---

## Change Log

Version|Date|Author(s)|Section(s) affected|Change type|Description of change
---|---|---|---|---|---
1.0–3.0|2026-11-02 onward|Group Nova|All|Added|Earlier versions (repository history).
4.0|2026-11-28|Group Nova|2.1, 3.1–3.4|Updated|Friends replaced by one-directional follow (FR-45, FR-46), as in Project Plan v3.
4.0|2026-11-28|Group Nova|2.1, 3.2–3.4|Added|FR-54–FR-60 from Plan v3, FR-61–FR-64 from team meetings, UC-23–UC-25.
4.0|2026-11-28|Group Nova|4, 5|Added|User Interface Model (app screenshots) and Flow Diagrams sections.
4.0|2026-11-28|Group Nova|All|Updated|Shortened to the 7,500-word limit; diagram sources removed.
4.1|2026-12-17|Group Nova|2–5|Updated|Addressed review: actor-goal use cases, structured use case tables, technology-independent product requirements, explicit web UI models, and consistent DFD entities.

---

## 1. Introduction

**Project overview.** Interlude is a social music platform for music discovery, synchronized listening rooms and chat, follows, likes, playlists, listening status, musician analytics and core mobile playback. An AI discovery assistant is optional.

**Purpose.** Define verifiable product requirements for design, testing and acceptance; task, deliverable and WBS IDs reference Project Plan v3.

**Structure.** Requirements (2), use cases (3), user interface (4), data and flow models (5). The cover records the original submission; the change log records revisions.

**Priority scale.** *Must* = required for release v1.0; *Should* = planned for v1.0 but may be cut at the 11.12 checkpoint without breaking a deliverable; *Could* = optional scope.

---

## 2. System Requirements

### 2.1 Functional Requirements

Requirement ID|Related task ID(s)|Related deliverable ID(s)|Functional requirement (natural language)|Priority|Verification / acceptance condition
---|---|---|---|---|---
FR-01|T-01|D-05|The web app shall provide a shared layout (header, navigation, player bar) and routing to every page permitted for the user's role.|Must|Per-role routing test.
FR-03|T-02|D-01, D-05|The system shall let a guest register with username, e-mail, password and account type (listener or musician).|Must|Account created with chosen role.
FR-04|T-02|D-01, D-05|The system shall reject a registration with a used username/e-mail, malformed e-mail or policy-violating password, naming the invalid field.|Must|No account; field message per case.
FR-05|T-02|D-01, D-05|The system shall authenticate valid credentials and provide role-appropriate access.|Must|An authenticated user can access only permitted features.
FR-06|T-02|D-01, D-05|The system shall reject invalid credentials with a generic message that does not reveal which field was wrong.|Must|Same error for both cases.
FR-07|T-02|D-01, D-05|The system shall end authenticated access on logout.|Must|The previous session cannot access protected features.
FR-08|T-02, T-10|D-01, D-03|The system shall allow real-time room access only to authenticated users and refuse unauthorized access.|Must|Unauthenticated room access is refused.
FR-09|T-03|D-01|The system shall assign each account one role (listener, musician, admin) and enforce permissions for every protected action.|Must|Role-by-action authorization tests; unauthorized actions refused.
FR-10|T-03|D-01|The system shall let an admin list users, change roles and deactivate/reactivate accounts; deactivated users cannot log in.|Should|New role applies; deactivated login fails.
FR-11|T-03, T-05|D-01, D-02|An admin shall remove copyright-violating content from all views and deactivate its uploader, with no reactivation request option.|Should|Item absent; uploader login fails.
FR-12|T-04|D-01, D-05|The system shall let a user view and edit their own profile (display name, bio, picture), and prevent editing another user’s profile.|Must|Own edit saved; other profile edit denied.
FR-13|T-04|D-01, D-05|The system shall give every musician a public profile with their albums and songs.|Must|All releases visible.
FR-14|T-05|D-02|The system shall let a musician create an album with title, cover, genre and release date.|Must|Album linked to musician.
FR-15|T-05|D-02|The system shall let a musician create a song with title, audio, genre and duration, optionally in an own album with a track number, rejecting missing fields.|Must|Missing fields rejected.
FR-16|T-05|D-02|The system shall let a musician edit and delete only their own songs and albums.|Must|Modification of others’ content is refused.
FR-17|T-06|D-02, D-07|The system shall store uploaded audio and covers securely and reject disallowed types or oversized files.|Must|Valid uploads retrievable; invalid files rejected.
FR-18|T-06|D-02|The system shall require a distribution-rights confirmation before accepting audio.|Must|Unconfirmed upload rejected.
FR-19|T-06|D-02|The system shall show an error for a failed or cancelled upload and leave no song pointing to a missing file.|Should|Simulated failure leaves no record.
FR-20|T-07|D-02, D-05|The system shall search songs, albums and musicians by keyword and group results by type.|Must|Known title found.
FR-21|T-07|D-02, D-05|The system shall let users browse songs and albums by genre with pagination.|Should|Filter and paging correct.
FR-22|T-07|D-05|The homepage shall show the newest songs and albums.|Should|New song listed.
FR-23|T-08|D-02|The system shall provide authorized, time-limited track playback with seeking support.|Must|Seeking works; expired or unauthorized media access is refused.
FR-24|T-08|D-02, D-05|The player shall provide play, pause, seek and volume, showing title, musician, cover and elapsed/total time.|Must|Controls and metadata correct.
FR-25|T-08|D-05|The player shall keep a queue with add, next and previous, auto-playing the next track.|Must|Queue plays in order.
FR-26|T-09|D-03, D-05|The system shall let a user create a named listening room and become its host.|Must|Creator marked host.
FR-27|T-09|D-03, D-05|The system shall list active rooms (name, host, participants, current track) and let users join public rooms without a password.|Must|Second user joins.
FR-28|T-09|D-03|When the host leaves, the host role shall pass to another participant; the room closes when empty.|Should|Multi-client test.
FR-29|T-10|D-03, D-05|The system shall update each room's participant list for everyone in real time on join, leave or disconnect.|Must|Shown on all clients.
FR-30|T-10|D-03, D-05|The system shall deliver a room chat message to all participants with sender name and time.|Must|Only that room receives the public message.
FR-31|T-10|D-03|The system shall store chat messages and show joiners the last hour of messages.|Should|Older messages hidden.
FR-32|T-11|D-03|The host shall select, play, pause and seek a track; participants shall hear synchronized audio following the host’s controls.|Must|Playback stays within NFR-08 drift.
FR-33|T-11|D-03|A participant joining during playback shall start at the current track and position.|Must|Late joiner in sync.
FR-34|T-11|D-03|The system shall accept room playback commands only from the host.|Must|Non-host command ignored.
FR-35|T-12|D-04|The system shall record a listening event (track, listener, time, context) for every play start, skip and completion.|Must|One correct event per action.
FR-36|T-12|D-04|The system shall aggregate events into play counts, rankings and plays over time, counting a play only after 30 s of listening.|Must|Known dataset; < 30 s not counted.
FR-37|T-13|D-04, D-05|The musician dashboard shall show total plays, plays and likes per track, top tracks and a plays-over-time chart.|Must|Expected figures shown.
FR-38|T-13|D-04, D-05|The dashboard shall be filterable by time range.|Should|Figures follow range.
FR-39|T-13|D-04|The system shall show only aggregate analytics for the requesting musician’s own tracks, without listener identities.|Must|Access to another musician’s private statistics is denied.
FR-40|T-14|D-06|The mobile app shall support login and logout with the same account as the web app.|Must|Web account can sign in and sign out on mobile.
FR-41|T-14|D-06|The mobile app shall support catalogue search and browsing.|Must|A known song is found and its details can be viewed.
FR-42|T-14|D-06|The mobile app shall play tracks with play, pause and seek.|Must|A signed-in mobile user can search for and play a track, pause and seek.
FR-44|T-18|D-10|*(Optional)* An assistant shall answer natural-language requests with catalogue-only suggestions linking to playable items.|Could|If approved: catalogue items only.
FR-45|T-04|D-01, D-05|The system shall let a user follow or unfollow another user from their profile, one-directionally and without approval.|Must|Follow appears instantly.
FR-46|T-04|D-01, D-05|The system shall show each user's followers and following lists.|Must|Lists match records.
FR-47|T-08|D-02, D-05|The system shall let a user create, rename, delete and play playlists and add or remove songs in order.|Must|Order kept on playback.
FR-48|T-04, T-08|D-01, D-05|A playlist owner shall choose whether it is displayed on their public profile; others see only displayed playlists.|Must|Unmarked playlist hidden.
FR-49|T-09|D-03|A room shall hold at most 10 participants; further joins are rejected.|Must|11th user rejected.
FR-50|T-09|D-03, D-05|The creator shall choose public or private; a private room requires the creator's password.|Should|Password required.
FR-51|T-09|D-03, D-05|Users shall search rooms by name and join a private room with its correct password.|Should|Wrong password rejected.
FR-52|T-03, T-04|D-01, D-05|Each musician profile shall offer a copyright report (song and description), listed for admins.|Must|Report visible to admin.
FR-53|T-08, T-12|D-02, D-04|The system shall log the current track and position, send offline events once on reconnection, and offer to resume at the saved position.|Must|Resume offered; events stored once.
FR-54|T-05, T-07|D-02, D-05|Users shall like or unlike songs (once per song), see like counts and list liked songs.|Must|Second like rejected.
FR-55|T-07, T-12|D-02, D-05|The homepage shall show the user's most recently played distinct songs, derived from listening events.|Should|Last played song first.
FR-56|T-07, T-12|D-02, D-05|The homepage shall show "Trending this week": the most played songs of the last 7 days, excluding removed content.|Should|Matches known dataset.
FR-57|T-09|D-03, D-05|A private room shall have an invite link admitting eligible users without the password; regenerating it invalidates the old link.|Should|Old link refused.
FR-58|T-09, T-10|D-03, D-05|Participants shall request songs and vote once per request; the live queue is ordered by votes and the host can play the top one.|Should|Votes reorder all clients.
FR-59|T-10, T-04|D-03, D-05|Followers shall see what a user is playing or which room they are in, with *Join*, on the profile and a homepage "Following" panel, unless hidden.|Should|Hidden status not shown.
FR-60|T-10|D-03, D-05|The room list shall show a "Live now" section of public rooms with live participant count and current song.|Should|Count updates live.
FR-61|T-10|D-03, D-05|A participant shall send a private "whisper" message to another participant, visible only to the two of them.|Should|Third client never receives it.
FR-62|T-09, T-10|D-03, D-05|The host shall kick (may rejoin) or ban (may not rejoin) a participant from the participant list or a chat sender's menu.|Should|Banned rejoin refused.
FR-63|T-02, T-04|D-01, D-05|A user shall delete their own account after password confirmation, removing profile, playlists, follows and likes.|Must|Login fails; profile gone.
FR-64|T-08|D-02, D-05|*(Optional)* The player shall preload the first 10 seconds of the next queued songs.|Could|No loading delay.

**Notes.** Musicians/admins inherit permitted listener capabilities; host is a temporary room role. Public registration cannot create admins. Required native mobile scope is FR-40–FR-42; Studio, Dashboard, rooms and social workflows are web requirements. Additional mobile functionality is outside this baseline. Design Specification will define password policy, media type/size limits, recent-song count and deletion handling for musician releases/history. FR-61–FR-64 are team decisions pending WBS updates; vote-to-skip is not specified.

**Dependencies:** FR-23 → FR-17; FR-32 → FR-23, FR-29; FR-36–FR-39, FR-53, FR-55, FR-56 → FR-35; FR-48 → FR-47; FR-57 → FR-50; FR-59 → FR-45.

### 2.2 Non-functional Requirements

Requirement ID|Quality attribute|Non-functional requirement (natural language)|Applies to|Verification / measurement
---|---|---|---|---
NFR-01|Security|Account and room passwords shall be stored only as salted, one-way password hashes and never logged.|FR-03, FR-50|Password storage and logging review.
NFR-02|Security|All protected operations, including real-time room access, shall require authentication and server-side authorization.|Whole system|Direct calls without valid credentials or permission are refused.
NFR-03|Security|Production communication shall be encrypted in transit.|Whole system|Unencrypted access is refused or redirected to encrypted transport.
NFR-04|Security|Media access shall be authorized, time-limited and not expose private storage listings.|FR-17, FR-23|Expired access and anonymous listing are refused.
NFR-05|Security|The deployed system shall protect secrets from disclosure and validate uploads on the server.|Whole system|Secret-exposure review; direct invalid upload tests.
NFR-06|Performance|Catalogue and search requests shall respond in under 500 ms under demo load.|FR-20–FR-22, FR-55, FR-56|Load script, 20 simulated users on staging.
NFR-07|Performance|Chat messages, whispers and vote updates shall reach participants in under 300 ms under demo load.|FR-30, FR-58, FR-61|Multi-client timestamp test.
NFR-08|Performance|Participants' playback shall differ from the host's by less than 500 ms.|FR-32, FR-33|Measured drift.
NFR-09|Performance|Playback shall start within 2 s after pressing play.|FR-23, FR-42|Timed test on deployment.
NFR-10|Usability|Pages shall be consistent and responsive; testers shall finish core flows unaided; errors shall say what to do.|All UI|Walkthrough with 5 peer testers.
NFR-11|Reliability|Room clients shall reconnect automatically after interruptions and restore authorized presence, chat and playback state.|FR-29–FR-34|Connection-drop and recovery test.
NFR-12|Reliability|Failed uploads and streams shall show an error and leave the application usable.|FR-17, FR-19, FR-23|Error-path tests.
NFR-14|Privacy|Musicians shall see listening data only as aggregates; listening-now status only to followers, unless hidden; whispers only to the two parties.|FR-39, FR-59, FR-61|API response review.
NFR-15|Privacy|No personal data shall be transmitted to the optional external suggestion service without a documented privacy review.|FR-44|Privacy and data-flow review.
NFR-16|Legal|Only royalty-free, self-produced or appropriately licensed audio shall be used.|Media catalogue; demo|Rights and dataset review.
NFR-17|Portability|The mobile app shall run on the platform chosen in WBS-14.1 against the deployed API.|FR-40–FR-42|Device/emulator test.

**Notes.** Demo load means 20 simulated users on a staging deployment. Thresholds are from Project Plan Section 1.4 and D-08.


---

## 3. Use Cases

### 3.1 User Types

User type ID|User type / actor|Description and responsibilities|Goals / typical actions|Related requirement ID(s)
---|---|---|---|---
UT-01|Guest|Unauthenticated visitor.|Register, log in.|FR-03–FR-06, FR-40
UT-02|Listener|Registered user who listens alone or with others.|Search, play, like, follow, playlists, rooms, chat, report, delete own account.|FR-01, FR-05–FR-08, FR-12, FR-13, FR-20–FR-33, FR-40–FR-42, FR-44–FR-64
UT-03|Musician|Listener who publishes music.|Artist profile, songs/albums, uploads, dashboard.|FR-13–FR-19, FR-37–FR-39
UT-04|Room host|Room creator or successor; a role inside one room.|Control playback, play requests, manage invite link, kick/ban.|FR-26, FR-28, FR-32, FR-34, FR-57, FR-58, FR-62
UT-05|Admin|Platform administrator.|Manage roles and accounts, handle copyright reports.|FR-09–FR-11, FR-52
UT-08|Media storage service (supporting system)|Private media storage.|Supports storing files and authorized playback initiated by a user.|FR-17, FR-23
UT-09|External AI service (supporting system, optional)|Third-party suggestion service.|Supports requests initiated by a listener.|FR-44

**Access or role distinctions** (✓ allowed, *own* = own data only, — not allowed):

Action|Guest|Listener|Musician|Admin
---|---|---|---|---
Register / log in (signed out)|✓|—|—|—
Search, play, like, follow, playlists, rooms, chat, report|—|✓|✓|✓
Edit profile, delete account|—|*own*|*own*|*own*
Room playback, kick/ban, invite link|—|host only|host only|host only
Manage songs/albums, upload|—|—|*own*|remove any
Dashboard|—|—|*own*|—
Roles, deactivation, copyright reports|—|—|—|✓

Listeners are frequent, non-technical users; admins are rare, experienced users.

### 3.2 User Scenarios

#### Personas

Persona ID|Persona name|User type ID|Goals and context|Relevant needs or constraints
---|---|---|---|---
P-01|Elif, 21|UT-02, UT-04|Student who shares listening sessions with friends in other cities.|Impatient with slow pages.
P-02|Mert, 27|UT-03|Independent electronic musician.|Wants simple publishing and clear statistics.
P-03|Deniz, 30|UT-05|Administrator handling accounts and complaints.|Technically experienced.
P-04|Can, 24|UT-02|Listens mostly on his phone while commuting.|Unstable mobile connection.

#### Scenario Narratives

**SC-01 — Signing up and connecting**; **Persona:** P-01; **Related requirements:** FR-03–FR-07, FR-12, FR-45–FR-48  
Elif corrects a taken username, registers, edits her profile, follows a friend, publishes a Study playlist and logs out.

**SC-02 — Publishing a debut EP**; **Persona:** P-02; **Related requirements:** FR-13–FR-19  
Mert creates Night Shift and four songs, confirms rights, retries a rejected format and a failed upload; the EP appears on his profile.

**SC-03 — Discovering and playing music**; **Persona:** P-01; **Related requirements:** FR-20–FR-25, FR-35, FR-53–FR-56  
Elif discovers recent/trending tracks, searches, plays, likes, queues and resumes after losing connectivity.

**SC-04 — A long-distance listening night**; **Persona:** P-01; **Related requirements:** FR-26–FR-34, FR-49–FR-51, FR-57, FR-58, FR-61, FR-62  
Elif creates a private room, shares its invite, chats with synchronized late joiners, plays the top voted request, whispers and kicks a spammer. Leaving transfers hosting; an empty room closes.

**SC-05 — Checking the EP**; **Persona:** P-02; **Related requirements:** FR-36–FR-39  
Mert filters plays (≥ 30 s), likes and chart to seven days and identifies his top track without listener identities.

**SC-06 — Handling a rights complaint**; **Persona:** P-03; **Related requirements:** FR-09–FR-11, FR-52  
A listener reports a copied song. Deniz confirms infringement, removes it, deactivates uploader and promotes another user to musician.

**SC-07 — Listening on the commute**; **Persona:** P-04; **Related requirements:** FR-40–FR-42, FR-59, FR-60  
Can signs in, searches and plays on mobile; later sees and joins a followed friend’s room on web.

**SC-08 — Leaving the platform**; **Persona:** P-04; **Related requirements:** FR-63  
Can confirms password, deletes his account and cannot sign in.

**SC-09 *(optional)* — Asking the assistant**; **Persona:** P-01; **Related requirements:** FR-44  
Elif asks for "something calm for studying" and plays a suggested catalogue song.

#### User Stories Linked to the Project Plan

WBS-1.1–1.4, 11.1, 14.1, 15.x, 16.x and 17.x are internal technical or process activities without user stories; delivery traceability is maintained separately in Appendix A.

User story ID|Scenario ID|Project Plan WBS activity ID|User story|Related requirement ID(s)
---|---|---|---|---
US-01|SC-03|WBS-1.5, 13.2|As a listener, I want the same navigation everywhere so that moving around is easy.|FR-01
US-02|SC-01|WBS-2.1, 2.2|As a guest, I want to register and log in with clear errors so that I use my own account.|FR-03–FR-07
US-03|SC-06|WBS-3.1, 3.2|As an admin, I want enforced roles and account control so that access is correct.|FR-09, FR-10
US-04|SC-06|WBS-3.3|As a listener, I want to report suspected copyright violations so that an admin can review them.|FR-52
US-05|SC-01|WBS-4.1, 4.2|As a user, I want profiles for me and artists so that people recognize each other.|FR-12, FR-13
US-06|SC-01|WBS-4.3, 4.4|As a user, I want to follow people so that I keep up with them.|FR-45, FR-46
US-07|SC-02|WBS-5.1, 6.1|As a musician, I want to publish songs and albums so that listeners can play them.|FR-14–FR-19
US-08|SC-03|WBS-5.2, 7.4|As a listener, I want to like songs so that I can find favourites again.|FR-54
US-09|SC-03|WBS-7.1, 7.2|As a listener, I want to search and browse by genre so that I find music fast.|FR-20–FR-22
US-10|SC-03|WBS-7.3, 7.5|As a listener, I want recently played and trending songs so that I discover music.|FR-55, FR-56
US-11|SC-03|WBS-8.1, 8.2|As a listener, I want fast playback with seek and queue so that listening is smooth.|FR-23–FR-25, FR-64
US-12|SC-01|WBS-8.3, 8.4|As a user, I want playlists I can show so that I organize and share music.|FR-47, FR-48
US-13|SC-04|WBS-9.1, 9.2|As a listener, I want to create, join and leave rooms so that I listen with friends.|FR-26–FR-28
US-14|SC-04|WBS-9.3–9.5|As a host, I want private rooms with password or invite link so that only friends join.|FR-49–FR-51, FR-57
US-15|SC-04|WBS-9.6, 9.7|As a participant, I want to request and vote for songs so that the group chooses what plays.|FR-58
US-16|SC-04|WBS-10.1, 10.2|As a participant, I want presence, chat and whispers so that we talk about the music.|FR-29–FR-31, FR-61
US-17|SC-04|*new (meeting)*|As a host, I want to kick or ban disruptive users so that the room stays pleasant.|FR-62
US-18|SC-07|WBS-10.3, 10.4|As a user, I want to see followed users' activity and live rooms so that I can join them.|FR-59, FR-60
US-19|SC-04|WBS-11.2|As a host, I want everyone to hear the same moment so that we really listen together.|FR-32–FR-34
US-20|SC-05|WBS-12.1, 12.2|As a musician, I want reliable play counts so that my statistics are accurate.|FR-35, FR-36
US-21|SC-03|WBS-12.3|As a listener, I want to resume after disconnection so that I don't lose my place.|FR-53
US-22|SC-05|WBS-13.1|As a musician, I want charts for a chosen time range so that I see how my music does.|FR-37–FR-39
US-23|SC-07|WBS-14.2, 14.3|As a mobile listener, I want login, search and play so that I listen on the go.|FR-40–FR-42
US-24|SC-08|*new (meeting)*|As a user, I want to delete my account so that my data is removed.|FR-63
US-25|SC-09|WBS-18.1 *(optional)*|As a listener, I want suggestions from my own description so that I discover music.|FR-44
US-26|SC-06|WBS-3.3|As an admin, I want to review a submitted copyright report and resolve confirmed infringement so that violating content is removed.|FR-11, FR-52

### 3.3 Use Case Diagrams

Stick figures: actors; ellipses: actor goals; solid lines: associations; hollow triangles: generalization. External systems support user goals. Main/optional flows are in Section 3.4; mandatory actions are not «extend» relationships.

#### 3.3.1 Whole-System Use Case Diagram

![Whole-System Use Case Diagram](requirements-analysis-assets/use-cases-overview.png)

All product use cases. Specialized roles inherit Listener capabilities where authorized. Guest is the signed-out role.

#### 3.3.2 Accounts, Profiles and Social Features

![Accounts, Profiles and Social Features](requirements-analysis-assets/use-cases-accounts.png)

T-02–T-04; UC-02–UC-06, UC-20, UC-22, UC-26, UC-27, UC-29. The listener reports a potential infringement; only the admin reviews and resolves it.

#### 3.3.3 Catalogue and Media

![Catalogue and Media](requirements-analysis-assets/use-cases-catalogue.png)

T-05, T-06; UC-07, UC-08. Upload is initiated by the musician; validation, rights confirmation and storage are steps, not separate actor goals.

#### 3.3.4 Search, Playback, Likes and Playlists

![Search, Playback, Likes and Playlists](requirements-analysis-assets/use-cases-playback.png)

T-07, T-08, T-12; UC-09, UC-10, UC-21, UC-23. Listening events and recovery are system steps of playback.

#### 3.3.5 Listening Rooms and Real-time Communication

![Listening Rooms and Real-time Communication](requirements-analysis-assets/use-cases-rooms.png)

T-09–T-11; UC-11–UC-14, UC-24, UC-25, UC-28. Room hosts have the listener role plus host privileges; the host controls playback and moderation.

#### 3.3.6 Analytics and Musician Dashboard

![Analytics and Musician Dashboard](requirements-analysis-assets/use-cases-analytics.png)

T-12, T-13; UC-16. Filtering by time range is a main-flow action; aggregation is a system step.

#### 3.3.7 Mobile Application and Optional Assistant

![Mobile Application and Optional Assistant](requirements-analysis-assets/use-cases-mobile-assistant.png)

T-14, T-18; UC-03, UC-09, UC-10, UC-27 reuse the same goals on mobile (FR-40–FR-42). UC-19 is optional and not part of the required mobile subset.

### 3.4 Use Cases

Tables list numbered Actor/System main steps and separate branch-point alternatives/exceptions. UC-15 is folded into UC-10/UC-14; mobile variant UC-17 into UC-03/UC-09/UC-10/UC-27. UC-26–UC-29 identify distinct actor goals.

#### 3.4.1 Use Case Coverage Matrix

Project Plan task ID|Functional requirement ID(s)|Use case ID(s)|Scenario ID(s)
---|---|---|---
T-01|FR-01|UC-09|SC-03
T-02|FR-03–FR-08, FR-63|UC-02, UC-03, UC-12, UC-27, UC-29|SC-01, SC-04, SC-08
T-03|FR-09–FR-11, FR-52|UC-04, UC-22, UC-26|SC-06
T-04|FR-12, FR-13, FR-45, FR-46, FR-48, FR-52, FR-59, FR-63|UC-05, UC-06, UC-20, UC-21, UC-22, UC-29|SC-01, SC-06, SC-07, SC-08
T-05|FR-11, FR-14–FR-16, FR-54|UC-07, UC-23, UC-26|SC-02, SC-03, SC-06
T-06|FR-17–FR-19|UC-07, UC-08|SC-02
T-07|FR-20–FR-22, FR-54–FR-56|UC-09, UC-23|SC-03
T-08|FR-23–FR-25, FR-47, FR-48, FR-53, FR-64|UC-10, UC-21|SC-01, SC-03
T-09|FR-26–FR-28, FR-49–FR-51, FR-57, FR-58, FR-62|UC-11, UC-12, UC-24, UC-25, UC-28|SC-04
T-10|FR-08, FR-29–FR-31, FR-58–FR-62|UC-12, UC-13, UC-20, UC-24, UC-25, UC-28|SC-04, SC-07
T-11|FR-32–FR-34|UC-12, UC-14|SC-04
T-12|FR-35, FR-36, FR-53, FR-55, FR-56|UC-09, UC-10, UC-14, UC-16|SC-03, SC-05
T-13|FR-37–FR-39|UC-16|SC-05
T-14|FR-40–FR-42|UC-03, UC-09, UC-10, UC-27|SC-07
T-18 (optional)|FR-44|UC-19|SC-09

T-15–T-17 are delivery activities, not user goals (Appendix A).

#### 3.4.2 UC-02: Register an Account

Field|Description
---|---
Actors|UT-01 Guest
Traceability|T-02; FR-03, FR-04
Precondition|Guest signed out.
Main flow|1. Actor: Opens registration; enters username, email, password and role.<br>2. System: Validates fields and uniqueness.<br>3. Actor: Submits valid form.<br>4. System: Creates account; shows login.
Alternatives|**A1 Invalid input (step 2):** A1.1 System: Names invalid/used field.<br>A1.2 Actor: Corrects it; repeats step 2.
Exceptions|**E1 Failure (step 4):** E1.1 System: Reports failure; no partial account.
Postcondition|Account created.

#### 3.4.3 UC-03: Log In

Field|Description
---|---
Actors|UT-01 Guest
Traceability|T-02, T-14; FR-05, FR-06, FR-10, FR-40
Precondition|Account exists; signed out.
Main flow|1. Actor: Submits credentials.<br>2. System: Checks credentials and activation.<br>3. System: Establishes role-appropriate access.<br>4. Actor: Opens permitted home.
Alternatives|**A1 Invalid credentials (step 2):** A1.1 System: Shows generic error.<br>A1.2 Actor: Retries step 1.<br><br>**A2 Deactivated (step 2):** A2.1 System: Refuses access.
Exceptions|**E1 Service unavailable (step 2):** E1.1 System: Shows retryable error; stays signed out.
Postcondition|Authenticated session established.

#### 3.4.4 UC-04: Manage User Accounts and Roles

Field|Description
---|---
Actors|UT-05 Admin
Traceability|T-03; FR-09, FR-10
Precondition|Admin signed in.
Main flow|1. Actor: Opens user management.<br>2. System: Checks authority; lists roles/status.<br>3. Actor: Changes selected account role.<br>4. System: Validates and applies role.
Alternatives|**A1 Activation (step 3):** A1.1 Actor: Deactivates/reactivates account.<br>A1.2 System: Updates status; invalidates deactivated access.
Exceptions|**E1 Invalid/unauthorized (step 2–4):** E1.1 System: Denies change, including self-demotion.
Postcondition|Role/status updated.

#### 3.4.5 UC-05: Manage Own Profile and Privacy

Field|Description
---|---
Actors|UT-02 Listener (including UT-03 Musician and UT-05 Admin)
Traceability|T-04; FR-12, FR-59
Precondition|Signed in.
Main flow|1. Actor: Opens own profile.<br>2. System: Shows editable fields/settings.<br>3. Actor: Edits name, bio or picture; submits.<br>4. System: Validates and saves.
Alternatives|**A1 Hide status (step 3):** A1.1 Actor: Toggles visibility.<br>A1.2 System: Saves; withholds hidden status.<br><br>**A2 Invalid picture (step 4):** A2.1 System: Shows field error.<br>A2.2 Actor: Corrects input.
Exceptions|**E1 Other profile (step 4):** E1.1 System: Denies edit.
Postcondition|Own profile/preferences updated.

#### 3.4.6 UC-06: View a Musician's Profile

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-04; FR-13
Precondition|Signed in.
Main flow|1. Actor: Selects musician.<br>2. System: Shows public profile, albums and songs.<br>3. Actor: Opens album.<br>4. System: Lists album tracks.
Alternatives|**A1 Play (step 3):** A1.1 Actor: Selects song.<br>A1.2 System: Starts UC-10.<br><br>**A2 No releases (step 2):** A2.1 System: Shows empty-state message.
Exceptions|**E1 Inactive/unknown (step 2):** E1.1 System: Shows profile unavailable.
Postcondition|Public releases displayed.

#### 3.4.7 UC-07: Manage Own Songs and Albums

Field|Description
---|---
Actors|UT-03 Musician
Traceability|T-05, T-06; FR-14–FR-19
Precondition|Musician signed in.
Main flow|1. Actor: Opens Studio; chooses Create album.<br>2. System: Shows form.<br>3. Actor: Enters title, cover, genre, date; saves.<br>4. System: Validates and creates own album.<br>5. Actor: Adds song with title, audio, genre, duration, optional album/track number (UC-08).<br>6. System: Validates ownership and metadata; publishes.
Alternatives|**A1 Single (step 5):** A1.1 Actor: Omits album.<br>A1.2 System: Publishes single.<br><br>**A2 Edit/delete (step 1):** A2.1 Actor: Edits/deletes own release.<br>A2.2 System: Saves or removes it.
Exceptions|**E1 Invalid or unauthorized (step 4, 6):** E1.1 System: Shows errors or denies modification; no invalid publication.
Postcondition|Own release created/updated/deleted.

#### 3.4.8 UC-08: Upload Audio or Cover Files

Field|Description
---|---
Actors|UT-03 Musician; UT-08 Media storage service (supporting)
Traceability|T-06; FR-17–FR-19
Precondition|Editing own release.
Main flow|1. Actor: Selects file; confirms audio rights.<br>2. System: Validates type, size and rights.<br>3. System: Stores privately; reports progress.<br>4. System: Links complete upload.
Alternatives|**A1 Invalid/unconfirmed (step 2):** A1.1 System: Explains limits/confirmation.<br>A1.2 Actor: Chooses again.<br><br>**A2 Cancel (step 3):** A2.1 Actor: Cancels.<br>A2.2 System: Discards incomplete file.
Exceptions|**E1 Upload failure (step 3):** E1.1 System: Reports error; no broken reference.
Postcondition|Private valid file linked.

#### 3.4.9 UC-09: Search and Browse the Catalogue

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-01, T-07, T-12, T-14; FR-01, FR-20–FR-22, FR-41, FR-55, FR-56
Precondition|Signed in.
Main flow|1. Actor: Opens catalogue.<br>2. System: Shows browse view; web home includes recent/trending/new releases.<br>3. Actor: Enters keyword.<br>4. System: Groups song, album and musician matches.<br>5. Actor: Selects result.
Alternatives|**A1 Genre (step 3):** A1.1 Actor: Chooses genre/page.<br>A1.2 System: Displays filtered results.<br><br>**A2 No matches (step 4):** A2.1 System: Shows empty state.<br><br>**A3 No history (step 2):** A3.1 System: Omits recent list.
Exceptions|**E1 Failure (step 4):** E1.1 System: Shows retry option.
Postcondition|Catalogue matches shown.

#### 3.4.10 UC-10: Play a Track

Field|Description
---|---
Actors|UT-02 Listener; UT-08 Media storage service (supporting)
Traceability|T-08, T-12, T-14; FR-23–FR-25, FR-35, FR-42, FR-53, FR-64
Precondition|Playable song selected.
Main flow|1. Actor: Presses Play.<br>2. System: Starts authorized playback; shows metadata and records start.<br>3. Actor: Pauses, resumes, seeks or changes volume.<br>4. System: Applies controls; saves position.<br>5. System: Records completion; advances queue if available.
Alternatives|**A1 Queue (step 3):** A1.1 Actor: Adds/changes track.<br>A1.2 System: Updates queue, records skip; optionally preloads next.<br><br>**A2 Reconnect (step 1):** A2.1 System: Offers saved position.<br>A2.2 Actor: Accepts/declines.<br>A2.3 System: Restores selection; reconciles buffered events once.
Exceptions|**E1 Stream fails (step 2, 4):** E1.1 System: Shows retryable error; retains position.
Postcondition|Position and events saved.

#### 3.4.11 UC-11: Create a Listening Room

Field|Description
---|---
Actors|UT-02 Listener (becomes UT-04 Room host)
Traceability|T-09; FR-26, FR-49, FR-50, FR-57
Precondition|Signed in on web.
Main flow|1. Actor: Opens Rooms; selects Create.<br>2. System: Shows room form.<br>3. Actor: Enters name, selects public; confirms.<br>4. System: Creates room; assigns host; lists publicly.
Alternatives|**A1 Private (step 3):** A1.1 Actor: Chooses private and password.<br>A1.2 System: Creates private room and invite link.<br><br>**A2 Regenerate invite (step 4):** A2.1 Actor: Requests new link.<br>A2.2 System: Invalidates old link.<br><br>**A3 Invalid name (step 3):** A3.1 System: Requests valid name.
Exceptions|**E1 Creation failure (step 4):** E1.1 System: Reports retryable error.
Postcondition|Creator hosts new room.

#### 3.4.12 UC-12: Join a Listening Room

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-09–T-11; FR-08, FR-27, FR-29, FR-31, FR-33, FR-49–FR-51, FR-57, FR-60
Precondition|Signed in on web.
Main flow|1. Actor: Opens Rooms.<br>2. System: Displays active public rooms, hosts, counts, current songs.<br>3. Actor: Selects room.<br>4. System: Checks access, capacity and bans; admits actor; updates presence.<br>5. System: Shows last-hour public chat; syncs current playback.
Alternatives|**A1 Private (step 3):** A1.1 Actor: Searches and enters password.<br>A1.2 System: Verifies; proceeds to step 4.<br><br>**A2 Invite (step 1):** A2.1 Actor: Opens valid link.<br>A2.2 System: Skips password; proceeds to step 4.<br><br>**A3 Empty list (step 2):** A3.1 System: Offers UC-11.
Exceptions|**E1 Join denied (step 4):** E1.1 System: Explains full room, ban, invalid access/password.<br><br>**E2 Disconnect (step 5):** E2.1 System: Restores authorized state on reconnect.
Postcondition|Admitted and synchronized, or unchanged.

#### 3.4.13 UC-13: Chat in a Listening Room

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-10; FR-30, FR-31, FR-61
Precondition|Current participant.
Main flow|1. Actor: Enters and sends message.<br>2. System: Validates membership/text.<br>3. System: Stores and delivers with sender/time to room.
Alternatives|**A1 Whisper (step 1):** A1.1 Actor: Selects recipient; sends whisper.<br>A1.2 System: Delivers only to sender and recipient.<br><br>**A2 Empty (step 2):** A2.1 System: Rejects empty text.
Exceptions|**E1 Disconnect (step 3):** E1.1 System: Reports delivery failure; restores chat on reconnect.
Postcondition|Message delivered to permitted recipients.

#### 3.4.14 UC-14: Control Synchronized Room Playback

Field|Description
---|---
Actors|UT-04 Room host
Traceability|T-11, T-12; FR-32–FR-35
Precondition|Current host.
Main flow|1. Actor: Selects and plays track.<br>2. System: Verifies host; starts synchronized playback and records start/skip/completion events.<br>3. Actor: Pauses, resumes or seeks.<br>4. System: Applies controls to all within NFR-08.
Alternatives|**A1 Late join (step 2, 4):** A1.1 System: Starts newcomer at current position.<br><br>**A2 Next song (step 3):** A2.1 Actor: Selects next/top request.<br>A2.2 System: Starts selected track.
Exceptions|**E1 Non-host (step 2):** E1.1 System: Refuses command.<br><br>**E2 Interruption (step 4):** E2.1 System: Resynchronizes affected participant.
Postcondition|Participants stay synchronized.

#### 3.4.15 UC-16: View Musician Dashboard

Field|Description
---|---
Actors|UT-03 Musician
Traceability|T-12, T-13; FR-36–FR-39
Precondition|Musician signed in on web.
Main flow|1. Actor: Opens Dashboard.<br>2. System: Loads own aggregate statistics; counts plays of at least 30 seconds.<br>3. System: Shows total/per-track plays, likes, ranking and chart.<br>4. Actor: Selects range.<br>5. System: Recalculates figures.
Alternatives|**A1 No plays (step 3):** A1.1 System: Displays zero totals and empty chart.
Exceptions|**E1 Denied/unavailable (step 2, 5):** E1.1 System: Denies other musicians’ data or offers retry.
Postcondition|Only own aggregates displayed.

#### 3.4.16 UC-19: Ask the Music-Discovery Assistant (optional)

Field|Description
---|---
Actors|UT-02 Listener; UT-09 External AI service (supporting)
Traceability|T-18; FR-44
Precondition|Optional feature approved.
Main flow|1. Actor: Enters music request.<br>2. System: Processes without personal data; matches catalogue.<br>3. System: Displays playable suggestions.<br>4. Actor: Selects result.
Alternatives|**A1 No matches (step 3):** A1.1 System: Suggests rephrasing.
Exceptions|**E1 Unavailable (step 2):** E1.1 System: Shows unavailable; search remains usable.
Postcondition|Catalogue suggestions or fallback.

#### 3.4.17 UC-20: Follow Users and See Their Activity

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-04, T-10; FR-45, FR-46, FR-59
Precondition|Signed in; another profile open.
Main flow|1. Actor: Selects Follow.<br>2. System: Records directional follow; updates lists.<br>3. System: Shows permitted listening/room status.<br>4. Actor: Views profile/Following panel.
Alternatives|**A1 Unfollow (step 1):** A1.1 Actor: Selects Unfollow.<br>A1.2 System: Removes link and follower-only activity.<br><br>**A2 Hidden status (step 3):** A2.1 System: Withholds status.<br><br>**A3 Join (step 4):** A3.1 Actor: Selects Join.<br>A3.2 System: Opens UC-12.
Exceptions|**E1 Duplicate (step 2):** E1.1 System: Retains single follow.
Postcondition|Follow state and activity privacy correct.

#### 3.4.18 UC-21: Create and Manage Playlists

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-04, T-08; FR-47, FR-48
Precondition|Signed in.
Main flow|1. Actor: Creates named playlist.<br>2. System: Creates own list.<br>3. Actor: Adds ordered songs.<br>4. System: Saves order.<br>5. Actor: Selects Play.<br>6. System: Queues tracks in order.
Alternatives|**A1 Visibility (step 2):** A1.1 Actor: Sets profile visibility.<br>A1.2 System: Restricts undisplayed playlists.<br><br>**A2 Edit/delete (step 1):** A2.1 Actor: Renames, edits songs or deletes.<br>A2.2 System: Saves authorized change.
Exceptions|**E1 Invalid name/unavailable track (step 2, 6):** E1.1 System: Requests valid name or skips removed songs.
Postcondition|Playlist/order/visibility saved.

#### 3.4.19 UC-22: Report a Copyright Violation

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-03, T-04; FR-52
Precondition|Signed in; musician profile open.
Main flow|1. Actor: Opens Report copyright violation.<br>2. System: Shows song/description form.<br>3. Actor: Selects song, describes complaint; submits.<br>4. System: Validates, records report for admins; confirms receipt.
Alternatives|**A1 Missing field (step 4):** A1.1 System: Names missing field.<br>A1.2 Actor: Corrects and resubmits.
Exceptions|**E1 Failure (step 4):** E1.1 System: Reports failure without false confirmation.
Postcondition|Pending report recorded.

#### 3.4.20 UC-23: Like a Song

Field|Description
---|---
Actors|UT-02 Listener
Traceability|T-05, T-07; FR-54
Precondition|Signed in; song visible.
Main flow|1. Actor: Selects heart.<br>2. System: Records one like.<br>3. System: Updates count and Liked Songs.
Alternatives|**A1 Unlike (step 1):** A1.1 Actor: Selects active heart.<br>A1.2 System: Removes like; updates views.
Exceptions|**E1 Duplicate/removed (step 2):** E1.1 System: Preserves single like or refuses removed song.
Postcondition|Single like state/count updated.

#### 3.4.21 UC-24: Request and Vote for Room Songs

Field|Description
---|---
Actors|UT-02 Listener (participant); UT-04 Room host
Traceability|T-09, T-10; FR-58
Precondition|Current participant.
Main flow|1. Actor (participant): Requests catalogue song.<br>2. System: Adds request; shows queue.<br>3. Actor (participant): Votes.<br>4. System: Accepts one vote; broadcasts reordered queue.<br>5. Actor (host): Selects top request.<br>6. System: Starts UC-14.
Alternatives|**A1 Existing request (step 1):** A1.1 System: Keeps request; adds eligible vote.<br><br>**A2 Withdraw (step 3):** A2.1 Actor: Withdraws vote.<br>A2.2 System: Updates queue.
Exceptions|**E1 Invalid vote (step 4):** E1.1 System: Rejects duplicate/unauthorized vote.
Postcondition|Queue reflects unique votes.

#### 3.4.22 UC-25: Moderate Room Participants

Field|Description
---|---
Actors|UT-04 Room host
Traceability|T-09, T-10; FR-62
Precondition|Current host.
Main flow|1. Actor: Selects Kick on participant/sender menu.<br>2. System: Verifies host and target.<br>3. System: Removes participant; updates presence.<br>4. System: Notifies target.
Alternatives|**A1 Ban (step 1):** A1.1 Actor: Selects Ban.<br>A1.2 System: Removes and blocks future room joins.
Exceptions|**E1 Unauthorized (step 2):** E1.1 System: Refuses action.
Postcondition|Target removed; kick allows rejoin.

#### 3.4.23 UC-26: Review and Resolve a Copyright Report

Field|Description
---|---
Actors|UT-05 Admin
Traceability|T-03, T-05; FR-11, FR-52
Precondition|Admin signed in; pending report.
Main flow|1. Actor: Opens and selects pending report.<br>2. System: Shows song, description, uploader and status.<br>3. Actor: Reviews and confirms infringement/takedown.<br>4. System: Removes content from all views; deactivates uploader without reactivation request option.<br>5. System: Resolves report; confirms decision.
Alternatives|**A1 No infringement (step 3):** A1.1 Actor: Rejects report.<br>A1.2 System: Marks rejected; leaves content/account unchanged.
Exceptions|**E1 Unauthorized/failure (step 2–5):** E1.1 System: Denies access or reports incomplete decision; no false confirmation.
Postcondition|Report resolved or rejected.

#### 3.4.24 UC-27: Log Out

Field|Description
---|---
Actors|UT-02 Listener (including musicians/admins)
Traceability|T-02, T-14; FR-07, FR-40
Precondition|Authenticated session.
Main flow|1. Actor: Selects Log out.<br>2. System: Invalidates session; clears local credentials.<br>3. System: Shows sign-in screen.
Alternatives|**A1 Expired session (step 2):** A1.1 System: Clears local state; shows sign-in.
Exceptions|**E1 Offline (step 2):** E1.1 System: Clears local access; reports unconfirmed server logout.
Postcondition|Session invalidated; signed out.

#### 3.4.25 UC-28: Leave a Listening Room

Field|Description
---|---
Actors|UT-02 Listener (participant); UT-04 Room host
Traceability|T-09, T-10; FR-28, FR-29
Precondition|Current participant.
Main flow|1. Actor: Selects Leave room.<br>2. System: Removes membership; updates presence.<br>3. System: Returns actor to room list.
Alternatives|**A1 Host leaves (step 2):** A1.1 System: Transfers host role to remaining participant.<br><br>**A2 Last leaves (step 2):** A2.1 System: Closes room.
Exceptions|**E1 Disconnection (step 2):** E1.1 System: Reconciles presence.
Postcondition|Participant removed.

#### 3.4.26 UC-29: Delete Own Account

Field|Description
---|---
Actors|UT-02 Listener (including musicians/admins)
Traceability|T-02, T-04; FR-63
Precondition|Signed in.
Main flow|1. Actor: Chooses Delete account in settings.<br>2. System: Requests password.<br>3. Actor: Confirms password and deletion.<br>4. System: Validates; deletes account, profile, playlists, follows, likes; ends session.<br>5. System: Confirms; shows sign-in.
Alternatives|**A1 Cancel (step 2, 3):** A1.1 Actor: Cancels.<br>A1.2 System: Retains account.
Exceptions|**E1 Wrong password (step 4):** E1.1 System: Rejects confirmation.<br><br>**E2 Failure (step 4):** E2.1 System: Reports error; no false confirmation.
Postcondition|Account and listed personal data removed.

---

## 4. User Interface Model

Web has role-appropriate navigation and a player bar (FR-01). Compact prototypes illustrate interactions; desktop mockups show web Home, Studio, Rooms and Dashboard. Mobile acceptance covers FR-40–FR-42 only. Displayed data are illustrative.

Screen ID|Screen name|Platform in baseline|User story ID(s)|Project Plan component(s)|Related requirement or use case ID(s)
---|---|---|---|---|---
UI-01|Sign up|Web|US-02|WBS-2.2|FR-03, FR-04; UC-02
UI-02|Log in|Web / mobile|US-02, US-23|WBS-2.2, 14.2|FR-05, FR-06, FR-40; UC-03
UI-03|Home|Web|US-01, US-10, US-18|WBS-1.5, 7.5, 10.4|FR-01, FR-55, FR-56, FR-60; UC-09, UC-12
UI-04|Search|Web / mobile|US-09, US-23|WBS-7.1, 7.2, 14.3|FR-20, FR-41; UC-09
UI-05|Now playing|Web / mobile (core controls)|US-08, US-11, US-23|WBS-7.4, 8.2, 14.3|FR-24, FR-25, FR-42, FR-54; UC-10, UC-23
UI-06|Musician profile|Web|US-05, US-06|WBS-4.2, 4.4|FR-13, FR-45, FR-46, FR-52; UC-06, UC-20, UC-22
UI-07|Studio — release management|Web (musician)|US-07|WBS-5.1, 6.1|FR-14–FR-19; UC-07, UC-08
UI-08|Rooms — live room discovery|Web|US-13, US-14, US-18|WBS-9.2, 10.4|FR-26, FR-27, FR-49–FR-51, FR-60; UC-11, UC-12
UI-09|Musician dashboard|Web (musician)|US-22|WBS-13.1|FR-36–FR-39; UC-16

### 4.1 UI-01: Sign up

![Compact web sign-up prototype](requirements-analysis-assets/ui-sign-up.png)

Web signup: unique username (prototype account-name field), e-mail, password, listener/musician role; validate per FR-03–FR-04.

### 4.2 UI-02: Log in

![Compact sign-in prototype](requirements-analysis-assets/ui-log-in.png)

Shared login: role-appropriate access or generic error (FR-05, FR-06, FR-40); logout UC-27. Signup link is web-only scope.

### 4.3 UI-03: Home (web mockup)

![Desktop web home mockup](requirements-analysis-assets/ui-web-home.png)

Web Home: live rooms within capacity (FR-49), seven-day trending (FR-56), recent and new releases (FR-22, FR-55).

### 4.4 UI-04: Search

![Compact search prototype](requirements-analysis-assets/ui-search.png)

Search/browse results grouped by type (FR-20, FR-41); select to inspect/play. Extra navigation illustrates web scope.

### 4.5 UI-05: Now playing

![Compact player prototype](requirements-analysis-assets/ui-playing.png)

Web: metadata, like, seek and queue; native mobile: play, pause and seek (FR-24, FR-25, FR-42, FR-54).

### 4.6 UI-06: Musician profile

![Compact web musician profile prototype](requirements-analysis-assets/ui-musician-profile.png)

Web profile: releases, follow/unfollow, follower/following lists and copyright reports (FR-13, FR-45, FR-46, FR-52); owners enter Studio.

### 4.7 UI-07: Studio — web mockup

![Desktop Studio release management mockup](requirements-analysis-assets/ui-web-studio.png)

Web musicians create albums, upload songs, edit/delete own releases (FR-14–FR-19), or open Dashboard.

### 4.8 UI-08: Rooms — web mockup

![Desktop room discovery mockup](requirements-analysis-assets/ui-web-rooms.png)

Web room discovery: host, song, capacity, search/join/create (FR-26, FR-27, FR-49–FR-51, FR-60). Room controls: UC-12–UC-14, UC-24.

### 4.9 UI-09: Musician dashboard — web mockup

![Desktop musician analytics dashboard mockup](requirements-analysis-assets/ui-web-dashboard.png)

Web dashboard: time filter, own aggregate plays, likes, top tracks and trend; no listener identities (FR-36–FR-39).

---

## 5. Flow Diagrams

### 5.1 General Data Model

![Entity–relationship diagram](requirements-analysis-assets/entity-relationship.png)

Crow's-foot notation; PK = primary key, FK = foreign key.

- **User** (PK `id`; unique `username`, `email`; `role`, `is_active`, `hide_status`) holds accounts. **Follow** (FKs `follower_id`, `followee_id`, unique pair) links users.
- **Album** and **Song** (FK `musician_id`; Song has optional FK `album_id`, `track_no`, `is_removed`): a musician owns zero or many of each; a song is in at most one album.
- **Like** (FKs `user_id`, `song_id`, unique pair). **Playlist** (FK `owner_id`, `is_displayed`) has ordered **PlaylistItem** rows (FK `song_id`, `position`).
- **ListeningEvent** (FKs `user_id`, `song_id`, optional `room_id`; `type`, `listened_seconds`, unique `client_event_id` for idempotent resending) feeds analytics and discovery. **PlaybackState** (one per user) is the recovery log.
- **Room** (FK `host_id`; `is_private`, `password_hash`, `invite_token`) has 0–10 **RoomParticipant**, any number of **RoomBan**, **ChatMessage** (optional FK `recipient_id` for whispers) and **SongRequest** rows; each request has **Vote** rows unique per user.
- **CopyrightReport** (FKs `reporter_id`, `musician_id`, `song_id`; `status`).

**Business rules.** Deleting a user cascades to follows, likes, playlists and participations; removed songs are excluded from search, trending and playlists; banned users cannot rejoin.

### 5.2 Important Data Considerations

This section records current design decisions and interfaces, not technology constraints on the functional and non-functional requirements.

Interface or data exchange|Format or mechanism|Reason for choice|Validation or compatibility constraints
---|---|---|---
Web/mobile ↔ REST API|JSON over HTTPS with token header|Shared by both clients; native to Django REST Framework|Serializer validation; pagination
Real-time room events|Typed JSON messages over WSS (`chat`, `whisper`, `presence`, `vote`, `playback`, `kick`)|One low-latency channel per room|Token checked on connect; sender role checked
Room audio|WebRTC; offers and ICE candidates exchanged over the WebSocket|Low-latency synchronized audio|STUN/TURN on Azure; fallback per R-10
Media upload|`multipart/form-data` to the API, stored in Blob Storage|Supports large binary files with progress|Type and size checked on the server
Media streaming|Time-limited SAS URLs with HTTP range requests|Seeking without exposing storage|URL expiry; private containers
Offline events|Buffered event JSON with unique IDs, posted on reconnect|Survives disconnections|Duplicates ignored

One API serves both clients, real-time traffic avoids polling, and media access stays controlled.

### 5.3 Data Flow Diagrams

Grey: external entities; rounded: processes; split: stores; arrows: data. Levels 0/1 share entities. Level 2 decomposes 5.0: both Listener boxes denote the same entity; host is an in-room role. Media storage/AI are not direct 5.0 interfaces.

#### 5.3.1 Level 0

![DFD Level 0](requirements-analysis-assets/dfd-level-0.png)

Process 0 is the whole system. **Listeners** send credentials, searches, actions, room commands and chat, and receive tokens, catalogue data, audio and room updates. **Musicians** send metadata and files and receive statistics. **Admins** send role and report decisions. **Blob Storage** stores files and returns URLs; the optional **AI API** returns suggestions.

#### 5.3.2 Level 1

![DFD Level 1](requirements-analysis-assets/dfd-level-1.png)

Processes: 1.0 accounts/social (D1–D2); 2.0 catalogue/reports (D3, D8, media service); 3.0 search/play (D3, D4, optional AI); 4.0 listening events (D5); 5.0 rooms (D6–D7); 6.0 analytics (D4–D5).

#### 5.3.3 Level 2

![DFD Level 2 — Run listening rooms](requirements-analysis-assets/dfd-level-2.png)

Parent 5.0: 5.1 room admission (D6); 5.2 presence (D6); 5.3 chat (D7); 5.4 requests/votes (D7); 5.5 host playback (D3, 4.0); 5.6 moderation (D6, 5.2). Both Listener boxes represent the same external entity. Host-only command permissions apply to playback and moderation.

---

## Appendix A. Project and delivery traceability (not product requirements)

These are delivery commitments, not product requirements; retired identifiers remain reserved.

Former reference|Project Plan linkage|Development or delivery commitment
---|---|---
FR-02, UT-07|T-01, T-15; D-07, D-08|Run lint, tests and coverage for pull requests and require successful checks before merging into main.
FR-43|T-16; D-07|Deploy the tagged release to the agreed production environment and verify encrypted access.
NFR-12 (process portion), NFR-13|T-15–T-17; D-08|Keep main deployable; require reviewed and linted pull requests, backend coverage of at least 70%, and module documentation.
NFR-16 (cost portion)|T-16; D-07|Monitor cloud costs against the project budget, with budget alerts.

FR-02, FR-43, NFR-13 and UT-07 are retired from the product model. NFR-12 retains product reliability only. Technology choices belong to Section 5.2.
