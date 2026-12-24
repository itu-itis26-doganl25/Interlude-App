# Interlude Music App

**Nova · BLG 411E Software Engineering · Istanbul Technical University**  
**Status:** Released — [v1.0.0](https://github.com/itu-itis26-doganl25/Interlude-App/releases/tag/v1.0.0)

Interlude is a social music platform for discovering and playing music, listening together in real time, and connecting with other listeners. Musicians can publish their music and gain insights into listening activity.

## Features

- Authentication, role-based access, profiles and social connections
- Music catalogue, albums, discovery, search and playback
- Playlists, saved music, queue management, shuffle and repeat
- Public and private listening rooms with synchronized playback, presence, real-time chat and song requests
- Musician studio, media uploads and listening analytics
- Copyright reporting and moderation
- React Native mobile application

## Technology Stack

| Area | Technologies |
| --- | --- |
| Backend | Python, Django, Django REST Framework, PostgreSQL |
| Web frontend | React, TypeScript, Vite |
| Mobile | React Native, Expo, TypeScript |
| Real-time | Django Channels, WebSocket, WebRTC, Go, Pion, FFmpeg |
| Infrastructure | Microsoft Azure, Container Apps, Container Registry, Blob Storage, Virtual Machine, Docker, Nginx |
| CI/CD and testing | GitHub Actions, pytest, Vitest, Jest, Go test |

## Getting Started

See the component guides for local setup, configuration and test commands:

- [Backend](src/backend/README.md)
- [Web frontend](src/frontend/README.md)
- [Mobile application](src/mobile/README.md)
- [WebRTC media server](src/server/README.md)

For the deployed environment, see the [Azure deployment guide](docs/AzureDeployment.md).

## Quality Assurance

The final regression report records **3,019 passing tests**, with no failures across the backend, frontend and mobile test suites. The Go media server suite was also tested separately.

| Component | Passed | Skipped | Statement coverage |
| --- | ---: | ---: | ---: |
| Backend | 1,179 | 2 | 97.85% |
| Web frontend | 811 | 0 | 87.45% |
| Mobile | 1,029 | 0 | 89.08% |
| Go media server | Suite passed | — | 81.30% |

The final release commit passed all three GitHub Actions workflows. Staging and production smoke tests were completed; final manual mobile validation covered the mobile web application.

- [GitHub Actions](https://github.com/itu-itis26-doganl25/Interlude-App/actions)
- [Final Integration, Regression & Coverage Report](docs/FinalTestReport.md)
- [Test Plan](docs/TestPlan.md)

## Team

| Member | Development role | Management role |
| --- | --- | --- |
| Şevval Tüfekçi | Catalogue, media, streaming, player UI | Product Owner & project coordination |
| Lara Doğan | Frontend foundation, cloud and integration | Repository, CI/CD & release management |
| Sudenaz Hasret | Authentication, RBAC and profiles | Requirements & customer-request coordination |
| M. Kağan Temur | Listening rooms, chat and synchronized playback | Testing & coverage coordination |
| Efe Arda Demir | Analytics, dashboard and frontend UI | Statistical-analysis coordination |
| Ahmet Taha Angın | Native mobile app and shared frontend UI | Documentation & design-review coordination |

## Repository Structure

```text
Interlude-App/
├── .github/workflows/  # Continuous integration
├── docs/              # Project documentation
├── src/
│   ├── backend/       # Django API and WebSocket application
│   ├── frontend/      # React web application
│   ├── mobile/        # Expo / React Native application
│   └── server/        # Go WebRTC media server
├── tests/             # Shared backend tests
└── README.md
```

Component-specific tests also live alongside their respective applications.

## Workflow

We use GitHub Issues and Projects for task tracking, reviewed pull requests for integration, and GitHub Actions for continuous integration. Course document submissions and application versions are tracked through GitHub Releases. AI-assisted contributions are reviewed and tested by the team.
