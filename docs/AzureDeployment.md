# Azure Deployment — Interlude Music App

**Owner:** B (Lara Doğan).

**WBS:** WBS-1.3 — Azure environment provisioning  
**Environment:** Staging  
**Region:** Germany West Central (`germanywestcentral`)  
**Resource group:** `rg-interlude-dev`  
**Last verified:** 4 December 2026

## 1. Overview

Interlude's web staging environment is deployed on Azure. The React frontend and Django ASGI backend run in Azure Container Apps, container images are stored in Azure Container Registry (ACR), PostgreSQL 16 runs on an Ubuntu virtual machine, and media files are stored in Azure Blob Storage.

Azure Database for PostgreSQL Flexible Server was initially considered. Provisioning `Standard_B1ms` in France Central returned `SkuNotAvailable`, so a self-managed PostgreSQL VM was selected for staging. This requires the team to manage database updates, backups and availability.

```mermaid
flowchart TD
    Browser[Web browser] -->|HTTPS| Frontend[Container App: React + Nginx]
    Frontend -->|HTTPS /api/| Backend[Container App: Django + Uvicorn]
    Backend -->|Private network / TLS / 5432| DB[Ubuntu VM: PostgreSQL 16]
    Backend -->|Azure Blob Storage API| Blob[Private media container]
    ACR[Azure Container Registry] -. Image pull .-> Frontend
    ACR -. Image pull .-> Backend
```

## 2. Azure resources

| Component | Resource / configuration |
| --- | --- |
| Resource group | `rg-interlude-dev` |
| Container registry | `interludeacr26` (Basic) |
| Container Apps environment | `interlude-env` (workload profiles, Consumption) |
| Backend Container App | `interlude-backend` |
| Frontend Container App | `interlude-frontend` |
| User-assigned managed identity | `interlude-backend-identity` (shared for ACR image pulls) |
| Database VM | `vm-interlude`, Standard_D2s_v7, Ubuntu Server 24.04 LTS, x64 |
| VM OS disk | Standard SSD LRS |
| Virtual network | `vnet-germanywestcentral-1`, `172.16.0.0/16` |
| Database subnet | `snet-germanywestcentral-1`, `172.16.0.0/24` |
| Container Apps subnet | `snet-containerapps`, `172.16.1.0/24` |
| Network security group | `vm-interlude-nsg` |
| Storage account | `interludestorage26` |
| Media container | `media` |

Both Container Apps use 0.25 vCPU, 0.5 GiB memory, zero minimum replicas and one maximum replica. The database VM is configured for daily automatic shutdown at 23:00 Turkey Standard Time. The VM was deallocated after deployment testing.

## 3. Staging endpoints

| Endpoint | URL |
| --- | --- |
| Web application | https://interlude-frontend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/ |
| Health check through frontend | https://interlude-frontend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/api/health/ |
| Backend health check | https://interlude-backend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/api/health/ |
| Backend API documentation | https://interlude-backend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/api/docs/ |

The backend does not define a route at `/`. A 404 response at that path is expected. The health endpoint is a liveness check only; it does not verify PostgreSQL or storage connectivity.

## 4. Database and network

PostgreSQL 16.15 was installed on the Ubuntu VM. The `16/main` cluster was verified online, and the `interlude` database and `interludeadmin` login role were created. The application role owns its database but does not require PostgreSQL superuser privileges.

The backend connects over the virtual network using private IP `172.16.0.4`, port `5432`. The VM NIC has an associated NSG. The configured database access design permits TCP 5432 from the Container Apps subnet and denies other sources. PostgreSQL is configured to listen on localhost and its private IP; remote application connections use `hostssl` and SCRAM-SHA-256 authentication. The application database URL requests TLS (`sslmode=require`); this encrypts traffic but does not enforce server identity verification. Certificate-based verification is a future hardening item.

SSH is used for administration with an RSA key. Restrict SSH ingress to approved administrator IP addresses; update the rule if an administrator's IP changes. Never expose PostgreSQL port 5432 to the public internet.

