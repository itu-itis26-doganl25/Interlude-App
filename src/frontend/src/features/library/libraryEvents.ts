// Tells the sidebar's library list to reload after the library changed in this tab
// (a playlist made, renamed or deleted; an album or playlist saved or removed).

const EVENT = 'interlude:library-changed';

/** Passes `value` through and announces the change, so it fits at the end of an API promise. */
export function notifyLibraryChanged<T>(value: T): T {
  window.dispatchEvent(new Event(EVENT));
  return value;
}

export function onLibraryChanged(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
