/** Kept apart from the service index, so only the app itself loads the audio module. */
import { apiClient } from '@/services';
import { createStreamUrls } from './api/streamUrls';
import { createExpoPlayerService } from './expoPlayerService';

export const nativePlayerService = createExpoPlayerService(createStreamUrls(apiClient));
