import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Artwork } from '@/components/ui/Artwork';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { MediaRow } from '@/components/ui/MediaRow';
import { SearchBar } from '@/components/ui/SearchBar';
import { colors, spacing, typography } from '@/constants/theme';
import { useSearch } from '@/hooks/use-search';
import type { Song } from '@/types/models';

const ART_SIZE = 44;

interface Props {
  title: string;
  onPick: (song: Song) => void;
  onClose: () => void;
  /** Songs shown as "Added", which cannot be picked again. */
  addedIds?: string[];
  /** A message above the results, such as a failed change. */
  notice?: string | null;
}

export function SongSearchSheet({ title, onPick, onClose, addedIds, notice }: Props) {
  const [query, setQuery] = useState('');
  const { results, error } = useSearch(query);

  const renderBody = () => {
    if (!query.trim()) return <Text style={styles.note}>Search for a song.</Text>;
    if (error) return <Text style={styles.note}>{error}</Text>;
    if (!results) return <ActivityIndicator color={colors.primary} />;
    if (results.songs.length === 0) return <Text style={styles.note}>No songs found.</Text>;
    return results.songs.map((song) => {
      const added = addedIds?.includes(song.id) ?? false;
      return (
        <MediaRow
          key={song.id}
          title={song.title}
          subtitle={song.artistName}
          leading={<Artwork uri={song.coverUrl} seed={song.id} size={ART_SIZE} />}
          trailing={added ? <Text style={styles.added}>Added</Text> : undefined}
          onPress={added ? undefined : () => onPick(song)}
        />
      );
    });
  };

  return (
    <BottomSheet title={title} onClose={onClose} tall>
      <View style={styles.search}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search songs" />
      </View>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      <ScrollView keyboardShouldPersistTaps="handled">{renderBody()}</ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  added: { ...typography.label, color: colors.textMuted },
  notice: {
    ...typography.body,
    color: colors.danger,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  note: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    padding: spacing.xl,
  },
});
