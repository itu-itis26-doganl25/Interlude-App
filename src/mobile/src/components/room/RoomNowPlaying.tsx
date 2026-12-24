import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Artwork } from '@/components/ui/Artwork';
import { colors, spacing, typography } from '@/constants/theme';
import type { RoomPlayback } from '@/types/models';
import { formatDuration } from '@/utils/format';

const ART_SIZE = 64;

interface Props {
  playback: RoomPlayback | null;
  positionMs: number;
  isHost: boolean;
  disabled: boolean;
  showProgress: boolean;
  onPlayPause: () => void;
  onSkip: () => void;
}

export function RoomNowPlaying({
  playback,
  positionMs,
  isHost,
  disabled,
  showProgress,
  onPlayPause,
  onSkip,
}: Props) {
  const song = playback?.song;

  if (!song) {
    return (
      <Text style={styles.empty}>
        {isHost ? 'Add a song to start the music.' : 'Waiting for the host to play something.'}
      </Text>
    );
  }

  const fraction = Math.min(positionMs / song.durationMs, 1);

  return (
    <View style={styles.container}>
      <View style={styles.songRow}>
        <Artwork uri={song.coverUrl} seed={song.id} size={ART_SIZE} />
        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={1}>
            {song.title}
          </Text>
          <Text style={styles.artist} numberOfLines={1}>
            {song.artistName}
          </Text>
        </View>
        {isHost ? (
          <View style={[styles.controls, disabled && styles.disabled]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playback.isPlaying ? 'Pause' : 'Play'}
              hitSlop={8}
              disabled={disabled}
              onPress={onPlayPause}
            >
              <Ionicons
                name={playback.isPlaying ? 'pause' : 'play'}
                size={30}
                color={colors.textPrimary}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip song"
              hitSlop={8}
              disabled={disabled}
              onPress={onSkip}
            >
              <Ionicons name="play-skip-forward" size={26} color={colors.textPrimary} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {showProgress ? (
        <>
          {/* Read-only: only the host's server state moves the position. */}
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Song progress"
            accessibilityValue={{ min: 0, max: song.durationMs, now: Math.round(positionMs) }}
            style={styles.track}
          >
            <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
          </View>
          <View style={styles.times}>
            <Text style={styles.time}>{formatDuration(positionMs)}</Text>
            <Text style={styles.time}>{formatDuration(song.durationMs)}</Text>
          </View>
        </>
      ) : (
        <Text style={styles.time}>{playback.isPlaying ? 'Playing' : 'Paused'}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  texts: { flex: 1 },
  title: { ...typography.subtitle, color: colors.textPrimary },
  artist: { ...typography.caption, color: colors.textSecondary },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  disabled: { opacity: 0.4 },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.primary },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { ...typography.caption, color: colors.textMuted },
  empty: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    padding: spacing.xl,
  },
});
