import { useRouter } from 'expo-router';
import React from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { TextField } from '@/components/ui/TextField';
import { colors, radius, spacing, typography } from '@/constants/theme';
import { useSongUpload } from '@/hooks/use-song-upload';
import { MAX_AUDIO_MB, MAX_GENRES, MAX_IMAGE_MB, TITLE_MAX } from '@/utils/song-upload';

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
    >
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}

export default function UploadSongScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const form = useSongUpload();
  const { errors, busy, options } = form;

  const submit = async (publish: boolean) => {
    if (!(await form.submit(publish))) return;
    Alert.alert(
      'Upload song',
      publish
        ? 'Your song is published.'
        : 'Saved as a draft. You can publish it from the web Studio.',
    );
    router.back();
  };

  const problem = (text?: string) => (text ? <Text style={styles.error}>{text}</Text> : null);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.block}>
          <Button
            title={form.audio ? 'Change audio file' : 'Choose audio file'}
            variant="secondary"
            disabled={busy !== null}
            onPress={form.pickAudio}
          />
          <Text style={styles.hint}>
            {form.audio?.name ?? `MP3, WAV, OGG, FLAC or M4A, up to ${MAX_AUDIO_MB} MB.`}
          </Text>
          {problem(errors.audio_file)}
        </View>

        <View style={styles.block}>
          <Button
            title={form.cover ? 'Change cover' : 'Choose cover'}
            variant="secondary"
            disabled={busy !== null}
            onPress={form.pickCover}
          />
          <Text style={styles.hint}>
            {form.cover ? 'Cover chosen.' : `Optional, up to ${MAX_IMAGE_MB} MB.`}
          </Text>
          {problem(errors.cover)}
        </View>

        <TextField
          label="Title"
          value={form.title}
          onChangeText={form.setTitle}
          maxLength={TITLE_MAX}
          autoCapitalize="sentences"
          error={errors.title}
        />

        {options && options.albums.length > 0 ? (
          <View style={styles.block}>
            <Text style={styles.label}>Album</Text>
            <View style={styles.chips}>
              <Chip label="Single" selected={!form.albumId} onPress={() => form.setAlbumId(null)} />
              {options.albums.map((album) => (
                <Chip
                  key={album.id}
                  label={album.title}
                  selected={form.albumId === album.id}
                  onPress={() => form.setAlbumId(album.id)}
                />
              ))}
            </View>
            {problem(errors.album)}
          </View>
        ) : null}

        {form.albumId ? (
          <TextField
            label="Track number (optional)"
            value={form.trackNumber}
            onChangeText={form.setTrackNumber}
            keyboardType="number-pad"
            maxLength={3}
            error={errors.track_number}
          />
        ) : null}

        {options && options.genres.length > 0 ? (
          <View style={styles.block}>
            <Text style={styles.label}>{`Genres (up to ${MAX_GENRES})`}</Text>
            <View style={styles.chips}>
              {options.genres.map((genre) => (
                <Chip
                  key={genre}
                  label={genre}
                  selected={form.genres.includes(genre)}
                  onPress={() => form.toggleGenre(genre)}
                />
              ))}
            </View>
            {problem(errors.genres)}
          </View>
        ) : null}

        <View>
          <SwitchRow
            title="I have the rights"
            hint="I own this song or have permission to share it. Needed to publish."
            value={form.rightsConfirmed}
            onChange={form.setRightsConfirmed}
          />
          {problem(errors.rights_confirmed)}
        </View>

        {problem(form.formError ?? undefined)}
        {busy !== null ? (
          <Text style={styles.hint}>Uploading… large files can take a minute.</Text>
        ) : null}

        <Button title="Publish" disabled={busy !== null} onPress={() => submit(true)} />
        <Button
          title="Save as draft"
          variant="secondary"
          disabled={busy !== null}
          onPress={() => submit(false)}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  block: { gap: spacing.sm },
  label: { ...typography.label, color: colors.textSecondary },
  hint: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  error: { ...typography.caption, color: colors.danger },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...typography.label, color: colors.textPrimary },
});
