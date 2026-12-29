/**
 * Locks the text of a notification for ONE device (RFC 8291, "Message Encryption for Web Push"; the record format is RFC 8188). The
 * app does it, not our server: the server only gets bytes that nobody but that device can open. Test: tests/push.test.mts, with the
 * example of the RFC.
 */
const utf8 = new TextEncoder();
const join = (...list: Uint8Array[]) => {
  const out = new Uint8Array(list.reduce((s, x) => s + x.length, 0));
  let at = 0;
  for (const x of list) {
    out.set(x, at);
    at += x.length;
  }
  return out;
};
export const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

type Bytes = Uint8Array<ArrayBuffer>;
const raw = (u: Uint8Array) => new Uint8Array(u) as Bytes;
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', raw(ikm), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: raw(salt), info: raw(info) }, key, bytes * 8));
}

/** Shorter texts are filled up to a step of this many bytes, so the length says little. */
const STEP = 256;
const RECORD = 4096;
const HEAD = 86;

/** `to`: the device's two public values. `fixed` only for the test. */
export async function lockNote(text: string, to: { p256dh: string; auth: string }, fixed?: { salt: Uint8Array; pair: CryptoKeyPair; exact: boolean }): Promise<Uint8Array> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = unb64url(to.p256dh);
  const pair = fixed?.pair ?? (await crypto.subtle.generateKey(curve, false, ['deriveBits']));
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', raw(theirs), curve, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(unb64url(to.auth), shared, join(utf8.encode('WebPush: info\0'), theirs, ours), 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(salt, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8.encode('Content-Encoding: nonce\0'), 12);
  const plain = utf8.encode(text);
  if (plain.length + 1 + 16 + HEAD > RECORD) throw new Error('too long');
  // The text, a 2 = "the last record", and zeros.
  const size = fixed?.exact ? plain.length + 1 : Math.min(RECORD - HEAD - 16, Math.ceil((plain.length + 1) / STEP) * STEP);
  const box = new Uint8Array(size);
  box.set(plain);
  box[plain.length] = 2;
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']), box));
  const head = new Uint8Array(21);
  head.set(salt);
  new DataView(head.buffer).setUint32(16, RECORD);
  head[20] = ours.length;
  return join(head, ours, locked);
}
