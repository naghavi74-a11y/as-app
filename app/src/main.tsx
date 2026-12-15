import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'vazirmatn/Vazirmatn-Variable-font-face.css';
import './styles.css';
import { App } from './App';
import { LockGate } from './components/Lock';
import { Onboarding } from './components/Onboarding';
import { ToastProvider } from './components/ui';
import { SettingsProvider } from './lib/settings';

// Ask the browser to keep our database even when the device is low on space.
navigator.storage?.persist?.().catch(() => {});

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
