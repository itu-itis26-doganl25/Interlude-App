import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SectionHeader } from '@/components/SectionHeader';
import { LineChart } from '@/components/studio/LineChart';
import { MetricCard } from '@/components/studio/MetricCard';
import { RankedRow } from '@/components/studio/RankedRow';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useStudioAnalytics } from '@/hooks/use-studio-analytics';
import type { StudioRange } from '@/services';
import { formatCount } from '@/utils/format';

const RANGES: { value: StudioRange; label: string }[] = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
];

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export default function StudioScreen() {
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<StudioRange>('7d');
  const { data, loading, error, retry } = useStudioAnalytics(range);

  const router = useRouter();
  const onUpload = () => router.push('/upload-song');

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxxl, gap: spacing.xxl }}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.padded, styles.titleRow]}>
        <Text style={styles.title}>Overview</Text>
        <Pressable
          onPress={onUpload}
          accessibilityRole="button"
          style={({ pressed }) => [styles.upload, pressed && styles.pressed]}
        >
          <Ionicons name="add" size={18} color={colors.onPrimary} />
          <Text style={styles.uploadText}>Upload song</Text>
        </Pressable>
      </View>

      <View style={styles.padded}>
        <SegmentedControl value={range} onChange={setRange} options={RANGES} />
      </View>

      {!data && loading && <ActivityIndicator color={colors.primary} />}

      {!data && error && (
        <View style={styles.message}>
          <Text style={styles.messageText}>{error}</Text>
          <Button title="Try again" variant="secondary" onPress={retry} />
        </View>
      )}

      {data && (
        <View style={[styles.sections, loading && styles.stale]}>
          {/* Metrik kartları */}
          <View style={[styles.padded, styles.grid]}>
            <View style={styles.gridRow}>
              <MetricCard label="Total plays" metric={data.totalPlays} />
              <MetricCard label="Likes" metric={data.totalLikes} />
            </View>
            <View style={styles.gridRow}>
              <MetricCard label="Unique listeners" metric={data.uniqueListeners} />
              <MetricCard label="Room plays" metric={data.roomPlays} />
            </View>
            {data.completionRate || data.newFollowers ? (
              <View style={styles.gridRow}>
                {data.completionRate ? (
                  <MetricCard
                    label="Completion rate"
                    metric={data.completionRate}
                    format={(n) => `${n}%`}
                  />
                ) : null}
                {data.newFollowers ? (
                  <MetricCard label="New followers" metric={data.newFollowers} />
                ) : null}
              </View>
            ) : null}
          </View>

          {/* Çizgi grafik */}
          <View style={styles.padded}>
            <View style={styles.chartCard}>
              <Text style={styles.chartTitle}>Plays over time</Text>
              <LineChart data={data.playsOverTime.map((p) => p.plays)} />
              <View style={styles.axis}>
                {data.playsOverTime.length > 0 ? (
                  <>
                    <Text style={styles.axisText}>{shortDate(data.playsOverTime[0].date)}</Text>
                    <Text style={styles.axisText}>
                      {shortDate(data.playsOverTime[data.playsOverTime.length - 1].date)}
                    </Text>
                  </>
                ) : null}
              </View>
            </View>
          </View>

          {/* En çok dinlenen şarkılar */}
          <View>
            <SectionHeader title="Top songs" />
            {data.topSongs.length === 0 ? (
              <Text style={[styles.padded, styles.messageText]}>No plays in this period.</Text>
            ) : null}
            {data.topSongs.map(({ song, plays }, i) => (
              <RankedRow
                key={song.id}
                rank={i + 1}
                title={song.title}
                subtitle={song.artistName}
                value={formatCount(plays)}
                share={plays / data.topSongs[0].plays}
                artworkSeed={song.id}
              />
            ))}
          </View>

          {/* Albüm performansı */}
          <View>
            {data.albumPerformance.length > 0 ? (
              <SectionHeader title="Album performance" />
            ) : null}
            {data.albumPerformance.map(({ album, plays }, i) => (
              <RankedRow
                key={album.id}
                rank={i + 1}
                title={album.title}
                subtitle={`${album.trackCount} ${album.trackCount === 1 ? 'track' : 'tracks'}`}
                value={formatCount(plays)}
                share={plays / data.albumPerformance[0].plays}
                artworkSeed={album.id}
              />
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  padded: { paddingHorizontal: spacing.xl },
  sections: { gap: spacing.xxl },
  stale: { opacity: 0.5 },
  pressed: { opacity: 0.8 },

  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.display, color: colors.textPrimary },
  upload: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  uploadText: { ...typography.label, color: colors.onPrimary },

  grid: { gap: spacing.md },
  gridRow: { flexDirection: 'row', gap: spacing.md },

  chartCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  chartTitle: { ...typography.label, color: colors.textSecondary },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { ...typography.caption, color: colors.textMuted },

  message: { padding: spacing.xl, gap: spacing.lg, alignItems: 'center' },
  messageText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});