// When About me was last read into the profile's fields (src/agent/about-profile.ts): the text's hash, the keys it
// gave, and an error when reading failed. The welcome page watches it to show what was read.
import { createStorage } from './storage';

export interface AboutSync {
  hash: string;
  keys: string[];
  at?: string;
  error?: string;
}

export const ABOUT_SYNC_KEY = 'nb.aboutSync';
export const aboutSyncStorage = createStorage<AboutSync>(ABOUT_SYNC_KEY, { hash: '', keys: [] }, { liveUpdate: true });

/** A short hash of the text, to know whether it changed since it was read. */
export function textHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${(h >>> 0).toString(36)}`;
}
