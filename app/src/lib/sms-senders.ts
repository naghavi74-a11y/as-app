/**
 * Whose SMS the app reads (0.16.0, Ali; replaces the bank keywords of 0.9.7 and the AI check of 0.9.6):
 * - An SMS is recorded ONLY from a number the user linked to one of their accounts, chosen from the phone's own SMS chats
 *   (screens/SmsChats.tsx). The numbers live on the account itself (`Wallet.smsFrom`), so they are in backups and sync.
 *   One number can serve several accounts of a bank, and an account can have several numbers.
 * - SMS of every other number are judged on the phone (sms-judge.ts) and never saved. When a chat looks like a bank, its
 *   number is only SUGGESTED (`smsSenders`, status 'suggest'); nothing of it is recorded.
 * - A number the user said is not theirs (status 'other') is never suggested again.
 */
import { db, type SmsSender, type Wallet } from './db';
import { senderKey } from './sms';

export { senderKey };

/** An Iranian personal mobile number (09xx xxx xxxx): a person, never a bank. 099999… are also used by services (Iran Zamin). */
export const personalNumber = (key: string) => /^09\d{9}$/.test(key) && !key.startsWith('099999');

/** The user's accounts a number is linked to. */
export const linkedWallets = (key: string, wallets: Wallet[]) => (key ? wallets.filter((w) => w.type === 'bank' && !w.archived && w.smsFrom?.includes(key)) : []);
/** Every linked number. */
export const linkedKeys = (wallets: Wallet[]) => [...new Set(wallets.filter((w) => w.type === 'bank' && !w.archived).flatMap((w) => w.smsFrom ?? []))];

export const getSender = (key: string) => db.smsSenders.get(key);

/** Links a number to exactly these accounts (none = unlinked). */
export async function linkSender(key: string, walletIds: string[]) {
  await db.transaction('rw', db.wallets, db.smsSenders, async () => {
    for (const w of await db.wallets.toArray()) {
      const has = !!w.smsFrom?.includes(key);
      const want = walletIds.includes(w.id);
      if (has !== want) await db.wallets.update(w.id, { smsFrom: want ? [...(w.smsFrom ?? []), key] : w.smsFrom!.filter((k) => k !== key) });
    }
    if (walletIds.length) await db.smsSenders.delete(key);
  });
}

/** Not a bank of mine: unlinked and never suggested again. */
export async function dismissSender(key: string) {
  await linkSender(key, []);
  await db.smsSenders.put({ id: key, status: 'other', by: 'user', firstAt: Date.now(), updatedAt: Date.now() });
}

/** A number whose SMS look like a bank's: shown to the user, nothing more. Linked numbers and the user's own answer stay. */
export async function suggestSender(key: string, s: Pick<SmsSender, 'bank' | 'sample'>) {
  const old = await db.smsSenders.get(key);
  if (old?.by === 'user' || personalNumber(key) || linkedWallets(key, await db.wallets.toArray()).length) return;
  await db.smsSenders.put({ id: key, status: 'suggest', by: 'engine', bank: s.bank ?? old?.bank, sample: s.sample?.slice(0, 200) ?? old?.sample, firstAt: old?.firstAt ?? Date.now(), updatedAt: Date.now() });
}
