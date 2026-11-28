import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { colors, spacing, typography } from '@/constants/theme';
import { usePrivacySettings } from '@/hooks/use-privacy-settings';
import { usePlayer } from '@/providers/PlayerProvider';

export default function SettingsScreen() {
  const { settings, loading, error, saveError, retry, setSetting } = usePrivacySettings();
  const { autoplay, setAutoplay } = usePlayer();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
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
  loading: { paddingVertical: spacing.xl },
  failed: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md },
  message: { ...typography.body, color: colors.textSecondary },
  error: { ...typography.body, color: colors.danger, paddingHorizontal: spacing.lg },
});
