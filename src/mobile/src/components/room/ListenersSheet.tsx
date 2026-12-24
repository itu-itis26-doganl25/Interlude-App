import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/ui/Avatar';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { colors, spacing, typography } from '@/constants/theme';
import type { RoomMember, RoomUser } from '@/types/models';

const AVATAR_SIZE = 40;

interface Props {
  members: RoomMember[];
  hostId: string;
  userId: string;
  /** Absent when there is nothing to do with a person. */
  onPressUser?: (user: RoomUser) => void;
  onClose: () => void;
  /** Only the host can invite. */
  onInvite?: () => void;
  inviteDisabled: boolean;
}

export function ListenersSheet({
  members,
  hostId,
  userId,
  onPressUser,
  onClose,
  onInvite,
  inviteDisabled,
}: Props) {
  return (
    <BottomSheet title="Listeners" onClose={onClose}>
      <ScrollView>
        {onInvite ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Invite people"
            disabled={inviteDisabled}
            onPress={onInvite}
            style={[styles.row, inviteDisabled && styles.disabled]}
          >
            <Text style={styles.invite}>Invite people</Text>
          </Pressable>
        ) : null}
        {members.map(({ user }) => {
          const isSelf = user.id === userId;
          const content = (
            <>
              <Avatar
                uri={user.avatarUrl}
                name={user.displayName}
                seed={user.id}
                size={AVATAR_SIZE}
              />
              <Text style={styles.name} numberOfLines={1}>
                {isSelf ? `${user.displayName} (you)` : user.displayName}
              </Text>
              {user.id === hostId ? <Text style={styles.host}>Host</Text> : null}
            </>
          );

          return isSelf || !onPressUser ? (
            <View key={user.id} style={styles.row}>
              {content}
            </View>
          ) : (
            <Pressable
              key={user.id}
              accessibilityRole="button"
              accessibilityLabel={`Options for ${user.displayName}`}
              onPress={() => onPressUser(user)}
              style={styles.row}
            >
              {content}
            </Pressable>
          );
        })}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  name: { flex: 1, ...typography.body, color: colors.textPrimary },
  host: { ...typography.label, color: colors.accent },
  invite: { ...typography.subtitle, color: colors.accent },
  disabled: { opacity: 0.4 },
});
