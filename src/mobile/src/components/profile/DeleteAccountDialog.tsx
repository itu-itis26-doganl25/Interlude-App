import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { AuthError } from '@/services';

interface Props {
  onClose: () => void;
  /** Resolves once the account is gone. */
  onConfirm: (password: string) => Promise<void>;
}

/** Deleting cannot be undone, so the server asks for the password again. */
export function DeleteAccountDialog({ onClose, onConfirm }: Props) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [deleting, setDeleting] = useState(false);

  const confirm = async () => {
    setError(undefined);
    setDeleting(true);
    try {
      await onConfirm(password);
    } catch (err) {
      setError(
        err instanceof AuthError && err.code === 'INVALID_CREDENTIALS'
          ? err.message
          : 'Your account could not be deleted. Please try again.',
      );
      setDeleting(false);
    }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title}>Delete account?</Text>
          <Text style={styles.message}>
            This will permanently delete your account and all your data. This cannot be undone.
          </Text>
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            error={error}
            secureTextEntry
          />
          <Button
            title="Delete permanently"
            variant="danger"
            onPress={confirm}
            disabled={!password}
            loading={deleting}
          />
          <Button title="Cancel" variant="secondary" onPress={onClose} disabled={deleting} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.overlay,
  },
  card: {
    gap: spacing.lg,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceElevated,
  },
  title: { ...typography.subtitle, color: colors.textPrimary },
  message: { ...typography.body, color: colors.textSecondary },
});
