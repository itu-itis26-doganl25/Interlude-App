import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import UploadSongScreen from '@/app/upload-song';
import { ApiError, audioPickerService, studioService } from '@/services';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  studioService: { getUploadOptions: jest.fn(), uploadSong: jest.fn() },
  audioPickerService: { pickAudio: jest.fn() },
}));

const studio = studioService as jest.Mocked<typeof studioService>;
const picker = audioPickerService as jest.Mocked<typeof audioPickerService>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  studio.getUploadOptions.mockResolvedValue({ albums: [], genres: ['Jazz'] });
  studio.uploadSong.mockResolvedValue();
  picker.pickAudio.mockResolvedValue({ uri: 'file:///x', name: 'night_drive.mp3', size: 1000 });
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

describe('Upload song screen', () => {
  it('asks for a file, a title and the rights before publishing', async () => {
    await render(<UploadSongScreen />);
    await press('Publish');
    expect(screen.getByText('Choose an audio file.')).toBeOnTheScreen();
    expect(screen.getByText('Give the song a title.')).toBeOnTheScreen();
    expect(screen.getByText('Confirm you hold the rights before publishing.')).toBeOnTheScreen();
    expect(studio.uploadSong).not.toHaveBeenCalled();
  });

  it('refuses another kind of file', async () => {
    picker.pickAudio.mockResolvedValue({ uri: 'file:///x', name: 'clip.mp4', size: 1 });
    await render(<UploadSongScreen />);
    await press('Choose audio file');
    expect(screen.getByText('Choose a MP3, WAV, OGG, FLAC, M4A file.')).toBeOnTheScreen();
  });

  it('saves a draft titled after the file and goes back', async () => {
    await render(<UploadSongScreen />);
    await press('Choose audio file');
    await press('Jazz');
    await press('Save as draft');
    expect(studio.uploadSong).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'night drive', genres: ['Jazz'], publish: false }),
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it('shows what the server refused', async () => {
    studio.uploadSong.mockRejectedValue(
      new ApiError(400, 'validation_error', 'Invalid.', { audio_file: ['Not playable audio.'] }),
    );
    await render(<UploadSongScreen />);
    await press('Choose audio file');
    await press('Save as draft');
    expect(await screen.findByText('Not playable audio.')).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
  });
});
