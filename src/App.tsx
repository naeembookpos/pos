import React, { useEffect } from 'react';
import { PosProvider, usePos } from './context/PosContext';
import { ClosedScreen } from './components/auth/ClosedScreen';
import { LoginScreen } from './components/auth/LoginScreen';
import { Dashboard } from './components/dashboard/Dashboard';
import { MenuBar } from './components/layout/MenuBar';
import { ModalDialog } from './components/layout/ModalDialog';
import { QuickBar } from './components/layout/QuickBar';
import { Toast } from './components/layout/Toast';
import { WindowManager } from './components/layout/WindowManager';
import { SystemActionDialogs } from './components/system/SystemActionDialogs';

const PosShell: React.FC = () => {
  const { deskRef, loginVisible, closedScreen, windows, activeWinId, dialogConfig, toast } = usePos();

  useEffect(() => {
    const onOffline = () => toast('Offline mode active — data saves locally in IndexedDB.');
    const onOnline = () => toast('Internet connection restored (Online).');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [toast]);

  // Global window-level hotkey router (for registered window shortcuts like F5, Alt+S, Alt+C, etc.)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (loginVisible || closedScreen || dialogConfig || !activeWinId) return;
      const w = windows.find((x) => x.id === activeWinId);
      if (!w || !w.keys) return;
      const parts: string[] = [];
      if (e.ctrlKey) parts.push('ctrl');
      if (e.altKey) parts.push('alt');
      if (e.shiftKey) parts.push('shift');
      const k = e.key.toLowerCase();
      if (!['control', 'alt', 'shift', 'meta'].includes(k)) {
        parts.push(k);
      }
      const combo = parts.join('+');
      const handler = w.keys[combo];
      if (handler) {
        e.preventDefault();
        handler();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loginVisible, closedScreen, dialogConfig, windows, activeWinId]);

  return (
    <div id="app">
      <MenuBar />
      <QuickBar />
      <main id="desk" className="desktop" ref={deskRef}>
        <Dashboard />
        <WindowManager />
      </main>
      <ModalDialog />
      <SystemActionDialogs />
      <LoginScreen />
      <ClosedScreen />
      <Toast />
    </div>
  );
};

export const App: React.FC = () => (
  <PosProvider>
    <PosShell />
  </PosProvider>
);

export default App;
