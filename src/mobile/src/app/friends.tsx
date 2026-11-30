import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FriendRow } from '@/components/friends/FriendRow';
import { MiniPlayer } from '@/components/player/MiniPlayer';
import { Button } from '@/components/ui/Button';
import { colors, spacing, typography } from '@/constants/theme';
import { useFriends } from '@/hooks/use-friends';
import { usePlayer } from '@/providers/PlayerProvider';

export default function FriendsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { play, currentSong } = usePlayer();
  const { friends, loading, refreshing, error, refresh, retry } = useFriends();

  const renderContent = () => {
    if (loading) return <ActivityIndicator style={styles.loader} color={colors.primary} />;

    if (error) {
      return (
        <View style={styles.message}>
          <Text style={styles.messageText}>{error}</Text>
          <Button title="Try again" variant="secondary" onPress={retry} />
        </View>
      );
    }

    return (
      <FlatList
        data={friends ?? []}
        keyExtractor={(friend) => friend.user.id}
        renderItem={({ item }) => (
          <FriendRow
            friend={item}
            onOpenProfile={(id) => router.push({ pathname: '/user/[id]', params: { id } })}
            onPlay={(song) => play(song)}
            onJoinRoom={(id) => router.push({ pathname: '/room/[id]', params: { id } })}
          />
        )}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <View style={styles.message}>
            <Text style={styles.messageText}>
              No friends yet. Friends are people you follow who follow you back.
            </Text>
            <Button title="Find people" onPress={() => router.push('/user-search')} />
          </View>
        }
      />
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.content}>{renderContent()}</View>
      {/* The tab bar's mini player is not visible here, so this screen has its own. */}
      <View style={[{ paddingBottom: insets.bottom }, currentSong && styles.playerArea]}>
        <MiniPlayer />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
  playerArea: { backgroundColor: colors.surfaceElevated },
  loader: { marginTop: spacing.xxxl },
  message: { padding: spacing.xl, gap: spacing.lg, alignItems: 'center' },
  messageText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
