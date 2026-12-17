import { File } from 'expo-file-system';

/** A local file as the upload body the global fetch (expo/fetch) accepts. */
export const readFile = (uri: string): Blob => new File(uri);
