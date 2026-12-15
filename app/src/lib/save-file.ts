/**
 * Hands a text file to the user (Part 5 backups): the phone's share sheet (Google Drive, Telegram, e-mail, Files…).
 * In the Android app through Capacitor (the app's web view can't share files itself); in a browser through
 * export/share.ts (share sheet, or a download on computers).
 */
import { Capacitor } from '@capacitor/core';
import { share } from './export/share';

export async function shareText(text: string, name: string, title: string): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (Capacitor.getPlatform() === 'android') {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title, files: [uri], dialogTitle: title });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  return share(new Blob([text], { type: 'application/octet-stream' }), name, title);
}
