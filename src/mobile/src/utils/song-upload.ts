/** The web upload form's rules (frontend features/studio), shared so they stay the same. */
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'm4a'];
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
export const MAX_AUDIO_MB = 50;
export const MAX_IMAGE_MB = 5;
export const TITLE_MAX = 200;
export const MAX_GENRES = 6;

const extension = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
};

const tooLarge = (size: number | null, maxMb: number) =>
  size !== null && size > maxMb * 1024 * 1024 ? `The file is too large (max ${maxMb} MB).` : '';

/** The problem with a chosen audio file, or ''. */
export function checkAudio(name: string, size: number | null): string {
  if (!AUDIO_EXTENSIONS.includes(extension(name))) {
    return `Choose a ${AUDIO_EXTENSIONS.map((ext) => ext.toUpperCase()).join(', ')} file.`;
  }
  return tooLarge(size, MAX_AUDIO_MB);
}

export const checkCover = (size: number | null) => tooLarge(size, MAX_IMAGE_MB);

/** "night_drive-final.mp3" → "night drive final". */
export function titleFromFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
}

export type UploadErrors = Partial<
  Record<
    'audio_file' | 'title' | 'album' | 'track_number' | 'genres' | 'cover' | 'rights_confirmed',
    string
  >
>;

export function checkUpload(form: {
  hasAudio: boolean;
  title: string;
  albumId: string | null;
  trackNumber: string;
  rightsConfirmed: boolean;
  publish: boolean;
}): UploadErrors {
  const errors: UploadErrors = {};
  if (!form.hasAudio) errors.audio_file = 'Choose an audio file.';
  if (!form.title.trim()) errors.title = 'Give the song a title.';
  const track = Number(form.trackNumber);
  if (form.albumId && form.trackNumber && !(Number.isInteger(track) && track >= 1 && track <= 999)) {
    errors.track_number = 'Use a whole number from 1 to 999.';
  }
  if (form.publish && !form.rightsConfirmed) {
    errors.rights_confirmed = 'Confirm you hold the rights before publishing.';
  }
  return errors;
}
