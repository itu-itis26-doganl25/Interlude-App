import React, { useEffect, useRef } from 'react';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { colors } from '@/constants/theme';
import { LibraryProvider } from '@/providers/LibraryProvider';
import { PlayerProvider } from '@/providers/PlayerProvider';
import { nativePlayerService } from '@/services/nativePlayer';
import { usePendingInviteRedirect } from '@/hooks/use-pending-invite-redirect';
import { useListeningSync } from '@/hooks/use-listening-sync';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { status, user } = useAuth();
  const router = useRouter();
  const prevStatus = useRef(status);
  usePendingInviteRedirect();
  // Inside PlayerProvider on purpose: on sign-out this runs before the player is cleared.
  useListeningSync();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  // Oturum kapandığında login ekranına git
  useEffect(() => {
    if (prevStatus.current === 'authenticated' && status === 'unauthenticated') {
      router.replace('/login');
    }
    prevStatus.current = status;
  }, [status, router]);

  if (status === 'loading') return null;
  const isAuthed = status === 'authenticated';

  const headerOptions = {
    headerShown: true,
    headerTitle: '',
    headerShadowVisible: false,
    headerStyle: { backgroundColor: colors.background },
    headerTintColor: colors.textPrimary,
    headerBackButtonDisplayMode: 'minimal' as const,
  };

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={isAuthed} redirectTo="/login">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="user/[id]" options={headerOptions} />
          <Stack.Screen name="connections" options={headerOptions} />
          <Stack.Screen name="album/[id]" options={headerOptions} />
          <Stack.Screen name="playlist/[id]" options={headerOptions} />
          <Stack.Screen name="user-search" options={{ ...headerOptions, headerTitle: 'Find people' }} />
          <Stack.Screen name="player" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="room/create" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="room/[id]" />
          <Stack.Screen name="friends" options={{ ...headerOptions, headerTitle: 'Friends' }} />
          <Stack.Screen name="history" options={{ ...headerOptions, headerTitle: 'Listening history' }} />
          <Stack.Screen name="settings" options={{ ...headerOptions, headerTitle: 'Settings' }} />
          <Stack.Screen name="edit-profile" options={{ ...headerOptions, headerTitle: 'Edit profile' }} />
        </Stack.Protected>
        <Stack.Protected guard={isAuthed && user?.role === 'musician'}>
          <Stack.Screen name="studio" options={{ ...headerOptions, headerTitle: 'Studio' }} />
          <Stack.Screen
            name="upload-song"
            options={{ ...headerOptions, headerTitle: 'Upload a song' }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!isAuthed}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <LibraryProvider>
        <PlayerProvider service={nativePlayerService}>
          <RootNavigator />
        </PlayerProvider>
      </LibraryProvider>
    </AuthProvider>
  );
}