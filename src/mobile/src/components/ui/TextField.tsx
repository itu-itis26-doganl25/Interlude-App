import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { colors, radius, spacing, typography } from '@/constants/theme';

export type TextInputHandle = React.ComponentRef<typeof TextInput>;

interface Props extends TextInputProps {
  label: string;
  error?: string;
  inputRef?: React.Ref<TextInputHandle>;
}

export function TextField({ label, error, secureTextEntry, inputRef, style, ...rest }: Props) {
  const { multiline } = rest;
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const isPassword = !!secureTextEntry;

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputRow,
          multiline && styles.multilineRow,
          focused && styles.focused,
          !!error && styles.errorBorder,
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          style={[styles.input, multiline && styles.multilineInput, style]}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          secureTextEntry={isPassword && hidden}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoCapitalize="none"
          {...rest}
        />
        {isPassword && (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10}>
            <Text style={styles.toggle}>{hidden ? 'Show' : 'Hide'}</Text>
          </Pressable>
        )}
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm },
  label: { ...typography.label, color: colors.textSecondary },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    height: 52,
  },
  multilineRow: { height: undefined, minHeight: 104, alignItems: 'stretch' },
  multilineInput: { height: undefined, paddingVertical: spacing.md, textAlignVertical: 'top' },
  focused: { borderColor: colors.primary },
  errorBorder: { borderColor: colors.danger },
  input: { flex: 1, ...typography.body, color: colors.textPrimary, height: '100%' },
  toggle: { ...typography.label, color: colors.accent },
  error: { ...typography.caption, color: colors.danger },
});