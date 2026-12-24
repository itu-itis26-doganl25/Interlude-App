# Interlude — Web frontend foundation

**Owner:** B (Lara Doğan). Frontend foundation (WBS-1.5).

**BLG 411E · Nova · WBS-1.5** — React + TypeScript shared layout, client-side routing, and Django REST API client. This is a *foundation*, not the finished catalogue, player, chat, authentication, or analytics implementation.

## Run locally

Node.js 22.12+ (within the Node.js 22 release line), 24.x or 26+ is required. Node.js 22 is recommended to match GitHub Actions and Docker.

```bash
cd src/frontend
cp .env.example .env
npm ci
npm run dev
```

Open http://localhost:5173. Vite forwards `/api` requests to `http://127.0.0.1:8000` by default. Change `DEV_API_PROXY_TARGET` in `.env` if your Django backend runs elsewhere. If endpoints use a different URL prefix, set `VITE_API_BASE_URL` accordingly and update the proxy in `vite.config.ts` if needed. Never place secrets in `VITE_*` variables: they are exposed to the browser.

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Frontend tests are stored in `src/frontend/tests/`. Vitest is configured in `vite.config.ts`. Execute the commands above from `src/frontend`.

The dependency lockfile (`package-lock.json`) is tracked in version control. Use `npm ci` for reproducible installations and commit lockfile changes whenever dependencies are updated.

## URL contract

| Path | Future owner / feature |
| --- | --- |
| `/` | Home (catalogue team) |
| `/catalogue`, `/search?q=...` | Browse/search (catalogue team) |
| `/tracks/:trackId`, `/albums/:albumId` | Track and album details (catalogue/player team) |
| `/rooms`, `/rooms/:roomId` | Room listing, room, chat (real-time team) |
| `/playlists`, `/playlists/:playlistId` | Playlists (catalogue/player team; FR-47/48) |
| `/login`, `/register` | Authentication team (uses `AuthLayout`) |
| `/profile`, `/profile/edit`, `/musicians/:musicianId` | Profiles team |
| `/profile/followers`, `/profile/following`, `/users/:userId` | Follow/followers (profiles team; FR-45/46) |
| `/musicians/:musicianId/songs` | "All about <artist>": every published song of a musician |
| `/musicians/:musicianId/report` | Copyright-report form (profiles team; FR-52) |
| `/stats` | The user's own listening statistics, every role (analytics team) |
| `/dashboard` | Musician-only analytics (analytics team) |
| `/admin/reports` | Admin reports (auth/profiles team; FR-52) |
| Any unknown path | `NotFoundPage` |

**Protected routes (FR-01):** The base shell requires an authenticated session, dashboard allows only `musician`, and report moderation allows only `admin`. `Navigation` hides role-inappropriate entries. These tests verify UI behavior only; Django must validate every protected API and WebSocket message. To preview routes while backend auth is unfinished, set `VITE_DEV_PREVIEW_ROLE=listener` (or `musician`/`admin`) in your local `.env`; this flag is ignored by production builds and must never be treated as a real login.

**Routing implementation:** `src/app/AppRoutes.tsx` installs `AppLayout` and `AuthLayout` once. Each feature team can edit **its own** `src/features/<feature>/routes.tsx` and replace `FeaturePlaceholder` with their actual page. URL definitions and link builders live in `src/app/paths.ts`; use them instead of hard-coded route strings. This minimizes merge conflicts when multiple teammates work in parallel.

**Shared layout:** `src/layouts/AppLayout.tsx` includes responsive sidebar navigation, top search form, content outlet, reserved common player bar (`PlayerBar.tsx`), and footer. The form navigates to `/search?q=...`; fetching results is the catalogue owner's responsibility. The home screen is a temporary preview and will be replaced by the catalogue team. `src/layouts/AuthLayout.tsx` hosts login and registration separately.

**API client:** `src/lib/api/client.ts` exports `api.get/post/put/patch/delete`, `apiRequest`, and `ApiError`. Example:

```ts
import { api } from '../../lib/api/client';

type Song = { id: string; title: string };
const songs = await api.get<Song[]>('songs/', { query: { q: 'jazz' } });
// => GET /api/songs/?q=jazz
```

