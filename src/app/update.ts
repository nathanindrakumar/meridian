/** Notices when a new version of the app is ready. */
import { create } from 'zustand';
// This module doesn't exist as a file. vite-plugin-pwa makes it up during the build.
import { registerSW } from 'virtual:pwa-register';

interface UpdateStore {
  /** Reloads the app with the new version. Null while there isn't one. */
  apply: (() => void) | null;
}

export const useUpdate = create<UpdateStore>()(() => ({ apply: null }));

/**
 * Starts the service worker: a script that the browser keeps between visits. It stores
 * every file of the app on the phone, so that the app opens without a connection.
 */
export function startServiceWorker(): void {
  const update = registerSW({
    onNeedRefresh: () => useUpdate.setState({ apply: () => void update(true) }),
    onRegisteredSW: (_url, registration) => {
      // A Home Screen app can stay open for weeks, so look again whenever it's reopened.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // Without a connection this fails, and there is nothing to do about it.
        registration?.update().catch(() => {});
      });
    },
  });
}
