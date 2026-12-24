import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiniPlayer } from '@/components/player/MiniPlayer';
import { colors } from '@/constants/theme';
import { usePlayer } from '@/providers/PlayerProvider';

/** The mini player at the bottom of a screen that has no tab bar. */
export function DockedMiniPlayer() {
  const insets = useSafeAreaInsets();
  const { currentSong } = usePlayer();

  return (
    <View style={[{ paddingBottom: insets.bottom }, currentSong && styles.filled]}>
      <MiniPlayer />
    </View>
  );
}

const styles = StyleSheet.create({
  filled: { backgroundColor: colors.surfaceElevated },
});