- The foundation deliberately **does not guess** actual Django endpoints or implement auth; agree on endpoint paths and response types before feature integration.
- JSON `data` is serialized automatically. For audio uploads, call `apiRequest('your-upload-path/', { method: 'POST', body: formData })`, which leaves multipart boundaries to the browser.
- Cookie auth uses browser cookies (same-origin by default) and sends Django's `csrftoken` cookie on unsafe methods if readable. For cross-origin cookie auth, Django CORS, credentials, and CSRF trusted origins must be configured together.
- If the auth team uses bearer access tokens, it can register an **in-memory** provider via `setAccessTokenProvider(() => accessToken)`. No token is stored in localStorage by the foundation.
- `AppRoutes` contains client-side guest/role guards. `SessionProvider` defaults to guest until the authentication owner wires it to a backend-verified session; local developer preview is explicitly opt-in. Django must still enforce server-side permissions on every request.
- The shared `PlayerBar` is a **non-interactive reserved slot**, not a music player; the WBS-8.2 owner adds play/pause/seek/queue and stream integration later. It should replace the slot content without moving the common layout.

## New feature development

1. Create your feature page in its own feature directory, e.g. `src/features/rooms/RoomPage.tsx`.
2. Replace the placeholder `element` for its path in your feature's `routes.tsx`.
3. Reuse `AppLayout`, `paths`, and `api` instead of duplicating layout or networking logic.
4. Place frontend tests in `src/frontend/tests/`, run `npm run lint && npm run typecheck && npm run test && npm run build`, and open your own PR into `development`.

## Git workflow (`development` → feature branch → PR)

Run the following **at the repository root** after cloning. Avoid working directly on `development` or `main`:

```bash
git fetch origin
git switch development
git pull --ff-only origin development
git switch -c feature/frontend-foundation
# Copy the archive's src/frontend contents to the repo's src/frontend.
git add src/frontend tests/frontend
git commit -m "feat(frontend): implement shared layout and routing (WBS-1.5)"
git push -u origin feature/frontend-foundation
```

Open a PR with **base = `development`**, **compare = `feature/frontend-foundation`**. Merge to `development` after code review and CI checks; release integration into `main` can be managed separately. The archive includes no `.git` directory, credentials, or generated build files. The pre-existing `src/frontend/.gitkeep` can be left as-is or deleted in your branch.

## GitHub tracking and course guide compliance

- Keep the WBS-1.5 task/issue assigned on the GitHub Projects board and maintain its status.
- Submit your own feature PR using your own GitHub account, with a teammate review and passing checks before merge.
- Reference the WBS and the relevant issue in the PR description; add `Closes #123` with the actual issue number only when appropriate. Customer-request issues specifically require that closing link and the exact `customer-requests` label.
- Feature PRs target `development` under the team branch workflow. The course guide prescribes **PRs to `main` plus a named release and TA review for document deliverables**; do not confuse document submission releases with feature development.
- Ensure the repository-root `README.md` lists every team member and both their development and management roles. This module README is not a substitute.
- Before merging, verify that frontend lint, build and automated tests pass in GitHub Actions.

## Requirements mapping (current RequirementsSpec.md; subject to revision)

- **WBS-1.5 / FR-01 / NFR-11:** shared responsive navigation + header + reserved player slot + role-gated client-side route shells. Tests: `tests/frontend/AppRoutes.test.tsx`.
- **FR-45/46, FR-47/48, FR-52:** placeholders/routes only (profiles, following, playlists, copyright reports). Business logic, backend and full page UI remain with their assigned owners.
- **FR-24/25 and FR-05–09:** no real playback or authentication in this deliverable. The actual streaming/player and auth workstreams integrate later.
- **FR-02 / NFR-16:** Frontend tests are located in `src/frontend/tests/`. GitHub Actions runs lint, build and automated tests with coverage reporting.
- **Release note:** `feature/frontend-foundation` PR targets `development` per the team workflow. Official **document** submissions follow the course guide's own branch/release/TA-review instructions and are separate from this feature PR.

## Important integration limitations

By default feature routes redirect to `/login` because no backend session is connected yet. This is intentional: do not ship a fake authenticated user. For local UI inspection only, set the preview role in `.env`, and do not commit that file. The auth owner should replace preview-only state with backend-verified identity and restore the originally requested route after login.

