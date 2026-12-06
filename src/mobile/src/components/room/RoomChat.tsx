import { useRef } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';
import type { JoinRequest, RoomMessage, RoomUser } from '@/types/models';

interface Props {
  messages: RoomMessage[];
  /** Pass only for the host; each one becomes a card in the chat. */
  joinRequests: JoinRequest[];
  onResolveJoin: (requestId: string, approve: boolean) => void;
  userId: string;
  /** People still in the room; only they get a menu. */
  memberIds: Set<string>;
  isHost: boolean;
  disabled: boolean;
  onPressUser: (user: RoomUser) => void;
  onResolveRequest: (messageId: string, approve: boolean) => void;
}

type RowProps = Omit<Props, 'messages' | 'joinRequests' | 'onResolveJoin'> & {
  message: RoomMessage;
};

type ChatItem =
  | { key: string; at: string; message: RoomMessage }
  | { key: string; at: string; join: JoinRequest };

function JoinRequestCard({
  request,
  disabled,
  onResolve,
}: {
  request: JoinRequest;
  disabled: boolean;
  onResolve: Props['onResolveJoin'];
}) {
  const name = request.user.displayName;

  return (
    <View style={styles.card}>
      <Text style={styles.songTitle}>{`${name} wants to join`}</Text>
      <View style={styles.cardActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Approve ${name}`}
          disabled={disabled}
          onPress={() => onResolve(request.id, true)}
          style={[styles.action, styles.approve, disabled && styles.disabled]}
        >
          <Text style={styles.actionText}>Approve</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decline ${name}`}
          disabled={disabled}
          onPress={() => onResolve(request.id, false)}
          style={[styles.action, disabled && styles.disabled]}
        >
          <Text style={styles.actionText}>Decline</Text>
        </Pressable>
      </View>
    </View>
  );
}

function MessageRow({
  message,
  userId,
  memberIds,
  isHost,
  disabled,
  onPressUser,
  onResolveRequest,
}: RowProps) {
  const { author, song } = message;

  if (message.kind === 'system' || !author) {
    return <Text style={styles.system}>{message.text}</Text>;
  }

  const isOwn = author.id === userId;
  const name = isOwn ? 'You' : author.displayName;

  let heading = name;
  if (message.kind === 'whisper') {
    heading = isOwn ? `Whisper to ${message.to?.displayName}` : `Whisper from ${name}`;
  }
  if (message.kind === 'request') heading = `${name} requested`;

  const headingText = (
    <Text style={[styles.heading, message.kind === 'whisper' && styles.whisperHeading]}>
      {heading}
    </Text>
  );

  return (
    <View style={[styles.message, message.kind === 'whisper' && styles.whisper]}>
      {!isOwn && memberIds.has(author.id) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Options for ${author.displayName}`}
          hitSlop={4}
          onPress={() => onPressUser(author)}
          style={styles.nameButton}
        >
          {headingText}
        </Pressable>
      ) : (
        headingText
      )}

      {message.kind === 'request' && song ? (
        <View style={styles.card}>
          <Text style={styles.songTitle} numberOfLines={1}>
            {song.title}
          </Text>
          <Text style={styles.songArtist} numberOfLines={1}>
            {song.artistName}
          </Text>

          {message.requestStatus === 'pending' && isHost ? (
            <View style={styles.cardActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${song.title} requested by ${author.displayName} to queue`}
                disabled={disabled}
                onPress={() => onResolveRequest(message.id, true)}
                style={[styles.action, styles.approve, disabled && styles.disabled]}
              >
                <Text style={styles.actionText}>Add to queue</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Decline ${song.title} requested by ${author.displayName}`}
                disabled={disabled}
                onPress={() => onResolveRequest(message.id, false)}
                style={[styles.action, disabled && styles.disabled]}
              >
                <Text style={styles.actionText}>Decline</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.requestStatus}>
              {message.requestStatus === 'queued'
                ? 'Added to queue'
                : message.requestStatus === 'rejected'
                  ? 'Declined'
                  : 'Waiting for host'}
            </Text>
          )}
        </View>
      ) : (
        <Text style={styles.text}>{message.text}</Text>
      )}
    </View>
  );
}

export function RoomChat({ messages, joinRequests, onResolveJoin, ...rowProps }: Props) {
  const listRef = useRef<FlatList<ChatItem>>(null);

  const items: ChatItem[] = [
    ...messages.map((message) => ({ key: `m-${message.id}`, at: message.sentAt, message })),
    ...joinRequests.map((join) => ({ key: `j-${join.id}`, at: join.requestedAt, join })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <FlatList
      ref={listRef}
      style={styles.list}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) =>
        'join' in item ? (
          <JoinRequestCard
            request={item.join}
            disabled={rowProps.disabled}
            onResolve={onResolveJoin}
          />
        ) : (
          <MessageRow message={item.message} {...rowProps} />
        )
      }
      onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
      keyboardShouldPersistTaps="handled"
      ListEmptyComponent={<Text style={styles.system}>No messages yet. Say hi!</Text>}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'flex-end', padding: spacing.lg, gap: spacing.md },
  message: { gap: 2 },
  whisper: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    padding: spacing.sm,
  },
  nameButton: { alignSelf: 'flex-start' },
  heading: { ...typography.label, color: colors.textSecondary },
  whisperHeading: { color: colors.accent },
  text: { ...typography.body, color: colors.textPrimary },
  system: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  songTitle: { ...typography.subtitle, color: colors.textPrimary },
  songArtist: { ...typography.caption, color: colors.textSecondary },
  cardActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  action: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  approve: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionText: { ...typography.label, color: colors.textPrimary },
  disabled: { opacity: 0.4 },
  requestStatus: { ...typography.caption, color: colors.textMuted, marginTop: spacing.xs },
});
