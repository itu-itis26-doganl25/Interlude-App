import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { ProfileView } from '@/components/profile/ProfileView';

export default function ProfileScreen() {
  const { user } = useAuth();
  if (!user) return null;
  return <ProfileView userId={user.id} withTopInset />;
}
