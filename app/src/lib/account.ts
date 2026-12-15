/**
 * Which Google account this phone's data belongs to (0.8.1). Set the first time the user signs in with Google; backups
 * go to that account's Drive and carry its email (inside the encryption), so a backup of another account is noticed
 * before it replaces the data. Signing in with a different account asks first (Security screen / first launch).
 * Real cross-device accounts (sync, phone-number login) need a server: Part 6.
 */
const OWNER = 'as.account.v1';

export function dataOwner(): string | undefined {
  try {
    return JSON.parse(localStorage.getItem(OWNER) || '{}').owner || undefined;
  } catch {
    return undefined;
  }
}

export function setDataOwner(email: string | null) {
  if (email) localStorage.setItem(OWNER, JSON.stringify({ owner: email, since: Date.now() }));
  else localStorage.removeItem(OWNER);
  window.dispatchEvent(new Event('as-backup-changed'));
}

/** Same Google account? (Gmail ignores case and dots.) */
export function sameAccount(a?: string, b?: string) {
  const n = (x: string) => {
    const [u, d = ''] = x.trim().toLowerCase().split('@');
    return (d === 'gmail.com' || d === 'googlemail.com' ? u.split('+')[0].replace(/\./g, '') + '@gmail.com' : `${u}@${d}`);
  };
  return !!a && !!b && n(a) === n(b);
}
