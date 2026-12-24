// Pop-up for creating a playlist, opened from "My library".
import { useNavigate } from 'react-router-dom';
import { links } from '../../app/paths';
import { playlistApi } from './api';
import { PlaylistDetailsDialog } from './PlaylistDialogs';

/** On success it opens the new playlist. */
export function CreatePlaylistDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <PlaylistDetailsDialog
      title="Create a playlist"
      submitLabel="Create"
      busyLabel="Creating..."
      note="New playlists are hidden from your profile until you choose to show them."
      onSubmit={async ({ name, description, cover }) => {
        const playlist = await playlistApi.create(name, {
          description: description || undefined,
          cover: cover ?? undefined,
        });
        navigate(links.playlist(String(playlist.id)));
      }}
      onClose={onClose}
    />
  );
}
