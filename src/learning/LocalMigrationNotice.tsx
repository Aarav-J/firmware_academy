import { useEffect, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { PROGRESS_STORAGE_KEY } from './progress';

export const MIGRATION_NOTICE_KEY = 'firmware-academy:local-migration-notice:v1';
const ACCOUNT_SEEN_KEY = 'firmware-academy:account-seen:v1';

/** Capture legacy storage before any account progress persistence runs. */
export function useLocalMigrationNotice(signedIn: boolean) {
  const [pending, setPending] = useState(() => {
    try {
      const notice = localStorage.getItem(MIGRATION_NOTICE_KEY);
      return notice === 'pending' || (notice !== 'dismissed' && !localStorage.getItem(ACCOUNT_SEEN_KEY) && localStorage.getItem(PROGRESS_STORAGE_KEY) !== null);
    } catch { return false; }
  });
  useEffect(() => {
    if (!signedIn) return;
    try {
      localStorage.setItem(ACCOUNT_SEEN_KEY, 'true');
      if (pending) localStorage.setItem(MIGRATION_NOTICE_KEY, 'pending');
    } catch { /* The notice can still be dismissed for this visit. */ }
  }, [signedIn, pending]);
  function dismiss() {
    setPending(false);
    try { localStorage.setItem(MIGRATION_NOTICE_KEY, 'dismissed'); } catch { /* Best effort without storage. */ }
  }
  return { pending: signedIn && pending, dismiss };
}

export function LocalMigrationNotice({ onDismiss }: { onDismiss: () => void }) {
  return <div className="academy-migration-notice" role="status"><span>Your local progress is being saved to your account.</span><button className="icon-button" aria-label="Dismiss local progress notice" onClick={onDismiss}><X size={18} /></button></div>;
}
