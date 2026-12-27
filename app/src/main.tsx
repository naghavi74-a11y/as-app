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
import { startCount } from './lib/count';
import { startSync } from './lib/sync';
import { keepLogos } from './lib/logos';
import { startBack } from './lib/back';
import { db } from './lib/db';
import { playIntro } from './lib/intro';
import { barsAfterIntro } from './lib/phone';

// The screen never zooms (Ali, 22 Dec): the "no zoom" setting in index.html and `touch-action: pan-x pan-y` in styles.css;
// iPhone Safari's own pinch gesture is stopped here. Never listen to `touchmove` / `touchstart` with `passive: false` on the
// page: every scroll then waits until the app is free, and Home's rows stood still under the finger (Shahab, 0.18.5).
const noZoom = (e: Event) => e.preventDefault();
document.addEventListener('gesturestart', noZoom, { passive: false });
document.addEventListener('gesturechange', noZoom, { passive: false });

// Ask the browser to keep our database even when the device is low on space.
navigator.storage?.persist?.().catch(() => {});
// Part 6: note every change from now on and sync with the account when logged in.
startSync();
// How many devices use the app, a number and nothing more (0.24.0).
startCount();
// Back closes the newest open window first, then goes to the screen before (0.14.1).
startBack();
// The logos stay on the device after the first visit (0.24.2, web version).
keepLogos();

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
// The logo's motion starts when the first screen is ready with the user's data (0.25.1).
playIntro(db.open().then(() => db.entries.count()), barsAfterIntro);
