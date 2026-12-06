import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { colors, spacing, typography } from '@/constants/theme';
import { useLibrary } from '@/providers/LibraryProvider';
import type { Playlist } from '@/types/models';

const NAME_MAX = 40;

interface Props {
  onCreated: (playlist: Playlist) => void;
  onClose: () => void;
}

export function NewPlaylistSheet({ onCreated, onClose }: Props) {
  const { createPlaylist } = useLibrary();
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const openRef = useRef(true);

  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  const trimmed = name.trim();

  const submit = async () => {
    if (!trimmed || busyRef.current) return;
    busyRef.current = true;
    setCreating(true);
    setError(null);
    try {
      const playlist = await createPlaylist(trimmed);
      // Not opened when the panel was closed while waiting.
      if (openRef.current) onCreated(playlist);
    } catch {
      setError('Could not create the playlist. Please try again.');
      setCreating(false);
      busyRef.current = false;
    }
  };

  const create = () => {
    void submit();
  };

  // Tall, so the field stays above the keyboard.
  return (
    <BottomSheet title="New playlist" onClose={onClose} tall>
      <View style={styles.body}>
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={NAME_MAX}
          editable={!creating}
          autoFocus
          autoCapitalize="sentences"
          returnKeyType="done"
          onSubmitEditing={create}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button title="Create" disabled={!trimmed} loading={creating} onPress={create} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  error: { ...typography.body, color: colors.danger },
});
