import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ListenersSheet } from '@/components/room/ListenersSheet';
import { RoomChat } from '@/components/room/RoomChat';
import { RoomHeader } from '@/components/room/RoomHeader';
import { RoomMessageInput } from '@/components/room/RoomMessageInput';
import { RoomNowPlaying } from '@/components/room/RoomNowPlaying';
import { RoomStatusView } from '@/components/room/RoomStatusView';
import { SongSearchSheet } from '@/components/room/SongSearchSheet';
import { Artwork } from '@/components/ui/Artwork';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { MediaRow } from '@/components/ui/MediaRow';
import { colors, spacing, typography } from '@/constants/theme';
import { useRoom, type RoomStatus } from '@/hooks/use-room';
import { useAuth } from '@/providers/AuthProvider';
import { claimActiveRoom } from '@/stores/active-room';
import type { RoomErrorCode } from '@/services';
import type { RoomUser, Song } from '@/types/models';

type Panel =
  | { type: 'listeners' }
  | { type: 'queue' }
  | { type: 'search' }
  | { type: 'person'; user: RoomUser };

const QUEUE_ART_SIZE = 44;

/** While in one of these, the user is in the room or on the way in. */
const OPEN_STATUSES: RoomStatus[] = ['connecting', 'pending_approval', 'live', 'reconnecting'];

interface Props {
  id: string;
  invite?: string;
  startSongId?: string;
}

const COMMAND_ERRORS: Partial<Record<RoomErrorCode, string>> = {
  not_host: 'Only the host can do that.',
  room_full: 'The room is full.',
  slow_down: 'You are sending messages too fast.',
  queue_empty: 'No songs are waiting in the queue.',
  already_requested: 'You already requested this song.',
  song_unavailable: "This song can't be played in a room.",
  media_unavailable: 'Room audio is not available right now.',
  unsupported: "The server doesn't support this yet.",
};