The route table is a proposed URL contract; changes to the Requirements Specification or backend URL design should be reviewed with each feature owner before updating the shared paths.

## Room Access UI (WBS-9.4)

### Features

- Public and invite-only private room creation.
- Auto-approval configuration for private rooms.
- Public room search with pagination.
- Invite token handling for room retrieval and joining.
- Join request waiting and cancellation.
- Host approval and decline controls.
- Room capacity and standardized API error handling.
- Real-time room and participant updates.

### WebSocket integration

The reusable `useRoomSocket` hook connects to `/ws/rooms/{id}/`
using same-origin session authentication.

It provides:

- Connection status tracking.
- Heartbeat messages every 25 seconds.
- Automatic reconnection with exponential backoff.
- Terminal close code handling (4401, 4403, 4404).
- Message validation and connection cleanup.
- A shared message-sending interface for room actions.

The Vite development proxy forwards `/ws/` to the Django ASGI
backend. Production uses the existing Nginx WebSocket proxy.

### Join approval workflow

1. The client submits a REST join request.
2. A 200 response indicates successful membership.
3. A 202 response indicates pending host approval.
4. The waiting client receives approval events over WebSocket.
5. The host approves or declines the request through the room socket.
6. An approved client receives a room snapshot confirming membership.

### Testing

- 10 new room access integration tests.
- 6 new WebSocket lifecycle test cases.
- 26 room tests passing.
- 79 frontend tests passing.
- Room statement coverage: 87.83%.
- WebSocket hook statement coverage: 98.51%.

### Remaining integration

- Invite link creation and sharing: WBS-9.5 (#70).
- Live authentication, WebSocket and Azure staging validation:
  WBS-15.3 (#73).
- Room audio and synchronized playback integration: WBS-11.2.
- Real-time chat and song request features are separate WBS activities.

## Room Invitation Links (WBS-9.5, FR-57)

- Host-only invitation panel for private rooms.
- Shareable links using /rooms/{id}?invite={token}.
- Clipboard integration with manual copy fallback.
- Invite link regeneration through the Room API.
- Immediate link update after successful regeneration.
- Error handling that preserves the current link on failure.
- Invitation-based access and existing capacity restrictions.

Testing:
- 6 new frontend integration tests.
- 32 room tests passing.
- 85 frontend tests passing.
- RoomInvitePanel statement coverage: 94.11%.
- Room API statement coverage: 100%.

Other open host tabs require a refresh after token regeneration.
Live browser and staging integration validation remains under WBS-15.3.

## Music Player (WBS-8.2)

Owner: B (Lara Doğan)

- Global playback provider integrated with AppLayout.
- Playback controls and ordered queue management.
- Playlist playback and add-to-playlist integration.
- Streaming API adapter and bounded stream recovery.
- Listening analytics and persistent playback restoration.
- Reusable TrackActions for catalogue integration.

See `src/features/player/README.md` for architecture,
integration instructions and remaining dependencies.

Validation:
- 62/62 player tests passed.
- 165/165 frontend tests passed.
- Player statement coverage: 93.71%.
- Frontend statement coverage: 91.32%.

Live streaming validation remains dependent on WBS-8.1.

## Dependency Security and Testing Infrastructure

Updated on December 9, 2026.

- Resolved all 15 reported frontend dependency vulnerabilities.
- Upgraded Vitest and @vitest/coverage-v8 to 5.1.2.
- Updated Node.js engine requirements.
- Configured coverage reporting for application TypeScript source files.
- Verified reproducible installation using `npm ci`.

### Validation Results

| Metric | Result |
|---|---:|
| Full dependency vulnerabilities | 0 |
| Production dependency vulnerabilities | 0 |
| Automated tests | 215/215 |
| Statement coverage | 85.06% |
| Branch coverage | 77.97% |
| Function coverage | 84.93% |
| Line coverage | 89.39% |
| TypeScript | Passed |
| Production build | Passed |
| ESLint errors | 0 |
| ESLint warnings | 2 |

Coverage values may differ from previous reports due to the Vitest migration and explicit source inclusion.

Existing deprecation and lint warnings are outside the scope of this security update.