## 5. Application configuration

### Backend

The backend image uses Python 3.11 and Uvicorn, serving `config.asgi:application` on port 8000 as a non-root user. Database migrations were executed separately after deployment.

| Environment variable | Configuration |
| --- | --- |
| `SECRET_KEY` | Container Apps secret reference: `django-secret` |
| `DATABASE_URL` | Container Apps secret reference: `database-url` |
| `AZURE_CONNECTION_STRING` | Container Apps secret reference: `storage-connection` |
| `AZURE_MEDIA_CONTAINER` | `media` |
| `DEBUG` | `False` |
| `ALLOWED_HOSTS` | Backend Container App FQDN |

The database connection has the form `postgres://interludeadmin:<URL-encoded-password>@172.16.0.4:5432/interlude?sslmode=require`. This is a template only, not a usable credential.

### Frontend

The frontend is built with Node.js 22, React, TypeScript and Vite. A multi-stage Docker build copies the generated `dist/` files into an Nginx image. Nginx serves the SPA on port 80 and proxies `/api/` to the backend over HTTPS. SPA route fallback is enabled. The proxy keeps upstream TLS certificate verification enabled, using a verification depth of 3 to address the certificate-chain error found during local testing.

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
az acr login --name interludeacr26
TAG=$(git rev-parse --short HEAD)
REGISTRY=interludeacr26.azurecr.io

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

The initial deployment uses `v1` for both images. The commands above are a proposed repeatable update procedure, not a separately verified automated release pipeline. For schema-changing releases, review migration compatibility and back up the database before updating the application; the simple update sequence is not a zero-downtime migration strategy.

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

curl -i https://interlude-backend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/api/health/
curl -i https://interlude-frontend.greenflower-3bd3490b.germanywestcentral.azurecontainerapps.io/api/health/
```

Expected health response: HTTP 200 and `{"status": "ok"}`. Allow for cold starts when replicas have scaled to zero. If the frontend returns 502, inspect frontend logs and upstream TLS configuration; do not disable certificate verification as a workaround.

## 8. Verification results

| Check | Result |
| --- | --- |
| Azure resources and Container Apps provisioning | Pass |
| PostgreSQL 16 service and local database login | Pass |
| Backend revision health and application startup | Pass |
| Direct backend health endpoint | Pass (HTTP 200) |
| Django database connectivity and migrations | Pass (reported during deployment) |
| Frontend image build and staging page access | Pass |
| Frontend-to-backend staging health endpoint | Requires explicit recorded HTTP response |
| Storage SDK upload, download and delete under both prefixes | Pass |
| Frontend and backend scale configuration (min 0, max 1) | Pass |
| VM deallocation | Pass |
| Authentication end-to-end | Blocked: deployed login page is a placeholder |
| Real media upload and playback through the application | Not verified |
| WebSocket and Go WebRTC media-server deployment | Not verified; separate integration work |
| Budget alert creation | Not verified |
| Database backup and restore | Not verified |

## 9. Cost control and remaining work

- Both Container Apps are configured to scale to zero when idle. Requests can cause cold starts and incur usage-based charges.
- The VM is deallocated after testing; automatic shutdown is configured for 23:00 Turkey Standard Time. Coordinate database uptime with the team before staging tests.
- The ACR Basic registry, managed disk, Blob Storage and applicable networking resources may continue to generate charges even when compute is idle.
- Verify the monthly Azure budget alert in Cost Management. A budget alert does not automatically cap spending.
- Implement and test a secure database backup and restore process before relying on staging data. The VM OS disk is configured for deletion with the VM.
- Verify authentication, application-level media handling, HTTPS/CSRF behavior and WebSocket/WebRTC connectivity when the relevant modules are available.

The infrastructure and core deployment are in place. Full end-to-end system verification remains dependent on the implementation and integration of the relevant modules. Do not treat this staging setup as a production-ready deployment.
