import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RoomCard } from '@/components/RoomCard';
import { Button } from '@/components/ui/Button';
import { colors, spacing, typography } from '@/constants/theme';
import { useRooms } from '@/hooks/use-rooms';
import type { Room } from '@/types/models';

export default function RoomsScreen() {
  const router = useRouter();
  const openCreate = () => router.push('/room/create');
  const openRoom = (room: Room) =>
    router.push({ pathname: '/room/[id]', params: { id: room.id } });
  const { rooms, loading, refreshing, error, retry, refresh, revalidate } = useRooms();
  const isFirstFocus = useRef(true);

  useFocusEffect(
    useCallback(() => {
      // The hook already loads on mount.
      if (isFirstFocus.current) {
        isFirstFocus.current = false;
        return;
      }
      revalidate();
    }, [revalidate]),
  );

  const renderBody = () => {
    if (!rooms) {
      if (error && !loading) {
        return (
          <View style={styles.center}>
            <Text style={styles.message}>{error}</Text>
            <Button title="Try again" variant="secondary" onPress={retry} />
          </View>
        );
      }
      return (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    }

    return (
      <FlatList
        testID="rooms-list"
        data={rooms}
        keyExtractor={(room) => room.id}
        renderItem={({ item }) => <RoomCard room={item} onPress={openRoom} fullWidth />}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.message}>No live rooms right now.</Text>
            <Button title="Create a room" onPress={openCreate} />
          </View>
        }
      />
    );
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Rooms</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create room"
          hitSlop={8}
          onPress={openCreate}
        >
          <Ionicons name="add" size={28} color={colors.textPrimary} />
        </Pressable>
      </View>
      {renderBody()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  title: { ...typography.title, color: colors.textPrimary },
  list: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  message: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});