import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/ui/Avatar';
import { colors, radius, spacing, typography } from '@/constants/theme';
import type { Friend } from '@/services';
import type { Song } from '@/types/models';

interface Props {
  friend: Friend;
  onOpenProfile: (userId: string) => void;
  onPlay: (song: Song) => void;
  onJoinRoom: (roomId: string) => void;
}

// The buttons sit next to the profile area, not inside it, so screen readers reach all three.
export function FriendRow({ friend, onOpenProfile, onPlay, onJoinRoom }: Props) {
  const { user, nowPlaying } = friend;
  const room = nowPlaying?.room;
  const privacyNote = room?.visibility === 'private' ? ' · In a private room' : '';

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${user.displayName}'s profile`}
        onPress={() => onOpenProfile(user.id)}
        style={({ pressed }) => [styles.profile, pressed && styles.dimmed]}
      >
        <Avatar uri={user.avatarUrl} name={user.displayName} seed={user.id} size={52} />
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {user.displayName}
          </Text>
          {nowPlaying ? (
            <Text style={styles.activity} numberOfLines={2}>
              {`♪ ${nowPlaying.song.title} — ${nowPlaying.song.artistName}${privacyNote}`}
            </Text>
          ) : (
            <Text style={styles.role}>{user.role === 'musician' ? 'Artist' : 'Listener'}</Text>
          )}
        </View>
      </Pressable>

      {nowPlaying ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play ${nowPlaying.song.title}`}
          hitSlop={8}
          onPress={() => onPlay(nowPlaying.song)}
          style={({ pressed }) => [styles.play, pressed && styles.dimmed]}
        >
          <Ionicons name="play" size={22} color={colors.textPrimary} />
        </Pressable>
      ) : null}

      {room?.visibility === 'public' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Join room ${room.name}`}
          hitSlop={8}
          onPress={() => onJoinRoom(room.id)}
          style={({ pressed }) => [styles.join, pressed && styles.joinPressed]}
        >
          <Text style={styles.joinText}>Join</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  profile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  info: { flex: 1, gap: 2 },
  name: { ...typography.subtitle, color: colors.textPrimary },
  activity: { ...typography.caption, color: colors.accent },
  role: { ...typography.caption, color: colors.textSecondary },
  play: { padding: spacing.xs },
  dimmed: { opacity: 0.6 },
  join: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  joinPressed: { backgroundColor: colors.primaryPressed },
  joinText: { ...typography.label, color: colors.onPrimary },
});
