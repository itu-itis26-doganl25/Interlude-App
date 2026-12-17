import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SongRow } from '@/components/SongRow';
import { DockedMiniPlayer } from '@/components/player/DockedMiniPlayer';
import { Artwork } from '@/components/ui/Artwork';
import { Button } from '@/components/ui/Button';
import { colors, spacing, typography } from '@/constants/theme';
import { useAlbum } from '@/hooks/use-album';
import { useLibrary } from '@/providers/LibraryProvider';
import { usePlayer } from '@/providers/PlayerProvider';

const COVER_SIZE = 180;

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { detail, error, retry } = useAlbum(id);
  const { play } = usePlayer();
  const { library, isAlbumSaved, toggleAlbumSaved } = useLibrary();

  if (!detail) {
    return (
      <View style={styles.center}>
        {error ? (
          <>
            <Text style={styles.message}>{error}</Text>
            <Button title="Try again" variant="secondary" onPress={retry} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  const { album, songs } = detail;
  const saved = isAlbumSaved(album.id);
  const year = album.releaseDate ? new Date(album.releaseDate).getFullYear() : null;

  const header = (
    <View style={styles.header}>
      <Artwork uri={album.coverUrl} seed={album.id} size={COVER_SIZE} />
      <Text style={styles.title}>{album.title}</Text>
      <Pressable
        accessibilityRole="link"
        hitSlop={8}
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: album.artistId } })}
      >
        <Text style={styles.artist}>{album.artistName}</Text>
      </Pressable>
      <Text style={styles.meta}>
        {[year, `${songs.length} ${songs.length === 1 ? 'track' : 'tracks'}`]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <View style={styles.actions}>
        <Button
          title="Play"
          disabled={songs.length === 0}
          onPress={() => play(songs[0], songs)}
          style={styles.action}
        />
        <Button
          title={saved ? 'Saved' : 'Save'}
          variant="secondary"
          disabled={!library}
          onPress={() => {
            void toggleAlbumSaved(album);
          }}
          style={styles.action}
        />
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        style={styles.list}
        data={songs}
        keyExtractor={(song) => song.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => <SongRow song={item} onPress={(song) => play(song, songs)} />}
      />
      <DockedMiniPlayer />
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
  artist: { ...typography.subtitle, color: colors.accent },
  meta: { ...typography.caption, color: colors.textMuted },
  actions: { flexDirection: 'row', gap: spacing.md, alignSelf: 'stretch', marginTop: spacing.md },
  action: { flex: 1 },
});
