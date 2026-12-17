import { createArtistNames } from './api/artistNames';
import { createApiAuthService, USER_KEY } from './api/authApi';
import { createApiLibraryService } from './api/libraryApi';
import { createApiListeningService } from './api/listeningApi';
import { createApiRecommendationService } from './api/recommendationApi';
import { createApiMusicService } from './api/musicApi';
import { createHttpClient } from './api/httpClient';
import { createApiUserService } from './api/userApi';
import type { AuthService } from './authService';
import { createConnectivityService } from './connectivityService';
import type { LibraryService } from './libraryService';
import { createListeningOutbox } from './listeningOutbox';
import type { ListeningService } from './listeningService';
import type { MusicService } from './musicService';
import type { RecommendationService } from './recommendationService';
import { createApiRoomService } from './api/roomApi';
import { createSocketRoomConnection } from './api/roomSocket';
import { createNativeRoomAudio } from './nativeRoomAudio';
import type { RoomConnection } from './roomConnection';
import type { RoomService } from './roomService';
import { createSecureTokenStore } from './secureTokenStore';
import { keyValueStorage } from './storageService';
import { createApiStudioService } from './api/studioApi';
import type { StudioService } from './studioService';
import type { UserService } from './userService';
import { readFile } from './nativeFile';

const tokenStore = createSecureTokenStore();
export const apiClient = createHttpClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL,
  tokens: tokenStore,
});

const artistNames = createArtistNames(apiClient);
export const authService: AuthService = createApiAuthService({
  http: apiClient,
  tokens: tokenStore,
  storage: keyValueStorage,
});
export const musicService: MusicService = createApiMusicService(apiClient, artistNames);
export const studioService: StudioService = createApiStudioService({
  http: apiClient,
  names: artistNames,
  readFile,
});
export const userService: UserService = createApiUserService({
  http: apiClient,
  readFile,
  studioSummary: async (userId) => {
    try {
      const stored = await keyValueStorage.getItem(USER_KEY);
      const isOwn = stored !== null && (JSON.parse(stored) as { id?: string }).id === userId;
      return isOwn ? await studioService.getSummary() : null;
    } catch {
      return null;
    }
  },
  onProfileSaved: (user) => {
    artistNames.forget(Number(user.id));
    keyValueStorage.setItem(USER_KEY, JSON.stringify(user)).catch(() => {});
  },
});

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
export * from './audioPickerService';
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

export const roomService: RoomService = createApiRoomService(apiClient, artistNames, (ids) =>
  musicService.getSongs(ids),
);

export * from './roomConnection';

/** A new connection for every opened room. */
export const createRoomConnection = (): RoomConnection =>
  createSocketRoomConnection({
    baseUrl: process.env.EXPO_PUBLIC_API_URL,
    http: apiClient,
    people: artistNames,
    getSongs: (ids) => musicService.getSongs(ids),
    audio: createNativeRoomAudio(apiClient),
  });
