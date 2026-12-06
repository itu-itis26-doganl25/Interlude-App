import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { RoomView } from '@/components/room/RoomView';
import { colors } from '@/constants/theme';
import { getActiveRoom, type ActiveRoom } from '@/stores/active-room';
import { clearPendingInvite } from '@/stores/pending-invite';

interface Target {
  id: string;
  invite?: string;
  startSongId?: string;
}

const SWITCH_QUESTION = 'Leave this room and join the other one?';

function askToSwitch(active: ActiveRoom, onSwitch: () => void, onStay: () => void) {
  const note = active.leaveNote();
  Alert.alert('Switch rooms?', note ? `${SWITCH_QUESTION} ${note}` : SWITCH_QUESTION, [
    { text: 'Stay', style: 'cancel', onPress: onStay },
    { text: 'Switch', style: 'destructive', onPress: onSwitch },
  ]);
}

/**
 * Decides which room may open. A link can add a second room screen or change the
 * parameters of this one; neither may join a room before the user agrees.
 */
export default function RoomScreen() {
  const router = useRouter();
  const { id, invite, startSongId } = useLocalSearchParams<{
    id: string;
    invite?: string;
    startSongId?: string;
  }>();
  const requested: Target = { id, invite, startSongId };

  const [shown, setShown] = useState<Target | null>(() => (getActiveRoom() ? null : requested));
  const [switching, setSwitching] = useState(false);
  const checkedOnOpen = useRef(false);

  useEffect(() => {
    clearPendingInvite(id);
  }, [id]);

  // This screen was opened on top of another room.
  useEffect(() => {
    if (checkedOnOpen.current) return;
    checkedOnOpen.current = true;
    if (shown) return;

    const active = getActiveRoom();
    if (!active) setShown(requested);
    else if (active.roomId === id) router.back();
    else {
      askToSwitch(
        active,
        () => {
          active.release();
          setSwitching(true);
        },
        () => router.back(),
      );
    }
  });

  // Runs after the old room has stopped guarding its screen.
  useEffect(() => {
    if (!switching) return;
    router.dismissTo('/rooms');
    router.push({
      pathname: '/room/[id]',
      params: {
        id,
        ...(invite ? { invite } : {}),
        ...(startSongId ? { startSongId } : {}),
      },
    });
    // Only the decision matters; the parameters are those of this screen.
  }, [switching]);

  // A link changed the room of this very screen.
  useEffect(() => {
    if (!shown || shown.id === id) return;
    const active = getActiveRoom();
    if (!active) {
      setShown(requested);
      return;
    }
    askToSwitch(
      active,
      () => setShown(requested),
      () => router.setParams({ id: shown.id, invite: shown.invite }),
    );
    // Asked once for every new room id.
  }, [id]);

  if (!shown) return <View style={styles.blank} />;

  return (
    <RoomView
      key={shown.id}
      id={shown.id}
      invite={shown.invite}
      startSongId={shown.startSongId}
    />
  );
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: colors.background },
});
