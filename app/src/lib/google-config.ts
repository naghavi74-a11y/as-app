/**
 * Google login and Google Drive backup in the browser: the OAuth "Web application" client ID from Google Cloud
 * (registered by Shahab, 24 Dec 2026). It is not a secret; it only names the app to Google.
 * Google accepts it only from the addresses registered with it, so on any other address (a test on localhost, a preview)
 * it stays empty and Google login is not offered there. A new address = register it (docs/GOOGLE-SETUP.md) and add it here.
 * The Android app doesn't need it: Google matches the app by package name and signing key.
 */
const WEB_CLIENT_ID = '745932995522-8f55c6qhnk36u2d5st62j6pbr487qlfu.apps.googleusercontent.com';
const REGISTERED = ['https://naghavi74-a11y.github.io', 'https://as-app-server.liara.run'];

export const GOOGLE_WEB_CLIENT_ID: string =
  (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  (typeof location !== 'undefined' && REGISTERED.includes(location.origin) ? WEB_CLIENT_ID : '');
