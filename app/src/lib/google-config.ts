/**
 * Google Drive backup (Part 5): the OAuth "Web application" client ID from Google Cloud (not a secret; it only
 * names the app to Google). Empty = the browser version offers backup files only, no Google Drive.
 * How to get it: docs/GOOGLE-SETUP.md. The Android app doesn't need it (Google matches the app by package name and
 * signing key instead).
 */
export const GOOGLE_WEB_CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';
