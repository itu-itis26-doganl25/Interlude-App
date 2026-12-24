import * as DocumentPicker from 'expo-document-picker';
import type { UploadFile } from './studioService';

export interface AudioPickerService {
  /** Lets the user pick one audio file; null when they cancel. */
  pickAudio(): Promise<UploadFile | null>;
}

export const audioPickerService: AudioPickerService = {
  async pickAudio() {
    // The copy in the cache can be read right away for the upload.
    const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*' });
    const asset = result.canceled ? undefined : result.assets[0];
    return asset ? { uri: asset.uri, name: asset.name, size: asset.size ?? null } : null;
  },
};
