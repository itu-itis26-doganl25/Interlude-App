import * as ImagePicker from 'expo-image-picker';

export interface PickedImage {
  uri: string;
  mimeType: string;
  /** In bytes; null when the system does not tell. */
  fileSize: number | null;
}

export interface ImagePickerService {
  /** Lets the user pick and crop one photo; null when they cancel. */
  pickAvatar(): Promise<PickedImage | null>;
}

export const imagePickerService: ImagePickerService = {
  async pickAvatar() {
    // No permission request: the system picker only hands over what the user chooses.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return null;
    return {
      uri: asset.uri,
      // The cropped copy is a JPEG unless the system says otherwise.
      mimeType: asset.mimeType ?? 'image/jpeg',
      fileSize: asset.fileSize ?? null,
    };
  },
};
