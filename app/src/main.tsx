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
import { Onboarding } from './components/Onboarding';
import { ToastProvider } from './components/ui';
import { SettingsProvider } from './lib/settings';
import { startSync } from './lib/sync';

// Ask the browser to keep our database even when the device is low on space.
navigator.storage?.persist?.().catch(() => {});
// Part 6: note every change from now on and sync with the account when logged in.
startSync();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SettingsProvider>
      <ToastProvider>
        <LockGate>
          <Onboarding>
            <App />
          </Onboarding>
        </LockGate>
      </ToastProvider>
    </SettingsProvider>
  </StrictMode>,
);