/** One open room. The route decides which room is shown; see app/room/[id]. */
export function RoomView({ id, invite, startSongId }: Props) {
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const live = useRoom(id, invite);
  const { status, room, members, queue, playback, isHost, commandError } = live;
  const { addSong, clearCommandError } = live;

  const [panel, setPanel] = useState<Panel | null>(null);
  const [draft, setDraft] = useState('');
  const [whisperTo, setWhisperTo] = useState<RoomUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const startHandled = useRef(false);
  const sharing = useRef(false);

  const memberIds = new Set(members.map((m) => m.user.id));
  const isReconnecting = status === 'reconnecting';
  const isInRoom = status === 'live' || isReconnecting;
  const { features } = live;
  const canActOnPeople = features.whisper || (isHost && features.moderation);

  // The whisper stays selected when its target is gone, so a private draft never
  // turns into a public message; only cancelling does that.
  const whisperTargetGone = !!whisperTo && isInRoom && !memberIds.has(whisperTo.id);

  // ----- leaving -----

  /** What happens to the room when its host leaves; null for everyone else. */
  const leaveNote = () => {
    if (!isInRoom || !isHost) return null;
    if (isReconnecting) return 'You are offline. The room will be handed over shortly.';
    const [next] = members
      .filter((m) => m.user.id !== userId)
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
    return next ? `${next.user.displayName} will become the host.` : 'The room will close.';
  };

  const confirmLeave = (afterLeaving: () => void) => {
    Alert.alert('Leave room?', leaveNote() ?? 'You can join again later.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          live.leave();
          afterLeaving();
        },
      },
    ]);
  };

  usePreventRemove(isInRoom && !leaving, ({ repeat }) => confirmLeave(repeat));

  // A room opened straight from a link may have nothing underneath it.
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/rooms');
  };

  const pressLeave = () => {
    if (router.canGoBack()) router.back();
    else confirmLeave(() => setExiting(true));
  };

  // Runs after the render that stopped guarding the screen.
  useEffect(() => {
    if (exiting) router.replace('/rooms');
  }, [exiting, router]);

  // Claimed again after every render, so the entry always sees current values.
  useEffect(() => {
    if (leaving || !OPEN_STATUSES.includes(status)) return;
    const unclaim = claimActiveRoom({
      roomId: id,
      leaveNote,
      release: () => {
        unclaim();
        setLeaving(true);
        live.leave();
      },
    });
    return unclaim;
  });

  // ----- side effects -----

  useEffect(() => {
    if (!commandError) return;
    Alert.alert('Room', COMMAND_ERRORS[commandError] ?? 'Something went wrong in the room.');
    clearCommandError();
  }, [commandError, clearCommandError]);

  // "Listen together": start the carried song, only if the room is empty when it first opens.
  useEffect(() => {
    if (startHandled.current || status !== 'live') return;
    startHandled.current = true;
    if (startSongId && isHost && playback && !playback.song && queue.length === 0) {
      addSong(startSongId);
    }
  }, [status, startSongId, isHost, playback, queue, addSong]);

  // ----- invite link -----

  const shareLink = async () => {
    if (sharing.current || !room) return;
    sharing.current = true;
    try {
      const link = await live.getInviteLink();
      if (link) {
        await Share.share({ message: `Join my room "${room.name}" on Interlude: ${link}` });
      }
    } catch {
      Alert.alert('Room', 'Could not create the invite link.');
    } finally {
      sharing.current = false;
    }
  };

  // Event handlers return nothing; tests would otherwise wait for the share sheet.
  const handleShare = () => {
    void shareLink();
  };

  // ----- chat -----

  const changeDraft = (text: string) => {
    setDraft(text);
    setNotice(null);
  };

  const send = () => {
    if (whisperTo && whisperTargetGone) {
      setNotice(`${whisperTo.displayName} left the room. Your whisper was not sent.`);
      return;
    }
    const sent = whisperTo ? live.whisper(whisperTo.id, draft) : live.sendChat(draft);
    if (sent) setDraft('');
  };

  const startWhisper = (target: RoomUser) => {
    // A draft written for someone else must not follow into this whisper.
    if (whisperTo && whisperTo.id !== target.id) setDraft('');
    setWhisperTo(target);
    setNotice(null);
    setPanel(null);
  };

  const cancelWhisper = () => {
    setWhisperTo(null);
    setDraft('');
  };

  const openPerson = (target: RoomUser) => setPanel({ type: 'person', user: target });
  const closePanel = () => setPanel(null);

  const pickSong = (song: Song) => {
    if (isHost) live.addSong(song.id);
    else live.requestSong(song.id);
    closePanel();
  };

  // ----- moderation -----

  const kick = (target: RoomUser) => {
    live.kick(target.id);
    closePanel();
  };

  const confirmBan = (target: RoomUser) => {
    closePanel();
    Alert.alert(`Ban ${target.displayName}?`, "They won't be able to join this room again.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Ban', style: 'destructive', onPress: () => live.ban(target.id) },
    ]);
  };

  // ----- rendering -----

  if (!isInRoom || !room) {
    return (
      <SafeAreaView style={styles.screen}>
        <RoomStatusView
          status={status}
          errorCode={live.errorCode}
          onBack={goBack}
          onBackToRooms={() => router.dismissTo('/rooms')}
          onRetry={live.retry}
        />
      </SafeAreaView>
    );
  }

  const renderPanel = () => {
    if (!panel) return null;
    switch (panel.type) {
      case 'listeners':
        return (
          <ListenersSheet
            members={members}
            hostId={room.hostId}
            userId={userId}
            onPressUser={canActOnPeople ? openPerson : undefined}
            onInvite={isHost ? handleShare : undefined}
            inviteDisabled={isReconnecting}
            onClose={closePanel}
          />
        );
      case 'queue':
        return (
          <BottomSheet title="Queue" onClose={closePanel}>
            <ScrollView>
              {queue.map((song, index) => (
                <MediaRow
                  key={`${song.id}-${index}`}
                  title={song.title}
                  subtitle={song.artistName}
                  leading={<Artwork uri={song.coverUrl} seed={song.id} size={QUEUE_ART_SIZE} />}
                />
              ))}
            </ScrollView>
          </BottomSheet>
        );
      case 'search':
        return (
          <SongSearchSheet
            title={isHost ? 'Add a song' : 'Request a song'}
            onPick={pickSong}
            onClose={closePanel}
          />
        );
      case 'person':
        if (!memberIds.has(panel.user.id)) return null;
        return (
          <BottomSheet title={panel.user.displayName} onClose={closePanel}>
            <View style={styles.menu}>
              {features.whisper ? (
                <Button
                  title="Whisper"
                  variant="secondary"
                  onPress={() => startWhisper(panel.user)}
                />
              ) : null}
              {isHost && features.moderation ? (
                <>
                  <Button
                    title="Kick"
                    variant="secondary"
                    disabled={isReconnecting}
                    onPress={() => kick(panel.user)}
                  />
                  <Button
                    title="Ban"
                    variant="danger"
                    disabled={isReconnecting}
                    onPress={() => confirmBan(panel.user)}
                  />
                </>
              ) : null}
            </View>
          </BottomSheet>
        );
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      {/* Needed on Android too: the window does not shrink for the keyboard. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <RoomHeader
          room={room}
          onLeave={pressLeave}
          onShowListeners={() => setPanel({ type: 'listeners' })}
          onShare={isHost ? handleShare : undefined}
          shareDisabled={isReconnecting}
        />

        {isReconnecting ? <Text style={styles.banner}>Reconnecting…</Text> : null}

        <RoomNowPlaying
          playback={playback}
          positionMs={live.positionMs}
          isHost={isHost}
          disabled={isReconnecting}
          showProgress={features.position && playback?.audible !== false}
          onPlayPause={live.playPause}
          onSkip={live.skip}
        />

        {queue.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open queue"
            onPress={() => setPanel({ type: 'queue' })}
            style={styles.upNext}
          >
            <Text style={styles.upNextText} numberOfLines={1}>
              {`Up next: ${queue[0].title}${queue.length > 1 ? ` +${queue.length - 1}` : ''}`}
            </Text>
          </Pressable>
        ) : null}

        {live.historyError ? (
          <Text style={styles.note}>{"Couldn't load earlier messages."}</Text>
        ) : null}

        <RoomChat
          messages={live.messages}
          joinRequests={isHost ? live.joinRequests : []}
          userId={userId}
          memberIds={memberIds}
          isHost={isHost}
          disabled={isReconnecting}
          onPressUser={canActOnPeople ? openPerson : undefined}
          onResolveRequest={live.resolveRequest}
          onResolveJoin={live.resolveJoin}
        />

        {notice ? <Text style={styles.note}>{notice}</Text> : null}

        {whisperTo ? (
          <View style={styles.whisperBar}>
            <View>
              <Text style={styles.whisperText}>{`Whisper to ${whisperTo.displayName}`}</Text>
              {whisperTargetGone ? (
                <Text style={styles.gone}>{`${whisperTo.displayName} left the room.`}</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel whisper"
              hitSlop={12}
              onPress={cancelWhisper}
            >
              <Text style={styles.whisperText}>✕</Text>
            </Pressable>
          </View>
        ) : null}

        <RoomMessageInput
          value={draft}
          onChangeText={changeDraft}
          onSend={send}
          songLabel={isHost ? 'Add song' : 'Request song'}
          onPressSong={() => setPanel({ type: 'search' })}
          disabled={isReconnecting}
        />

        {renderPanel()}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  banner: {
    ...typography.label,
    color: colors.textPrimary,
    textAlign: 'center',
    backgroundColor: colors.surfaceElevated,
    paddingVertical: spacing.sm,
  },
  upNext: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  upNextText: { ...typography.label, color: colors.textSecondary },
  note: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    padding: spacing.sm,
  },
  whisperBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  whisperText: { ...typography.label, color: colors.accent },
  gone: { ...typography.caption, color: colors.textMuted },
  menu: { paddingHorizontal: spacing.lg, gap: spacing.md },
});
