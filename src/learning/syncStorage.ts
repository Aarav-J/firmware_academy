/** Same-tab storage notifications (the browser's storage event only reaches other tabs). */
export const LEARNING_STORAGE_EVENT = 'firmware-academy:storage-change';
export type LearningStorageChange = { key: string; remote: boolean };

export function notifyLearningStorage(key: string, remote = false) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<LearningStorageChange>(LEARNING_STORAGE_EVENT, { detail: { key, remote } }));
  }
}

export function subscribeLearningStorage(callback: (key: string, remote: boolean, otherTab: boolean) => void) {
  const local = (event: Event) => {
    const { key, remote } = (event as CustomEvent<LearningStorageChange>).detail;
    callback(key, remote, false);
  };
  const otherTab = (event: StorageEvent) => { if (event.key) callback(event.key, false, true); };
  window.addEventListener(LEARNING_STORAGE_EVENT, local);
  window.addEventListener('storage', otherTab);
  return () => {
    window.removeEventListener(LEARNING_STORAGE_EVENT, local);
    window.removeEventListener('storage', otherTab);
  };
}
