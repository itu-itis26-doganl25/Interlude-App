import { useEffect, useRef, useState } from 'react';
import {
  ApiError,
  audioPickerService,
  imagePickerService,
  studioService,
  type UploadFile,
  type UploadOptions,
} from '@/services';
import {
  checkAudio,
  checkCover,
  checkUpload,
  MAX_GENRES,
  titleFromFileName,
  type UploadErrors,
} from '@/utils/song-upload';

export function useSongUpload() {
  const [options, setOptions] = useState<UploadOptions | null>(null);
  const [audio, setAudio] = useState<UploadFile | null>(null);
  const [cover, setCover] = useState<UploadFile | null>(null);
  const [title, setTitle] = useState('');
  const [albumId, setAlbumId] = useState<string | null>(null);
  const [trackNumber, setTrackNumber] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [errors, setErrors] = useState<UploadErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'draft' | 'publish' | null>(null);
  /** A ref, so two taps in the same frame cannot upload twice. */
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Without them the song goes up as a single with no genre.
    studioService.getUploadOptions().then(
      (found) => !cancelled && setOptions(found),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const pickAudio = async () => {
    const file = await audioPickerService.pickAudio().catch(() => null);
    if (!file) return;
    const problem = checkAudio(file.name, file.size);
    setErrors((e) => ({ ...e, audio_file: problem || undefined }));
    if (problem) return;
    setAudio(file);
    setTitle((current) => (current.trim() ? current : titleFromFileName(file.name)));
  };

  const pickCover = async () => {
    const image = await imagePickerService.pickAvatar().catch(() => null);
    if (!image) return;
    const problem = checkCover(image.fileSize);
    setErrors((e) => ({ ...e, cover: problem || undefined }));
    if (!problem) setCover({ uri: image.uri, name: 'cover', size: image.fileSize });
  };

  const toggleGenre = (name: string) =>
    setGenres((chosen) => {
      if (chosen.includes(name)) return chosen.filter((g) => g !== name);
      return chosen.length < MAX_GENRES ? [...chosen, name] : chosen;
    });

  /** Whether the song was uploaded. */
  const submit = async (publish: boolean): Promise<boolean> => {
    if (busyRef.current) return false;
    const found = checkUpload({
      hasAudio: !!audio,
      title,
      albumId,
      trackNumber,
      rightsConfirmed,
      publish,
    });
    setErrors(found);
    setFormError(null);
    if (!audio || Object.keys(found).length > 0) return false;

    busyRef.current = true;
    setBusy(publish ? 'publish' : 'draft');
    try {
      await studioService.uploadSong({
        title,
        albumId,
        trackNumber: trackNumber ? Number(trackNumber) : null,
        genres,
        rightsConfirmed,
        publish,
        audio,
        cover,
      });
      return true;
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : undefined;
      if (fields) {
        setErrors(
          Object.fromEntries(
            Object.entries(fields).map(([name, messages]) => [name, [messages].flat().join(' ')]),
          ),
        );
        setFormError('Please check the highlighted fields.');
      } else {
        setFormError(
          error instanceof ApiError ? error.message : 'Could not upload the song. Please try again.',
        );
      }
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return {
    options,
    audio,
    cover,
    title,
    setTitle,
    albumId,
    setAlbumId,
    trackNumber,
    setTrackNumber,
    genres,
    toggleGenre,
    rightsConfirmed,
    setRightsConfirmed,
    errors,
    formError,
    busy,
    pickAudio,
    pickCover,
    submit,
  };
}
