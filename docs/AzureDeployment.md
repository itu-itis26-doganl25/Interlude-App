# Azure Deployment — Interlude Music App

**WBS:** WBS-1.3 — Azure environment provisioning; WBS-10.1 — WebSocket deployment (#36)
**Environment:** Staging
**Region:** Germany West Central (`germanywestcentral`)
**Resource group:** `rg-interlude-dev`
**Last verified:** 13 December 2026

## 1. Overview

Interlude's web staging environment is deployed on Azure. The React frontend and Django ASGI backend run in Azure Container Apps, container images are stored in Azure Container Registry (ACR), PostgreSQL 16 runs on an Ubuntu virtual machine, and media files are stored in Azure Blob Storage.

Azure Database for PostgreSQL Flexible Server was initially considered. Provisioning `Standard_B1ms` in France Central returned `SkuNotAvailable`, so a self-managed PostgreSQL VM was selected for staging. This requires the team to manage database updates, backups and availability.

```mermaid
flowchart TD
    Browser[Web browser] -->|HTTPS / WSS| Frontend[Container App: React + Nginx]
    Frontend -->|HTTPS /api/ and WSS /ws/| Backend[Container App: Django Channels + Uvicorn]
    Backend -->|Private network / TLS / 5432| DB[Ubuntu VM: PostgreSQL 16]
    Backend -->|Azure Blob Storage API| Blob[Private media container]
    ACR[Azure Container Registry] -. Image pull .-> Frontend
    ACR -. Image pull .-> Backend
```

## 2. Azure resources

| Component | Resource / configuration |
| --- | --- |
| Resource group | `rg-interlude-dev` |
| Container registry | `interludeacr18a344b7` (Basic) |
| Container Apps environment | `interlude-env` (workload profiles, Consumption) |
| Backend Container App | `interlude-backend` |
| Frontend Container App | `interlude-frontend` |
| User-assigned managed identity | `interlude-backend-identity`, `interlude-frontend-identity` |
| Database VM | `vm-interlude`, Standard_D2s_v7, Ubuntu Server 24.04 LTS, x64 |
| VM OS disk | Standard SSD LRS |
| Virtual network | `vnet-germanywestcentral-1`, `172.16.0.0/16` |
| Database subnet | `snet-germanywestcentral-1`, `172.16.0.0/24` |
| Container Apps subnet | `snet-containerapps`, `172.16.1.0/24` |
| Network security group | `vm-interlude-nsg` |
| Storage account | `interludest18a344b7` |
| Media container | `media` |

Both Container Apps currently use one minimum and one maximum replica during integration testing. The database VM is configured for daily automatic shutdown at 23:00 Turkey Standard Time. The VM was reported deallocated after deployment testing. One backend replica was kept running temporarily during WebSocket verification, then the minimum was reported restored to zero.

## 3. Staging endpoints

| Endpoint | URL |
| --- | --- |
| Web application | https://interlude-frontend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/ |
| Health check through frontend | https://interlude-frontend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/api/health/ |
| Backend health check | https://interlude-backend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/api/health/ |
| Backend API documentation | https://interlude-backend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/api/docs/ |
| WebSocket (web proxy) | `wss://interlude-frontend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/ws/rooms/{room_id}/` |
| WebSocket (direct backend) | `wss://interlude-backend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/ws/rooms/{room_id}/` |

The backend does not define a route at `/`. A 404 response at that path is expected. The health endpoint is a liveness check only; it does not verify PostgreSQL or storage connectivity.

## 4. Database and network

PostgreSQL 16.15 was installed on the Ubuntu VM. The `16/main` cluster was verified online, and the `interlude` database and `interludeadmin` login role were created. The application role owns its database but does not require PostgreSQL superuser privileges.

The backend connects over the virtual network using private IP `172.16.0.4`, port `5432`. The VM NIC has an associated NSG. The configured database access design permits TCP 5432 from the Container Apps subnet and denies other sources. PostgreSQL is configured to listen on localhost and its private IP; remote application connections use `hostssl` and SCRAM-SHA-256 authentication. The application database URL requests TLS (`sslmode=require`); this encrypts traffic but does not enforce server identity verification. Certificate-based verification is a future hardening item.

SSH is used for administration with an RSA key. Restrict SSH ingress to approved administrator IP addresses; update the rule if an administrator's IP changes. Never expose PostgreSQL port 5432 to the public internet.

## 5. Application configuration

### Backend

The backend image uses Python 3.11 and Uvicorn, serving `config.asgi:application` on port 8000 as a non-root user. Database migrations were executed separately during initial deployment. The WebSocket deployment uses the existing Django Channels ASGI application; the migration plan on 5 December contained no pending operations.

| Environment variable | Configuration |
| --- | --- |
| `SECRET_KEY` | Container Apps secret reference: `django-secret` |
| `DATABASE_URL` | Container Apps secret reference: `database-url` |
| `AZURE_CONNECTION_STRING` | Container Apps secret reference: `storage-connection` |
| `AZURE_MEDIA_CONTAINER` | `media` |
| `DEBUG` | `False` |
| `ALLOWED_HOSTS` | Backend and frontend Container App FQDNs, comma-separated |
| `CSRF_TRUSTED_ORIGINS` | Frontend HTTPS origin |
| `REDIS_URL` | Unset for the current single-process staging deployment |

The database connection has the form `postgres://interludeadmin:<URL-encoded-password>@172.16.0.4:5432/interlude?sslmode=require`. This is a template only, not a usable credential.

### Frontend

The frontend is built with Node.js 22, React, TypeScript and Vite. A multi-stage Docker build copies the generated `dist/` files into an Nginx image. Nginx serves the SPA on port 80 and proxies `/api/` and `/ws/` to the backend over TLS. The `/ws/` location forwards HTTP/1.1 Upgrade and Connection headers and sets read and send timeouts to 300 seconds. SPA route fallback is enabled. The proxy keeps upstream TLS certificate verification enabled, using a verification depth of 3 to address the certificate-chain error found during local testing.

Deployment files:

- `src/backend/Dockerfile`
- `src/backend/.dockerignore`
- `src/frontend/Dockerfile`
- `src/frontend/.dockerignore`
- `src/frontend/nginx.conf`

The frontend API base URL is `/api`. The current Nginx configuration uses the staging backend FQDN directly. Parameterizing this address for other environments is a future improvement.

Both images are pulled using the user-assigned managed identity with the `AcrPull` role on the registry. Application secrets and SSH private keys must never be committed to the repository. The current storage integration uses a connection string; migration to scoped managed-identity access is a future improvement.

## 6. Blob Storage

The application uses one private container, `media`, with the intended blob-name prefixes `audio/` and `cover/`. The earlier standalone `audio` and `covers` containers were removed. Azure Blob Storage prefixes are not separate containers.

Upload, download and deletion of unique temporary test blobs under both prefixes were verified from the deployed backend container using its configured storage connection. The test blobs were deleted afterward. This verifies storage connectivity and access, not application-level media upload validation or playback.

## 7. Deployment and operation

Run Azure CLI and Docker commands from the local development machine, not the VM or PostgreSQL console. Authenticate with `az login` and select the appropriate subscription if necessary.

### Start and stop staging database

```bash
az vm start -g rg-interlude-dev -n vm-interlude
az vm list -d -g rg-interlude-dev -o table
```

After the VM starts, verify PostgreSQL readiness before database-dependent testing. When work is finished:

```bash
az vm deallocate -g rg-interlude-dev -n vm-interlude
az vm list -d -g rg-interlude-dev -o table
```

Expected final VM state: `VM deallocated`. This stops VM compute charges but not associated disk, registry, storage or applicable network charges. Database-dependent application features will be unavailable while the VM is off. Container Apps may still serve the frontend and liveness endpoint.

### Build and deploy a new revision

Use a fresh image tag for each deployment rather than overwriting an existing tag. Run from the repository root after reviewing the source revision and completing tests.

```bash
az acr login --name interludeacr18a344b7
TAG=$(git rev-parse --short HEAD)
REGISTRY=interludeacr18a344b7.azurecr.io
docker build --platform linux/amd64 \
  -t "$REGISTRY/interlude-backend:$TAG" src/backend
docker build --platform linux/amd64 \
  -t "$REGISTRY/interlude-frontend:$TAG" src/frontend
docker push "$REGISTRY/interlude-backend:$TAG"
docker push "$REGISTRY/interlude-frontend:$TAG"
az containerapp update -g rg-interlude-dev -n interlude-backend \
  --image "$REGISTRY/interlude-backend:$TAG" -o none
az containerapp update -g rg-interlude-dev -n interlude-frontend \
  --image "$REGISTRY/interlude-frontend:$TAG" -o none
```

The initial deployment used `v1` for both images. Both applications were updated to image tag `713876a` on 5 December 2026 and the prior `v1` tags were retained. The manual build, push and update procedure was exercised; it is not an automated release pipeline. For schema-changing releases, review migration compatibility and back up the database before updating the application; the simple update sequence is not a zero-downtime migration strategy.

### Database migrations and connectivity checks

Start the database VM first. Temporarily keep one backend replica running, then open a shell in the backend container:

```bash
az containerapp update -g rg-interlude-dev -n interlude-backend \
  --min-replicas 1 -o none
az containerapp exec -g rg-interlude-dev -n interlude-backend \
  --command /bin/sh
```

Inside the backend container:

```bash
python manage.py check
python manage.py shell -c "from django.db import connection; connection.ensure_connection(); print(connection.vendor)"
python manage.py migrate --plan
# Apply pending migrations only after reviewing the plan and backup requirements.
python manage.py migrate
python manage.py showmigrations
exit
```

Expected database vendor: `postgresql`. Applied migrations are marked `[X]`. Return the backend to scale-to-zero after testing:

```bash
az containerapp update -g rg-interlude-dev -n interlude-backend \
  --min-replicas 0 -o none
```

### Smoke tests and troubleshooting

```bash
az containerapp list -g rg-interlude-dev \
  --query '[].{Name:name,Min:properties.template.scale.minReplicas,Max:properties.template.scale.maxReplicas}' -o table
az containerapp revision list -g rg-interlude-dev -n interlude-backend -o table
az containerapp logs show -g rg-interlude-dev -n interlude-backend --tail 50
curl -i https://interlude-backend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/api/health/
curl -i https://interlude-frontend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io/api/health/
```

Expected health response: HTTP 200 and `{"status": "ok"}`. Allow for cold starts when replicas have scaled to zero. If the frontend returns 502, inspect frontend logs and upstream TLS configuration; do not disable certificate verification as a workaround.

## 8. Verification results

| Check | Result |
| --- | --- |
| Azure resources and Container Apps provisioning | Pass |
| PostgreSQL 16 service and local database login | Pass |
| Backend application startup | Pass (Uvicorn startup logged for revision `interlude-backend--0000001`) |
| Direct backend health endpoint | Pass (HTTP 200) |
| Django system check, database connectivity and migration plan | Pass (PostgreSQL; no pending migrations on 5 December) |
| Frontend image build and staging page access | Pass |
| Frontend-to-backend staging health endpoint | Exact HTTP response not recorded in the test transcript; authenticated API and WSS proxy verified |
| Storage SDK upload, download and delete under both prefixes | Pass |
| Frontend and backend scale configuration (min 0, max 1) | Verified before WebSocket tests; restoration after tests reported complete |
| VM deallocation | Verified before WebSocket tests; deallocation after tests reported complete |
| API session and JWT authentication | Pass; browser UI integration not independently verified |
| Real media upload and playback through the application | Not verified |
| WebSocket deployment (WBS-10.1) | Pass for single-replica staging; see Section 10 |
| Go WebRTC media-server deployment / STUN/TURN (WBS-11.2) | Not verified |
| Budget alert creation | Not verified |
| Database backup and restore | Not verified |

## 9. Cost control and remaining work

- Both Container Apps currently have one minimum replica for team testing. Restore minimum replicas to zero after testing. Requests can cause cold starts and incur usage-based charges.
- The VM is deallocated after testing; automatic shutdown is configured for 23:00 Turkey Standard Time. Coordinate database uptime with the team before staging tests.
- The ACR Basic registry, managed disk, Blob Storage and applicable networking resources may continue to generate charges even when compute is idle.
- Verify the monthly Azure budget alert in Cost Management. A budget alert does not automatically cap spending.
- Implement and test a secure database backup and restore process before relying on staging data. The VM OS disk is configured for deletion with the VM.
- Verify browser login and room UI integration, application-level media handling, CSRF enforcement for authenticated write requests, and WebRTC connectivity.
- Verify Redis-backed multi-replica WebSocket operation, long-duration stability and load behavior before scaling beyond the current staging architecture.

The infrastructure and core deployment are in place. Full end-to-end system verification remains dependent on the implementation and integration of the relevant modules. Do not treat this staging setup as a production-ready deployment.

## 10. WebSocket deployment — WBS-10.1

**Related issues:** #23 (parent), #36 (Azure deployment)  
**Verification date:** 5 December 2026  
**Deployed image tag:** `713876a` (backend and frontend)

### Architecture and configuration

The existing Azure Container Apps deployment was extended to support the room WebSocket implementation. A separate WebSocket VM or Daphne process was not necessary: the existing Uvicorn server serves HTTP and WebSockets through `config.asgi:application`. Django Channels uses an in-memory channel layer with one ASGI process and a maximum of one backend replica. Redis support exists in the application, but no Redis service was provisioned or tested. Configure a shared Redis channel layer via `REDIS_URL` before introducing multiple workers or replicas.

The frontend Nginx configuration includes a `/ws/` proxy location, forwards WebSocket upgrade headers, preserves upstream certificate verification and uses 300-second proxy read/send timeouts. The room protocol includes a 25-second client ping interval. Browser connections use the same-origin frontend URL and session cookie; mobile clients can use JWT access tokens with the direct backend URL. Do not include access tokens or session cookies in shared logs or documentation.

The deployed configuration permits the frontend and backend hostnames through `ALLOWED_HOSTS` and configures the frontend HTTPS origin through `CSRF_TRUSTED_ORIGINS`. The Channels session authentication middleware checks WebSocket origins against allowed hosts. The session-cookie WebSocket path and untrusted-origin rejection were verified; authenticated REST write-request CSRF enforcement was not separately tested on Azure.

Files changed for WBS-10.1:

- `src/frontend/nginx.conf`
- `src/backend/config/settings.py`
- `src/backend/.env.example`

### Deployment and verification procedure

Build and push both images as described in Section 7. Start the database VM and temporarily keep one backend replica running. Apply the frontend/backend host and trusted-origin settings together with the backend image update. From the repository root (local shell):

```bash
BACKEND_HOST=interlude-backend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io
FRONTEND_HOST=interlude-frontend.livelyocean-8c546684.germanywestcentral.azurecontainerapps.io
TAG=$(git rev-parse --short HEAD)-staging

az containerapp update -g rg-interlude-dev -n interlude-backend \
  --image "interludeacr18a344b7.azurecr.io/interlude-backend:$TAG" \
  --min-replicas 1 --max-replicas 1 \
  --set-env-vars "ALLOWED_HOSTS=$BACKEND_HOST,$FRONTEND_HOST" \
  "CSRF_TRUSTED_ORIGINS=https://$FRONTEND_HOST" -o none
```

Verify the backend revision, logs, database connection and migration plan before updating the frontend:

```bash
az containerapp update -g rg-interlude-dev -n interlude-frontend \
  --image "interludeacr18a344b7.azurecr.io/interlude-frontend:$TAG" -o none
```

Use temporary accounts and rooms to exercise HTTPS API authentication and real WSS connections from an external client. The room route is `/ws/rooms/{room_id}/`. For protocol details and application-level tests, refer to `src/backend/apps/rooms/README.md` and `tests/backend/rooms/test_presence.py`.

### Test results

Local backend regression: **341 passed, 1 skipped, 0 failed** (22.50 seconds, Python 3.11.18). Ruff: **all checks passed**. Frontend Docker build and Nginx syntax test were reported successful.

| Azure integration check | Result |
| --- | --- |
| Temporary user registration | Pass |
| JWT authentication | Pass |
| Room creation | Pass |
| Direct backend WSS connection | Pass |
| Direct backend room snapshot | Pass |
| Direct backend ping/pong | Pass |
| Frontend proxy WSS connection | Pass |
| Frontend proxy room snapshot | Pass |
| Frontend proxy ping/pong | Pass |
| Session login through frontend | Pass |
| Authenticated session API | Pass |
| Session cookie WSS authentication | Pass |
| Anonymous connection rejection (4401) | Pass |
| Invalid JWT rejection (4401) | Pass |
| Non-participant rejection (4403) | Pass |
| Untrusted origin rejection (HTTP 403) | Pass |
| Participant joined event | Pass |
| Participant online event | Pass |
| Participant offline event | Pass |
| Reconnection | Pass |
| Reconnection snapshot | Pass |

All **21 recorded basic and advanced Azure integration checks passed** (9 basic and 12 advanced). These checks were performed using Python HTTP and WebSocket clients against the deployed HTTPS/WSS endpoints, not a browser UI.

### Cleanup and cost management

Three temporary test users and two temporary test rooms were identified for cleanup. Their deletion, restoration of backend minimum replicas to zero and VM deallocation were reported complete after the tests. Recheck the actual Azure resource state using the commands in Section 7 before relying on the cost-control settings. Disk, registry, storage and applicable network charges may remain.

### Limitations and follow-up

- The verified deployment is single-replica staging. Redis-backed multi-worker/multi-replica operation and revision-transition behavior were not tested.
- Long-duration connections, load testing, and recovery after a process or replica restart remain unverified. An in-memory channel layer cannot share events across processes.
- Host handover and grace-period expiration are covered by local tests but were not independently verified on Azure.
- The room WebSocket deployment is distinct from the Go WebRTC media server and STUN/TURN deployment (WBS-11.2).
- Browser UI integration, backup and restore, and budget alert verification remain outstanding.

The WBS-10.1 deployment functionality is verified for the current single-process, single-replica staging configuration. Production readiness is outside the scope of these checks.


---

## 11. Azure subscription migration

**Verification date:** 13 December 2026
**Status:** Infrastructure migration completed
**Environment:** Staging
**Deployed revision:** `864fcec-staging`

Sections 8 and 10 contain historical verification results
from the initial deployment on 5 December 2026.

### Current infrastructure

| Component | Configuration |
| --- | --- |
| Resource group | `rg-interlude-dev` |
| Region | `germanywestcentral` |
| Container registry | `interludeacr18a344b7` |
| Storage account | `interludest18a344b7` |
| Media container | `media` |
| Virtual machine | `vm-interlude` |
| Migration snapshot | `interlude-migration-snapshot` |
| Backend identity | `interlude-backend-identity` |
| Frontend identity | `interlude-frontend-identity` |
| Container Apps environment | `interlude-env` |
| VM public IP | `4.184.142.165` |
| Media server hostname | `interlude-media18a344b7.germanywestcentral.cloudapp.azure.com` |
| Backend replicas | Min 1, max 1 during testing |
| Frontend replicas | Min 1, max 1 during testing |

### Migration procedure

- Backed up PostgreSQL and infrastructure configurations.
- Created migration snapshot and replacement resources.
- Restored PostgreSQL and verified database contents.
- Migrated and verified all 13 media blobs.
- Recreated Container Apps and registry configurations.
- Updated media server networking, DNS and TLS settings.
- Verified backend and frontend revision health.
- Deleted the old staging resource group.
- Built and deployed development commit `864fcec`.
- Applied the new Django database migrations.

### Post-migration verification

| Check | Result |
| --- | --- |
| Old staging resource group deleted | Pass |
| New Azure resources | 14 resources verified |
| PostgreSQL connectivity | Pass |
| Database content comparison | Pass; login and session changes observed |
| Blob Storage migration | Pass (13/13) |
| Backend revision | Healthy, 100% traffic |
| Frontend revision | Healthy, 100% traffic |
| Latest frontend assets | Verified |
| Room database migrations | Applied |
| Browser room creation | Pass |
| Multi-user room participation | Pass (3 users) |
| Room Chat UI | Pass |
| Real-time message delivery | Pass |
| Latest Go media server deployment | Pending WBS-11.2 |
| Full WebRTC and TURN relay verification | Pending WBS-11.2 |

### Cost management

Keep the VM and Container Apps available during scheduled
team integration testing only.

After testing, restore Container Apps minimum replicas to
zero and deallocate the VM.

Review the migration snapshot retention policy after final
verification. The snapshot, managed disk, registry, storage
and applicable networking resources may incur ongoing costs.

Verify budget alerts and subscription costs in Azure Cost
Management. Cost verification must not be inferred from
successful resource deletion alone.

### Security and operational notes

- Never commit credentials, connection strings or SSH keys.
- Restrict SSH access to approved administrator addresses.
- Keep PostgreSQL inaccessible from the public internet.
- Review media ingress rules before cross-network WebRTC tests.
- Retain verified database backups securely.
- Verify scheduled shutdown settings in the new subscription.
