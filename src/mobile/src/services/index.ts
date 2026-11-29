import { mockAuthService } from './authService';
import { createConnectivityService } from './connectivityService';
import { mockLibraryService, type LibraryService } from './libraryService';
import { createListeningOutbox } from './listeningOutbox';
import { mockListeningService, type ListeningService } from './listeningService';
import { mockMusicService } from './musicService';
import { mockRecommendationService, type RecommendationService } from './recommendationService';
import { createMockRoomConnection, type RoomConnection } from './roomConnection';
import { mockRoomService, type RoomService } from './roomService';
import { keyValueStorage } from './storageService';
import { mockStudioService } from './studioService';
import { mockUserService } from './userService';

export const authService = mockAuthService;     // → apiAuthService
export const musicService = mockMusicService;   // → apiMusicService
export const userService = mockUserService;     // → apiUserService
export const studioService = mockStudioService; // → apiStudioService

export * from './authService';
export * from './musicService';
export * from './userService';
export * from './studioService';

export type { Library } from './libraryService';
export type { HistoryEntry, HistoryPage, ListeningReport } from './listeningService';
export type { UpNextParams } from './recommendationService';

export const libraryService: LibraryService = mockLibraryService;
export const recommendationService: RecommendationService = mockRecommendationService;

export * from './connectivityService';
export * from './imagePickerService';
export * from './storageService';
export { ListeningRejectedError, type ListeningOutbox } from './listeningOutbox';

export const connectivityService = createConnectivityService();

export const listeningOutbox = createListeningOutbox({
  send: (event) => mockListeningService.report(event), // → apiListeningService.report
  storage: keyValueStorage,
});

/** Reports go through the outbox, so none is lost while offline. */
export const listeningService: ListeningService = {
  report: listeningOutbox.report,
  getHistory: mockListeningService.getHistory,
};

export * from './roomService';

export const roomService: RoomService = mockRoomService;

export * from './roomConnection';

/** A new connection for every opened room. */
export const createRoomConnection = (): RoomConnection =>
  createMockRoomConnection({ demoActivity: true }); // → createSocketRoomConnection
