import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface OfflinePwaState {
  online: boolean;
  swSupported: boolean;
  swRegistered: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  canInstall: boolean;
  installed: boolean;
}

const listeners = new Set<() => void>();
let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let updateServiceWorker: ((reloadPage?: boolean) => Promise<void>) | null = null;

let state: OfflinePwaState = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  swSupported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  swRegistered: false,
  offlineReady:
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    !!navigator.serviceWorker.controller,
  needRefresh: false,
  canInstall: false,
  installed:
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true),
};

function emit(patch: Partial<OfflinePwaState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): OfflinePwaState {
  return state;
}

/** Initialize online/offline listeners, PWA install capture, and Service Worker registration. */
export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const syncOnline = () => emit({ online: navigator.onLine });
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit({ canInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit({ canInstall: false, installed: true });
  });

  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.ready
    .then((reg) => {
      if (reg?.active) {
        emit({ swRegistered: true, offlineReady: true });
      }
    })
    .catch(() => {
      // Service worker inactive (e.g. Vite dev mode)
    });

  try {
    updateServiceWorker = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          emit({
            swRegistered: true,
            offlineReady: !!registration.active || !!navigator.serviceWorker.controller,
          });
        }
      },
      onOfflineReady() {
        emit({ swRegistered: true, offlineReady: true });
      },
      onNeedRefresh() {
        emit({ needRefresh: true });
      },
      onRegisterError() {
        // Ignore in dev server or restricted contexts
      },
    });
  } catch {
    // Ignore when SW registration is unsupported
  }
}

/** Trigger the browser's PWA install prompt if available. */
export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const evt = deferredPrompt;
  deferredPrompt = null;
  emit({ canInstall: false });
  await evt.prompt();
  const choice = await evt.userChoice;
  if (choice.outcome === 'accepted') {
    emit({ installed: true });
  }
  return choice.outcome;
}

/** Apply a waiting Service Worker update and reload. */
export async function applyPwaUpdate(): Promise<void> {
  if (updateServiceWorker) {
    await updateServiceWorker(true);
  } else {
    window.location.reload();
  }
}

/** Subscribe to live online/offline and PWA cache state. */
export function useOfflinePwa(): OfflinePwaState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
