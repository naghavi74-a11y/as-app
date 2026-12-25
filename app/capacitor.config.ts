import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The Android app (Part 4, 0.7.0): the same web app inside a native shell, plus a small native part that catches
 * bank SMS (android/app/src/main/java/ir/asapp/money/SmsReaderPlugin.java). Build: see .github/workflows/android.yml.
 */
const config: CapacitorConfig = {
  appId: 'ir.asapp.money',
  appName: 'TraWealth',
  webDir: 'dist',
  plugins: {
    // Outside services (prices, blockchains) are called through Android, so browsers' CORS limits don't apply.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
