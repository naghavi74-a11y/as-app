/**
 * The logos stay on the device after the first visit (0.24.2, Shahab), in the web version only: the Android app has them inside.
 * The work is done by sw.js (logo-worker.js), which touches nothing but logo files.
 */
import { Capacitor } from '@capacitor/core';

export function keepLogos() {
  if (!import.meta.env.PROD || Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const saver = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  // With the phone's data saver on, only the logos that were seen are kept.
  const fill = () => void sw.ready.then((r) => !saver() && r.active?.postMessage('fill'));
  const start = () => {
    sw.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' }).then(fill, () => undefined); // not allowed here: logos load as before
    sw.addEventListener('controllerchange', fill); // a new version may bring new logos
  };
  // After the app is on the screen, so it never waits for this.
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
