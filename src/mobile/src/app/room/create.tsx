import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useCreateRoom } from '@/hooks/use-create-room';
import { ROOM_NAME_MAX } from '@/services';
import type { RoomVisibility } from '@/types/models';

const VISIBILITY_OPTIONS: { value: RoomVisibility; label: string }[] = [
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Private' },
];

const VISIBILITY_NOTES: Record<RoomVisibility, string> = {
  public: 'Anyone can find and join this room.',
  private: 'Hidden from lists. People join only with your invite link.',
};

export default function CreateRoomScreen() {
  const router = useRouter();
  // Set when the form is opened from the player's "Listen together".
  const { songId, songTitle } = useLocalSearchParams<{ songId?: string; songTitle?: string }>();
  const { submit, submitting, nameError, formError, clearNameError } = useCreateRoom();
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [autoApprove, setAutoApprove] = useState(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const changeName = (value: string) => {
    setName(value);
    clearNameError();
  };

  const createRoom = async () => {
    const room = await submit({ name, visibility, autoApprove });
    // The screen may have been dismissed while the request was running.
    if (!room || !isMounted.current) return;
    router.replace({
      pathname: '/room/[id]',
      params: songId ? { id: room.id, startSongId: songId } : { id: room.id },
    });
  };

  // Event handlers return nothing; tests would otherwise wait for the whole request.
  const handleSubmit = () => {
    void createRoom();
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          disabled={submitting}
          onPress={() => router.back()}
          style={submitting && styles.disabled}
        >
          <Ionicons name="close" size={28} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.title}>New room</Text>
        <View style={styles.sideSlot} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          {songTitle ? <Text style={styles.note}>{`Starts with: ${songTitle}`}</Text> : null}

          <View style={styles.group}>
            <TextField
              label="Room name"
              accessibilityLabel="Room name"
              value={name}
              onChangeText={changeName}
              error={nameError ?? undefined}
              placeholder="What are we listening to?"
              maxLength={ROOM_NAME_MAX}
              autoFocus
              autoCapitalize="sentences"
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />
            <Text style={styles.counter}>
              {name.length}/{ROOM_NAME_MAX}
            </Text>
          </View>

          <View style={styles.group}>
            <SegmentedControl options={VISIBILITY_OPTIONS} value={visibility} onChange={setVisibility} />
            <Text style={styles.note}>{VISIBILITY_NOTES[visibility]}</Text>
          </View>

          {visibility === 'private' ? (
            <View style={styles.switchRow}>
              <View style={styles.switchTexts}>
                <Text style={styles.switchTitle}>Auto-approve</Text>
                <Text style={styles.note}>
                  {autoApprove
                    ? 'People with the link join right away.'
                    : 'You approve each person before they join.'}
                </Text>
              </View>
              <Switch
                accessible
                accessibilityRole="switch"
                accessibilityLabel="Auto-approve"
                value={autoApprove}
                onValueChange={setAutoApprove}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.onPrimary}
                ios_backgroundColor={colors.border}
              />
            </View>
          ) : null}

          {formError ? (
            <View style={styles.formError}>
              <Text style={styles.formErrorText}>{formError}</Text>
            </View>
          ) : null}

          <Button title="Create room" onPress={handleSubmit} loading={submitting} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  title: { ...typography.subtitle, color: colors.textPrimary },
  sideSlot: { width: 28 },
  disabled: { opacity: 0.4 },
  form: { padding: spacing.xl, gap: spacing.xl },
  group: { gap: spacing.sm },
  counter: { ...typography.caption, color: colors.textMuted, textAlign: 'right' },
  note: { ...typography.caption, color: colors.textSecondary },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  switchTexts: { flex: 1, gap: spacing.xs },
  switchTitle: { ...typography.subtitle, color: colors.textPrimary },
  formError: {
    backgroundColor: colors.dangerSurface,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  formErrorText: { ...typography.body, color: colors.danger },
});