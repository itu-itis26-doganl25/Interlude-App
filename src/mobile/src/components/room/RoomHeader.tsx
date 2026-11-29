import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';
import type { Room } from '@/types/models';

interface Props {
  room: Room;
  onLeave: () => void;
  onShowListeners: () => void;
  /** Only the host gets a share button. */
  onShare?: () => void;
  shareDisabled: boolean;
}

export function RoomHeader({ room, onLeave, onShowListeners, onShare, shareDisabled }: Props) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Leave room"
        hitSlop={8}
        onPress={onLeave}
      >
        <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
      </Pressable>
      <View style={styles.texts}>
        <Text style={styles.name} numberOfLines={1}>
          {room.name}
        </Text>
        <Text style={styles.host} numberOfLines={1}>
          Hosted by {room.hostName}
        </Text>
      </View>
      {onShare ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share invite link"
          hitSlop={8}
          disabled={shareDisabled}
          onPress={onShare}
          style={shareDisabled && styles.disabled}
        >
          <Ionicons name="share-outline" size={24} color={colors.textPrimary} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Listeners, ${room.listenerCount}`}
        hitSlop={8}
        onPress={onShowListeners}
        style={styles.listeners}
      >
        <Ionicons name="people" size={16} color={colors.textPrimary} />
        <Text style={styles.count}>{room.listenerCount}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  texts: { flex: 1 },
  name: { ...typography.subtitle, color: colors.textPrimary },
  host: { ...typography.caption, color: colors.textSecondary },
  listeners: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  count: { ...typography.label, color: colors.textPrimary },
  disabled: { opacity: 0.4 },
});
