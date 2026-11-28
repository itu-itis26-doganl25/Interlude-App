import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { colors, spacing, typography } from '@/constants/theme';
import { usePrivacySettings } from '@/hooks/use-privacy-settings';
import { usePlayer } from '@/providers/PlayerProvider';

export default function SettingsScreen() {
  const { settings, loading, error, saveError, retry, setSetting } = usePrivacySettings();
  const { autoplay, setAutoplay } = usePlayer();
  const router = useRouter();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View>
        <Text style={styles.sectionTitle}>Account</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit profile"
          onPress={() => router.push('/edit-profile')}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <View style={styles.rowTexts}>
            <Text style={styles.rowTitle}>Edit profile</Text>
            <Text style={styles.rowHint}>Change your photo, name and bio</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>
      </View>

      <View>
        <Text style={styles.sectionTitle}>Privacy</Text>
        {settings ? (
          <>
            <SwitchRow
              title="Show Listening now"
              hint="Friends see the song you are playing, and can join if you are in a public room."
              value={settings.showListeningNow}
              onChange={(value) => setSetting('showListeningNow', value)}
            />
            <SwitchRow
              title="Show Recently played"
              hint="Others see your recently played songs on your profile."
              value={settings.showRecentlyPlayed}
              onChange={(value) => setSetting('showRecentlyPlayed', value)}
            />
            {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
          </>
        ) : loading ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <View style={styles.failed}>
            <Text style={styles.message}>{error}</Text>
            <Button title="Try again" variant="secondary" onPress={retry} />
          </View>
        )}
      </View>

      <View>
        <Text style={styles.sectionTitle}>Playback</Text>
        <SwitchRow
          title="Autoplay"
          hint="Keep playing similar songs when your queue ends"
          value={autoplay}
          onChange={setAutoplay}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingVertical: spacing.lg, gap: spacing.xl },
  sectionTitle: {
    ...typography.label,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowTexts: { flex: 1 },
  rowTitle: { ...typography.subtitle, color: colors.textPrimary },
  rowHint: { ...typography.caption, color: colors.textMuted, marginTop: 2 },
  pressed: { opacity: 0.7 },
  loading: { paddingVertical: spacing.xl },
  failed: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md },
  message: { ...typography.body, color: colors.textSecondary },
  error: { ...typography.body, color: colors.danger, paddingHorizontal: spacing.lg },
});
