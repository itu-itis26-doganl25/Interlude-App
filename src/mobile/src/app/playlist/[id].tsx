import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { DockedMiniPlayer } from '@/components/player/DockedMiniPlayer';
import { SongSearchSheet } from '@/components/room/SongSearchSheet';
import { Artwork } from '@/components/ui/Artwork';
import { Button } from '@/components/ui/Button';
import { MediaRow } from '@/components/ui/MediaRow';
import { colors, spacing, typography } from '@/constants/theme';
import { usePlaylistSongs } from '@/hooks/use-playlist-songs';
import { PLAYLIST_NOT_FOUND, useSharedPlaylist } from '@/hooks/use-shared-playlist';
import { useLibrary } from '@/providers/LibraryProvider';
import { usePlayer } from '@/providers/PlayerProvider';
import type { Playlist, Song } from '@/types/models';

const ART_SIZE = 48;
const COVER_SIZE = 160;
const SAVE_ERROR = 'Could not update this playlist. Please try again.';

export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { library, loading, error, retry } = useLibrary();
  const own = library?.playlists.find((item) => item.id === id);
  // Asked for only once the library says it is not the user's own.
  const shared = useSharedPlaylist(library && !own ? id : null);
  const playlist = own ?? shared.playlist;

  if (!playlist) {
    const message = library ? shared.error : loading ? null : error;
    const again = library ? (message === PLAYLIST_NOT_FOUND ? null : shared.retry) : retry;
    return (
      <View style={styles.center}>
        {message ? (
          <>
            <Text style={styles.message}>{message}</Text>
            {again ? <Button title="Try again" variant="secondary" onPress={again} /> : null}
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  return <PlaylistView playlist={playlist} editable={!!own} />;
}

function PlaylistView({ playlist, editable }: { playlist: Playlist; editable: boolean }) {
  const { play } = usePlayer();
  const { addToPlaylist, removeFromPlaylist, isPlaylistSaved, togglePlaylistSaved } =
    useLibrary();
  const { songs, loading, error, retry, remember } = usePlaylistSongs(playlist.songIds);
  const [searching, setSearching] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const count = playlist.songIds.length;

  const apply = async (change: Promise<boolean>) => {
    if (!(await change)) setSaveError(SAVE_ERROR);
  };

  const add = (song: Song) => {
    setSaveError(null);
    remember(song);
    void apply(addToPlaylist(playlist.id, song.id));
  };

  const remove = (songId: string) => {
    setSaveError(null);
    void apply(removeFromPlaylist(playlist.id, songId));
  };

  const header = (
    <View style={styles.header}>
      <Artwork uri={playlist.coverUrl} seed={playlist.id} size={COVER_SIZE} />
      <Text style={styles.title}>{playlist.name}</Text>
      <Text style={styles.meta}>
        {!editable && playlist.ownerName ? `${playlist.ownerName} · ` : ''}
        {count} {count === 1 ? 'song' : 'songs'}
      </Text>
      <View style={styles.actions}>
        <Button
          title="Play"
          disabled={songs.length === 0}
          onPress={() => play(songs[0], songs)}
          style={styles.action}
        />
        {editable ? (
          <Button
            title="Add songs"
            variant="secondary"
            onPress={() => {
              setSaveError(null);
              setSearching(true);
            }}
            style={styles.action}
          />
        ) : (
          <Button
            title={isPlaylistSaved(playlist.id) ? 'Remove from library' : 'Save to library'}
            variant="secondary"
            onPress={() => void togglePlaylistSaved(playlist)}
            style={styles.action}
          />
        )}
      </View>
      {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
    </View>
  );

  const footer = () => {
    if (loading) return <ActivityIndicator style={styles.footer} color={colors.primary} />;
    if (error) {
      return (
        <View style={styles.footer}>
          <Text style={styles.message}>{error}</Text>
          <Button title="Try again" variant="secondary" onPress={retry} />
        </View>
      );
    }
    if (count === 0) return <Text style={[styles.message, styles.footer]}>No songs yet.</Text>;
    return undefined;
  };

  return (
    <View style={styles.container}>
      <FlatList
        style={styles.list}
        data={songs}
        keyExtractor={(song) => song.id}
        ListHeaderComponent={header}
        ListFooterComponent={footer()}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.song}>
              <MediaRow
                title={item.title}
                subtitle={item.artistName}
                leading={<Artwork uri={item.coverUrl} seed={item.id} size={ART_SIZE} />}
                onPress={() => play(item, songs)}
              />
            </View>
            {/* Beside the row, not inside it, so screen readers can reach it. */}
            {editable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.title} from playlist`}
                hitSlop={8}
                onPress={() => remove(item.id)}
                style={styles.remove}
              >
                <Ionicons name="remove-circle-outline" size={22} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        )}
      />
      <DockedMiniPlayer />
      {searching ? (
        <SongSearchSheet
          title="Add songs"
          addedIds={playlist.songIds}
          notice={saveError}
          onPick={add}
          onClose={() => setSearching(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { flex: 1 },
  center: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  header: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
  title: { ...typography.title, color: colors.textPrimary, textAlign: 'center' },
  meta: { ...typography.caption, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.md, alignSelf: 'stretch', marginTop: spacing.md },
  action: { flex: 1 },
  error: { ...typography.body, color: colors.danger, textAlign: 'center' },
  footer: { padding: spacing.xl, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center' },
  song: { flex: 1 },
  remove: { padding: spacing.md },
});
