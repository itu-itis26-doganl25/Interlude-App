// Owner: A (Şevval). A temporary URL to preview a chosen file (cover images).
import { useEffect, useState } from 'react';

/** URL for `file` while it is chosen; released when the file changes or the page closes. */
export function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setUrl(null);
      return undefined;
    }
    const created = URL.createObjectURL(file);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  return url;
}
