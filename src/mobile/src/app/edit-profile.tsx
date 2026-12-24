import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePreventRemove, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { colors, spacing, typography } from '@/constants/theme';
import { useEditProfile } from '@/hooks/use-edit-profile';
import { useAuth } from '@/providers/AuthProvider';
import type { User } from '@/types/models';
import { PROFILE_LIMITS } from '@/utils/profile-validation';

export default function EditProfileScreen() {
  const { user, updateUser } = useAuth();
  if (!user) return null;
  return <EditProfileForm me={user} onSaved={updateUser} />;
}

function EditProfileForm({ me, onSaved }: { me: User; onSaved: (user: User) => void }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const form = useEditProfile(me.id, onSaved);
  const { profile, draft, errors, saving, saved, dirty } = form;

  usePreventRemove(dirty && !saved, ({ repeat }) => {
    Alert.alert('Discard changes?', 'Your changes will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => repeat() },
    ]);
  });

  // In an effect, so the guard above is already off when the screen is left.
  useEffect(() => {
    if (saved) router.back();
  }, [saved, router]);

  if (!profile || !draft) {
    return (
      <View style={styles.center}>
        {form.loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text style={styles.message}>{form.loadError}</Text>
            <Button title="Try again" variant="secondary" onPress={form.retry} />
          </>
        )}
      </View>
    );
  }

  const isMusician = profile.user.role === 'musician';

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.photo}>
          <Avatar uri={form.photoUri} name={draft.displayName} seed={me.id} size={104} />
          <View style={styles.photoButtons}>
            <Button
              title="Change photo"
              variant="secondary"
              disabled={saving}
              onPress={() => {
                void form.pickPhoto();
              }}
            />
            {form.photoUri ? (
              <Button
                title="Remove photo"
                variant="danger"
                disabled={saving}
                onPress={form.removePhoto}
              />
            ) : null}
          </View>
          {form.photoError ? <Text style={styles.error}>{form.photoError}</Text> : null}
        </View>

        <TextField
          label="Display name"
          value={draft.displayName}
          onChangeText={(displayName) => form.change({ displayName })}
          error={errors.displayName}
          editable={!saving}
          autoCapitalize="words"
        />
        <TextField
          label="Bio"
          value={draft.bio}
          onChangeText={(bio) => form.change({ bio })}
          error={errors.bio}
          editable={!saving}
          placeholder={`Up to ${PROFILE_LIMITS.bioMax} characters`}
          autoCapitalize="sentences"
          multiline
        />

        {isMusician ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Links</Text>
            {draft.links.map((link, index) => (
              <View key={link.key} style={styles.link}>
                <TextField
                  label={`Link ${index + 1} name`}
                  value={link.label}
                  onChangeText={(label) => form.changeLink(link.key, { label })}
                  error={errors.links[index]?.label}
                  editable={!saving}
                  placeholder="Instagram"
                />
                <TextField
                  label={`Link ${index + 1} address`}
                  value={link.url}
                  onChangeText={(url) => form.changeLink(link.key, { url })}
                  error={errors.links[index]?.url}
                  editable={!saving}
                  placeholder="https://"
                  keyboardType="url"
                  autoCorrect={false}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove link ${index + 1}`}
                  disabled={saving}
                  onPress={() => form.removeLink(index)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.removeLink, pressed && styles.pressed]}
                >
                  <Text style={styles.removeLinkText}>Remove</Text>
                </Pressable>
              </View>
            ))}
            {draft.links.length < PROFILE_LIMITS.links ? (
              <Button title="Add link" variant="secondary" disabled={saving} onPress={form.addLink} />
            ) : null}
          </View>
        ) : null}

        {form.saveError ? <Text style={styles.error}>{form.saveError}</Text> : null}
        <Button
          title="Save"
          disabled={!dirty}
          loading={saving}
          onPress={() => {
            void form.save();
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  center: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
  },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  photo: { alignItems: 'center', gap: spacing.md },
  photoButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.md,
  },
  section: { gap: spacing.lg },
  sectionTitle: { ...typography.label, color: colors.textSecondary, textTransform: 'uppercase' },
  link: { gap: spacing.sm },
  removeLink: { alignSelf: 'flex-end' },
  removeLinkText: { ...typography.label, color: colors.danger },
  pressed: { opacity: 0.7 },
  error: { ...typography.body, color: colors.danger, textAlign: 'center' },
});
