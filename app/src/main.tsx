import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'vazirmatn/Vazirmatn-Variable-font-face.css';
// Part 7: Lalezar, the Tehran cinema-poster face, for titles and the big amounts only.
import '@fontsource/lalezar/arabic-400.css';
import '@fontsource/lalezar/latin-400.css';
import './styles/tokens.css';
import './styles.css';
import { App } from './App';
import { LockGate } from './components/Lock';
import { CrashGuard } from './components/Form';
import { Onboarding } from './components/Onboarding';
import { ToastProvider } from './components/ui';
import { SettingsProvider } from './lib/settings';
import { startSync } from './lib/sync';
import { startBack } from './lib/back';
import { endIntro } from './lib/intro';

// The screen never zooms (Ali, 22 Dec). Android follows the page's "no zoom" setting (index.html) and the CSS stops
// double-tap zoom; iPhone Safari ignores "no zoom" for pinching, so a two-finger pinch is stopped here.
const noZoom = (e: Event) => e.preventDefault();
document.addEventListener('gesturestart', noZoom, { passive: false });
document.addEventListener('gesturechange', noZoom, { passive: false });
document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });

// Ask the browser to keep our database even when the device is low on space.
navigator.storage?.persist?.().catch(() => {});
// Part 6: note every change from now on and sync with the account when logged in.
startSync();
// Back closes the newest open window first, then goes to the screen before (0.14.1).
startBack();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SettingsProvider>
      <ToastProvider>
        <CrashGuard>
          <LockGate>
            <Onboarding>
              <App />
            </Onboarding>
          </LockGate>
        </CrashGuard>
      </ToastProvider>
    </SettingsProvider>
  </StrictMode>,
);
endIntro();
