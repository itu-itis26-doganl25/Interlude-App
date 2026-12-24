import * as ImagePicker from 'expo-image-picker';
import { imagePickerService } from '@/services/imagePickerService';

const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;

const picked = (asset: Record<string, unknown>) => ({
  canceled: false,
  assets: [{ width: 800, height: 800, ...asset }],
});

describe('imagePickerService.pickAvatar', () => {
  it('opens the photo library with a square crop', async () => {
    await imagePickerService.pickAvatar();
    expect(launch).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
  });

  it('does not ask for a permission first', async () => {
    await imagePickerService.pickAvatar();
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  });

  it('returns null when the user cancels', async () => {
    launch.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await imagePickerService.pickAvatar()).toBeNull();
  });

  it('returns the chosen image', async () => {
    launch.mockResolvedValueOnce(
      picked({ uri: 'file:///photo.png', mimeType: 'image/png', fileSize: 1234 }),
    );
    expect(await imagePickerService.pickAvatar()).toEqual({
      uri: 'file:///photo.png',
      mimeType: 'image/png',
      fileSize: 1234,
    });
  });

  it('assumes JPEG and an unknown size when the system does not say', async () => {
    launch.mockResolvedValueOnce(picked({ uri: 'file:///photo' }));
    expect(await imagePickerService.pickAvatar()).toEqual({
      uri: 'file:///photo',
      mimeType: 'image/jpeg',
      fileSize: null,
    });
  });
});
