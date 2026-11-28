import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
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
import { useRoom } from '@/hooks/use-room';
import { useAuth } from '@/providers/AuthProvider';
import type { RoomUser, Song } from '@/types/models';

type Panel =
  | { type: 'listeners' }
  | { type: 'queue' }
  | { type: 'search' }
  | { type: 'person'; user: RoomUser };

const QUEUE_ART_SIZE = 44;

export default function RoomScreen() {
  const router = useRouter();
  const { id, invite, startSongId } = useLocalSearchParams<{
    id: string;
    invite?: string;
    startSongId?: string;
  }>();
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
  const startHandled = useRef(false);

  const memberIds = new Set(members.map((m) => m.user.id));
  const isReconnecting = status === 'reconnecting';
  const isInRoom = status === 'live' || isReconnecting;

  // Adjusted during render, so the private draft is never on screen as a public one.
  if (whisperTo && isInRoom && !memberIds.has(whisperTo.id)) {
    setWhisperTo(null);
    setDraft('');
    setNotice(`${whisperTo.displayName} left the room. Your whisper was discarded.`);
  }

  // ----- leaving -----

  const leaveMessage = () => {
    if (!isHost) return 'You can join again later.';
    if (isReconnecting) return 'You are offline. The room will be handed over shortly.';
    const [next] = members
      .filter((m) => m.user.id !== userId)
      .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
    return next ? `${next.user.displayName} will become the host.` : 'The room will close.';
  };

  usePreventRemove(isInRoom && !leaving, ({ repeat }) => {
    Alert.alert('Leave room?', leaveMessage(), [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          live.leave();
          repeat();
        },
      },
    ]);
  });

  // ----- side effects -----

  useEffect(() => {
    if (!commandError) return;
    Alert.alert(
      'Room',
      commandError === 'not_host'
        ? 'Only the host can do that.'
        : 'Something went wrong in the room.',
    );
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

  // ----- chat -----

  const changeDraft = (text: string) => {
    setDraft(text);
    setNotice(null);
  };

  const send = () => {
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

  // ----- rendering -----

  if (!isInRoom || !room) {
    return (
      <SafeAreaView style={styles.screen}>
        <RoomStatusView
          status={status}
          errorCode={live.errorCode}
          onBack={() => router.back()}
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
            onPressUser={openPerson}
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
              <Button title="Whisper" variant="secondary" onPress={() => startWhisper(panel.user)} />
            </View>
          </BottomSheet>
        );
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <RoomHeader
          room={room}
          onLeave={() => router.back()}
          onShowListeners={() => setPanel({ type: 'listeners' })}
        />

        {isReconnecting ? <Text style={styles.banner}>Reconnecting…</Text> : null}

        <RoomNowPlaying
          playback={playback}
          positionMs={live.positionMs}
          isHost={isHost}
          disabled={isReconnecting}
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
          userId={userId}
          memberIds={memberIds}
          isHost={isHost}
          disabled={isReconnecting}
          onPressUser={openPerson}
          onResolveRequest={live.resolveRequest}
        />

        {notice ? <Text style={styles.note}>{notice}</Text> : null}

        {whisperTo ? (
          <View style={styles.whisperBar}>
            <Text style={styles.whisperText}>{`Whisper to ${whisperTo.displayName}`}</Text>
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
  menu: { paddingHorizontal: spacing.lg },
});
