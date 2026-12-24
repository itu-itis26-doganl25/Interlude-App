import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import PlaylistScreen from '@/app/playlist/[id]';
import { ApiError, libraryService, musicService } from '@/services';
import { makeLibrary, makePlaylist, makeSong } from '../helpers/fixtures';
import { mockUseLibrary } from '../helpers/library';
import { mockUsePlayer } from '../helpers/player';

jest.mock('@/providers/LibraryProvider');
jest.mock('@/providers/PlayerProvider');
jest.mock('@/components/player/DockedMiniPlayer', () => ({ DockedMiniPlayer: () => null }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: '9' }) }));

const theirs = makePlaylist({ id: '9', name: 'Theirs', ownerName: 'Ada', songIds: ['11'] });
const song = makeSong({ id: '11', title: 'Their Song' });

beforeEach(() => {
  mockUsePlayer();
  jest.spyOn(libraryService, 'getPlaylist').mockResolvedValue(theirs);
  jest.spyOn(musicService, 'getSongs').mockResolvedValue([song]);
});

describe('a playlist of someone else', () => {
  it('can be played and saved, but not changed', async () => {
    const library = mockUseLibrary({ library: makeLibrary({ playlists: [] }) });
    await render(<PlaylistScreen />);

    await waitFor(() => expect(screen.getByText('Their Song')).toBeOnTheScreen());
    expect(screen.getByText('Ada · 1 song')).toBeOnTheScreen();
    expect(screen.queryByText('Add songs')).toBeNull();
    expect(screen.queryByLabelText('Remove Their Song from playlist')).toBeNull();

    await fireEvent.press(screen.getByText('Save to library'));
    expect(library.togglePlaylistSaved).toHaveBeenCalledWith(theirs);
  });

  it('offers to remove a saved one', async () => {
    mockUseLibrary({
      library: makeLibrary({ playlists: [] }),
      isPlaylistSaved: jest.fn(() => true),
    });
    await render(<PlaylistScreen />);
    await waitFor(() => expect(screen.getByText('Remove from library')).toBeOnTheScreen());
  });

  it('says when it does not exist', async () => {
    jest
      .spyOn(libraryService, 'getPlaylist')
      .mockRejectedValue(new ApiError(404, 'not_found', 'Not found.'));
    mockUseLibrary({ library: makeLibrary({ playlists: [] }) });
    await render(<PlaylistScreen />);
    await waitFor(() =>
      expect(screen.getByText('This playlist could not be found.')).toBeOnTheScreen(),
    );
  });
});
