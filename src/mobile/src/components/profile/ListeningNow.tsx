import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';
import type { NowPlaying } from '@/services';

interface Props {
  nowPlaying: NowPlaying;
  onJoinRoom: (roomId: string) => void;
}

/** One line about what a friend is playing. Only the Join button can be tapped. */
export function ListeningNow({ nowPlaying, onJoinRoom }: Props) {
  const { song, room } = nowPlaying;
  const privacyNote = room?.visibility === 'private' ? ' · In a private room' : '';

  return (
    <View style={styles.row}>
      <Text style={styles.text} numberOfLines={2}>
        {`♪ Listening now: ${song.title} — ${song.artistName}${privacyNote}`}
      </Text>
      {room?.visibility === 'public' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Join room ${room.name}`}
          hitSlop={8}
          onPress={() => onJoinRoom(room.id)}
          style={({ pressed }) => [styles.join, pressed && styles.pressed]}
        >
          <Text style={styles.joinText}>Join</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  text: { ...typography.caption, color: colors.accent, flexShrink: 1, textAlign: 'center' },
  join: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  pressed: { backgroundColor: colors.primaryPressed },
  joinText: { ...typography.label, color: colors.onPrimary },
});
