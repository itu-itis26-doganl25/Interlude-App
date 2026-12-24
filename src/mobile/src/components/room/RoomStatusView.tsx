import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { colors, spacing, typography } from '@/constants/theme';
import type { RoomJoinErrorCode, RoomStatus } from '@/hooks/use-room';

const MESSAGES: Partial<Record<RoomStatus, string>> = {
  pending_approval: 'Waiting for the host to let you in.',
  declined: 'The host declined your request.',
  kicked: 'You were removed from this room.',
  banned: 'You are banned from this room.',
  ended: 'This room has ended.',
};

const ERROR_MESSAGES: Record<RoomJoinErrorCode, string> = {
  room_private: 'This room is private. Ask the host for an invite link.',
  room_not_found: 'This room no longer exists.',
  room_full: 'This room is full.',
  network: 'Could not join the room.',
};

interface Props {
  status: RoomStatus;
  errorCode: RoomJoinErrorCode | null;
  onBack: () => void;
  onBackToRooms: () => void;
  onRetry: () => void;
}

/** Everything the room screen shows while there is no live room. */
export function RoomStatusView({ status, errorCode, onBack, onBackToRooms, onRetry }: Props) {
  const isWaiting = status === 'pending_approval';
  const isError = status === 'error';
  const message = isError ? ERROR_MESSAGES[errorCode ?? 'network'] : MESSAGES[status];
  const isJoining = !message;

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={onBack}>
          <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
        </Pressable>
      </View>

      <View style={styles.center}>
        {isJoining || isWaiting ? <ActivityIndicator color={colors.primary} /> : null}
        <Text style={styles.message}>{message ?? 'Joining room…'}</Text>

        {isError && errorCode === 'network' ? <Button title="Try again" onPress={onRetry} /> : null}
        {isWaiting ? <Button title="Cancel" variant="secondary" onPress={onBack} /> : null}
        {!isJoining && !isWaiting ? (
          <Button title="Back to rooms" variant="secondary" onPress={onBackToRooms} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
