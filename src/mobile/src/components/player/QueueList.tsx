import { ScrollView, StyleSheet, Text } from 'react-native';
import { Artwork } from '@/components/ui/Artwork';
import { MediaRow } from '@/components/ui/MediaRow';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { colors, spacing, typography } from '@/constants/theme';
import { usePlayer } from '@/providers/PlayerProvider';

export function QueueList() {
  const { queue, currentIndex, autoplay, setAutoplay, playQueueItem } = usePlayer();

  // Keep each item's absolute queue index so pressing it jumps to the right place.
  const upcoming = queue
    .map((item, index) => ({ item, index }))
    .filter(({ index }) => index > currentIndex);
  const userItems = upcoming.filter(({ item }) => item.source === 'user');
  const recommended = upcoming.filter(({ item }) => item.source === 'recommended');

  const renderRows = (rows: typeof upcoming) =>
    rows.map(({ item, index }) => (
      <MediaRow
        key={`${item.song.id}-${index}`}
        title={item.song.title}
        subtitle={item.song.artistName}
        leading={<Artwork uri={item.song.coverUrl} seed={item.song.id} size={44} />}
        onPress={() => playQueueItem(index)}
      />
    ));

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <SwitchRow
        title="Autoplay"
        hint="Keep playing similar songs when your queue ends"
        value={autoplay}
        onChange={setAutoplay}
      />

      {userItems.length > 0 ? (
        <>
          <Text style={styles.sectionTitle}>Next in queue</Text>
          {renderRows(userItems)}
        </>
      ) : null}

      {recommended.length > 0 ? (
        <>
          <Text style={styles.sectionTitle}>Recommended</Text>
          {renderRows(recommended)}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingBottom: spacing.lg },
  sectionTitle: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
  },
});
