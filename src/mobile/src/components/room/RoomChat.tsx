import { useRef } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';
import type { JoinRequest, RoomMessage, RoomUser } from '@/types/models';
import { Avatar } from '@/components/ui/Avatar';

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
  /** Absent when there is nothing to do with a person. */
  onPressUser?: (user: RoomUser) => void;
  onResolveRequest: (messageId: string, approve: boolean) => void;
}

type RowProps = Omit<Props, 'messages' | 'joinRequests' | 'onResolveJoin'> & {
  message: RoomMessage;
  /** First and last of a run of messages from the same person. */
  startsGroup: boolean;
  endsGroup: boolean;
};

type ChatItem =
  | { key: string; at: string; message: RoomMessage }
  | { key: string; at: string; join: JoinRequest };

const AVATAR_SIZE = 30;

/** Messages with the same key that follow each other are shown as one group. */
function groupOf(item: ChatItem | undefined): string | null {
  if (!item || 'join' in item) return null;
  const { kind, author, to, id } = item.message;
  if (!author || kind === 'system') return null;
  // A song request is a card of its own.
  return kind === 'request' ? id : `${author.id}:${kind}:${to?.id ?? ''}`;
}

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
  startsGroup,
  endsGroup,
  userId,
  memberIds,
  isHost,
  disabled,
  onPressUser,
  onResolveRequest,
}: RowProps) {
  const { author, song } = message;

  if (message.kind === 'system' || !author) {
    return <Text style={[styles.system, styles.spaced]}>{message.text}</Text>;
  }

  const isOwn = author.id === userId;
  const isWhisper = message.kind === 'whisper';
  const hasMenu = !!onPressUser && !isOwn && memberIds.has(author.id);

  let heading: string | null = !isOwn && startsGroup ? author.displayName : null;
  if (isWhisper && startsGroup) {
    heading = isOwn
      ? `Whisper to ${message.to?.displayName}`
      : `Whisper from ${author.displayName}`;
  }
  if (message.kind === 'request') {
    heading = `${isOwn ? 'You' : author.displayName} requested`;
  }

  const headingText = heading ? (
    <Text style={[styles.heading, isWhisper && styles.whisperHeading]}>{heading}</Text>
  ) : null;

  const avatar = (
    <Avatar uri={author.avatarUrl} name={author.displayName} seed={author.id} size={AVATAR_SIZE} />
  );

  return (
    <View style={[styles.row, isOwn && styles.ownRow, startsGroup && styles.spaced]}>
      {isOwn ? null : (
        <View style={styles.avatarSlot}>
          {!endsGroup ? null : hasMenu ? (
            // The name above is the button screen readers use.
            <Pressable accessible={false} onPress={() => onPressUser?.(author)}>
              {avatar}
            </Pressable>
          ) : (
            avatar
          )}
        </View>
      )}

      <View style={[styles.column, isOwn && styles.ownColumn]}>
        {headingText && hasMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Options for ${author.displayName}`}
            hitSlop={4}
            onPress={() => onPressUser?.(author)}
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
          <View
            style={[
              styles.bubble,
              isOwn ? styles.ownBubble : styles.otherBubble,
              // The corner towards the sender is flat where a group goes on.
              !startsGroup && (isOwn ? styles.ownJoinTop : styles.otherJoinTop),
              !endsGroup && (isOwn ? styles.ownJoinBottom : styles.otherJoinBottom),
              isWhisper && styles.whisper,
            ]}
          >
            <Text style={styles.text}>{message.text}</Text>
          </View>
        )}
      </View>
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
      renderItem={({ item, index }) => {
        if ('join' in item) {
          return (
            <View style={styles.spaced}>
              <JoinRequestCard
                request={item.join}
                disabled={rowProps.disabled}
                onResolve={onResolveJoin}
              />
            </View>
          );
        }
        const group = groupOf(item);
        return (
          <MessageRow
            message={item.message}
            startsGroup={group === null || group !== groupOf(items[index - 1])}
            endsGroup={group === null || group !== groupOf(items[index + 1])}
            {...rowProps}
          />
        );
      }}
      // The list gets shorter when the keyboard opens; the newest stays in view.
      onLayout={() => listRef.current?.scrollToEnd({ animated: false })}
      onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
      keyboardShouldPersistTaps="handled"
      ListEmptyComponent={<Text style={styles.system}>No messages yet. Say hi!</Text>}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'flex-end', padding: spacing.lg },
  spaced: { marginTop: spacing.md },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: 2 },
  ownRow: { justifyContent: 'flex-end' },
  avatarSlot: { width: AVATAR_SIZE },
  column: { flexShrink: 1, maxWidth: '80%', alignItems: 'flex-start', gap: 2 },
  ownColumn: { alignItems: 'flex-end' },
  bubble: { borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  otherBubble: { backgroundColor: colors.surfaceElevated },
  ownBubble: { backgroundColor: colors.primary },
  otherJoinTop: { borderTopLeftRadius: spacing.xs },
  otherJoinBottom: { borderBottomLeftRadius: spacing.xs },
  ownJoinTop: { borderTopRightRadius: spacing.xs },
  ownJoinBottom: { borderBottomRightRadius: spacing.xs },
  whisper: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.accent },
  heading: { ...typography.label, color: colors.textSecondary, marginHorizontal: spacing.xs },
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
