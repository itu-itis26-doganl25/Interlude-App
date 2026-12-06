import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';

const MESSAGE_MAX = 300;

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  songLabel: 'Add song' | 'Request song';
  onPressSong: () => void;
  disabled: boolean;
}

export function RoomMessageInput({
  value,
  onChangeText,
  onSend,
  songLabel,
  onPressSong,
  disabled,
}: Props) {
  return (
    <View style={[styles.row, disabled && styles.disabled]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={songLabel}
        hitSlop={8}
        disabled={disabled}
        onPress={onPressSong}
      >
        <Ionicons name="musical-notes" size={24} color={colors.textPrimary} />
      </Pressable>
      <TextInput
        accessibilityLabel="Message"
        placeholder="Message…"
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.primary}
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSend}
        submitBehavior="submit"
        returnKeyType="send"
        maxLength={MESSAGE_MAX}
        editable={!disabled}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send message"
        hitSlop={8}
        disabled={disabled}
        onPress={onSend}
      >
        <Ionicons name="send" size={22} color={colors.primary} />
      </Pressable>
    </View>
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
  disabled: { opacity: 0.5 },
  input: {
    flex: 1,
    ...typography.body,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    height: 44,
  },
});
