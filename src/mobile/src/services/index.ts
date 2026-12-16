import { createArtistNames } from './api/artistNames';
import { createApiAuthService } from './api/authApi';
import { createApiLibraryService } from './api/libraryApi';
import { createApiListeningService } from './api/listeningApi';
import { createApiRecommendationService } from './api/recommendationApi';
import { createApiMusicService } from './api/musicApi';
import { createHttpClient } from './api/httpClient';
import type { AuthService } from './authService';
import { createConnectivityService } from './connectivityService';
import type { LibraryService } from './libraryService';
import { createListeningOutbox } from './listeningOutbox';
import type { ListeningService } from './listeningService';
import type { MusicService } from './musicService';
import type { RecommendationService } from './recommendationService';
import { createMockRoomConnection, type RoomConnection } from './roomConnection';
import { mockRoomService, type RoomService } from './roomService';
import { createSecureTokenStore } from './secureTokenStore';
import { keyValueStorage } from './storageService';
import { mockStudioService } from './studioService';
import { mockUserService } from './userService';

const tokenStore = createSecureTokenStore();
export const apiClient = createHttpClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL,
  tokens: tokenStore,
});

export const authService: AuthService = createApiAuthService({
  http: apiClient,
  tokens: tokenStore,
  storage: keyValueStorage,
});
const artistNames = createArtistNames(apiClient);
export const musicService: MusicService = createApiMusicService(apiClient, artistNames);
export const userService = mockUserService;     // → apiUserService
export const studioService = mockStudioService; // → apiStudioService

export * from './authService';
export { ApiError } from './api/errors';
export * from './musicService';
export * from './userService';
export * from './studioService';

export type { Library } from './libraryService';
export type {
  HistoryEntry,
  HistoryPage,
  ListeningReport,
  ListeningStart,
} from './listeningService';
export type { UpNextParams } from './recommendationService';

export const libraryService: LibraryService = createApiLibraryService(apiClient, artistNames);
export const recommendationService: RecommendationService = createApiRecommendationService(
  apiClient,
  artistNames,
);

export * from './connectivityService';
export * from './imagePickerService';
export * from './storageService';
export { ListeningRejectedError, type ListeningOutbox } from './listeningOutbox';

export const connectivityService = createConnectivityService();

const listeningApi = createApiListeningService(apiClient, artistNames);

export const listeningOutbox = createListeningOutbox({
  send: listeningApi.send,
  storage: keyValueStorage,
});

/** Reports go through the outbox, so none is lost while offline. */
export const listeningService: ListeningService = {
  report: listeningOutbox.report,
  reportStart: (start) =>
    listeningOutbox.report({ ...start, started: true, durationListenedMs: 0, skipped: false }),
  getHistory: listeningApi.getHistory,
};

export * from './roomService';

export const roomService: RoomService = mockRoomService;

export * from './roomConnection';

/** A new connection for every opened room. */
export const createRoomConnection = (): RoomConnection =>
  createMockRoomConnection({ demoActivity: true }); // → createSocketRoomConnection
