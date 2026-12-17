import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Artwork } from '@/components/ui/Artwork';
import { Button } from '@/components/ui/Button';
import { MediaRow } from '@/components/ui/MediaRow';
import { colors, spacing, typography } from '@/constants/theme';
import { useHistory } from '@/hooks/use-history';
import { usePlayer } from '@/providers/PlayerProvider';
import { distinctSongs, formatTimeOfDay, groupHistory, type HistoryRow } from '@/utils/history';

const ART_SIZE = 48;

function subtitleOf({ entry, count }: HistoryRow): string {
  return [entry.song.artistName, entry.roomId || entry.inRoom ? 'In a room' : null, count > 1 ? `×${count}` : null]
    .filter(Boolean)
    .join(' · ');
}

export default function HistoryScreen() {
  const history = useHistory();
  const { entries, loading, error, loadMore, loadMoreError, revalidate } = history;
  const { play } = usePlayer();
  const isFirstFocus = useRef(true);

  useFocusEffect(
    useCallback(() => {
      // The hook already loads on mount.
      if (isFirstFocus.current) {
        isFirstFocus.current = false;
        return;
      }
      revalidate();
    }, [revalidate]),
  );

  if (!entries) {
    return (
      <View style={[styles.screen, styles.center]}>
        {error && !loading ? (
          <>
            <Text style={styles.message}>{error}</Text>
            <Button title="Try again" variant="secondary" onPress={history.retry} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  const queue = distinctSongs(entries.map((entry) => entry.song));

  const renderFooter = () => {
    if (history.loadingMore) {
      return <ActivityIndicator style={styles.footer} color={colors.primary} />;
    }
    if (!loadMoreError) return undefined;
    return (
      <View style={[styles.footer, styles.center]}>
        <Text style={styles.message}>{"Couldn't load more."}</Text>
        <Button title="Load more" variant="secondary" onPress={loadMore} />
      </View>
    );
  };

  return (
    <SectionList
      style={styles.screen}
      contentContainerStyle={styles.content}
      sections={groupHistory(entries)}
      keyExtractor={(row) => row.key}
      stickySectionHeadersEnabled={false}
      renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
      renderItem={({ item }) => (
        <MediaRow
          title={item.entry.song.title}
          subtitle={subtitleOf(item)}
          leading={
            <Artwork uri={item.entry.song.coverUrl} seed={item.entry.song.id} size={ART_SIZE} />
          }
          trailing={<Text style={styles.time}>{formatTimeOfDay(item.entry.startedAt)}</Text>}
          onPress={() => play(item.entry.song, queue)}
        />
      )}
      refreshControl={
        <RefreshControl
          refreshing={history.refreshing}
          onRefresh={history.refresh}
          tintColor={colors.primary}
        />
      }
      // After a failure only the button retries, so scrolling does not repeat requests.
      onEndReached={() => {
        if (!loadMoreError) loadMore();
      }}
      onEndReachedThreshold={0.5}
      ListFooterComponent={renderFooter()}
      ListEmptyComponent={
        <Text style={[styles.message, styles.footer]}>
          Nothing here yet. Songs you listen to for at least 30 seconds show up here.
        </Text>
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: spacing.xxxl },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  day: {
    ...typography.subtitle,
    color: colors.textPrimary,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  time: { ...typography.caption, color: colors.textMuted },
  footer: { padding: spacing.xl },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
