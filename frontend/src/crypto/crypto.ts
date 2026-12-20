// Encryption module (CLAUDE.md "Encryption", spec.md "In-browser encryption").
// Web Crypto only; no UI here.
//
//   DEK  random AES-GCM-256 key that encrypts every payload. Kept in memory only,
//        as a NON-extractable CryptoKey; never stored in plain form.
//   KEK  PBKDF2-SHA256(passphrase, kdf_salt, kdf_iterations = 600,000) → AES-GCM-256.
//        Wraps the DEK → user_keys.wrapped_dek.
//   RK   key from the recovery code (128-bit random, shown once):
//        HKDF-SHA256(code, recovery_salt) → AES-GCM-256. Wraps a second copy of the
//        DEK → user_keys.wrapped_dek_recovery.
//
// Ciphertext format, for payloads and wrapped keys alike:  v1:<iv base64>:<ciphertext base64>
// (AES-GCM, 96-bit random IV, 128-bit tag appended to the ciphertext by Web Crypto).
// The "v1" prefix allows changing the format later; existing ciphertext must stay readable.

export const FORMAT_VERSION = 'v1';
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const RECOVERY_BYTES = 16; // 128 bits
const RECOVERY_INFO = new TextEncoder().encode('wealth-management/recovery/v1');

const subtle = (): SubtleCrypto => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Web Crypto is not available (a secure context is required)');
  return s;
};

// ----- Errors -----

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase');
    this.name = 'WrongPassphraseError';
  }
}
export class WrongRecoveryCodeError extends Error {
  constructor() {
    super('Wrong recovery code');
    this.name = 'WrongRecoveryCodeError';
  }
}
/** Ciphertext that is not in the v1:<iv>:<ciphertext> format, or a version this code cannot read. */
export class CiphertextFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CiphertextFormatError';
  }
}
/** Well-formed ciphertext that does not decrypt with this key (tampered, or another key). */
export class DecryptionError extends Error {
  constructor() {
    super('The data could not be decrypted');
    this.name = 'DecryptionError';
  }
}
export class WeakPassphraseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WeakPassphraseError';
  }
}

// ----- Encoding -----

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) throw new CiphertextFormatError('Invalid base64');
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  data: Uint8Array<ArrayBuffer>;
}

function formatSealed(s: Sealed): string {
  return `${FORMAT_VERSION}:${toBase64(s.iv)}:${toBase64(s.data)}`;
}

export function parseSealed(text: string): Sealed {
  const parts = text.split(':');
  if (parts.length !== 3) throw new CiphertextFormatError('Expected v1:<iv>:<ciphertext>');
  const [version, iv, data] = parts as [string, string, string];
  if (version !== FORMAT_VERSION) throw new CiphertextFormatError(`Unsupported ciphertext version "${version}"`);
  const ivBytes = fromBase64(iv);
  if (ivBytes.length !== IV_BYTES) throw new CiphertextFormatError('Invalid IV length');
  const dataBytes = fromBase64(data);
  if (dataBytes.length < 16) throw new CiphertextFormatError('Ciphertext is too short');
  return { iv: ivBytes, data: dataBytes };
}

// ----- Key derivation -----

const AES_GCM_256 = { name: 'AES-GCM', length: 256 } as const;

/** KEK from the passphrase: PBKDF2-SHA256 → AES-GCM-256, non-extractable, for wrapping only. */
export async function deriveKek(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  if (!Number.isInteger(iterations) || iterations < 1) throw new Error('Invalid iteration count');
  const material = await subtle().importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, AES_GCM_256, false, ['wrapKey', 'unwrapKey']);
}

/** Recovery key from the 128-bit recovery code: HKDF-SHA256 → AES-GCM-256, non-extractable. */
async function deriveRecoveryKey(code: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await subtle().importKey('raw', code, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: RECOVERY_INFO }, material, AES_GCM_256, false, ['wrapKey', 'unwrapKey']);
}

// ----- DEK wrapping -----

async function wrapDek(dek: CryptoKey, wrappingKey: CryptoKey): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const data = new Uint8Array(await subtle().wrapKey('raw', dek, wrappingKey, { name: 'AES-GCM', iv }));
  return formatSealed({ iv, data });
}

/**
 * Unwraps the DEK. `extractable` is true only for the short moment a re-wrap
 * needs it (change passphrase, new recovery code, recovery); the unlocked DEK
 * the app keeps is always non-extractable.
 */
async function unwrapDek(wrapped: string, wrappingKey: CryptoKey, extractable: boolean): Promise<CryptoKey> {
  const { iv, data } = parseSealed(wrapped);
  return subtle().unwrapKey('raw', data, wrappingKey, { name: 'AES-GCM', iv }, AES_GCM_256, extractable, ['encrypt', 'decrypt']);
}

// ----- Recovery code -----

/** Crockford base32: no I, L, O, U, so the code is easy to read and type. */
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function toBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(text: string, byteLength: number): Uint8Array<ArrayBuffer> | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of text) {
    const v = B32.indexOf(c);
    if (v < 0) return null;
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return out.length === byteLength ? new Uint8Array(out) : null;
}

/** `ABCD-EFGH-…` in blocks of 4 (26 characters for 128 bits). */
export function formatRecoveryCode(bytes: Uint8Array): string {
  return toBase32(bytes).match(/.{1,4}/g)!.join('-');
}

/** Accepts the code with or without dashes and spaces, any case; O→0, I/L→1. Null if invalid. */
export function parseRecoveryCode(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (clean.length !== Math.ceil((RECOVERY_BYTES * 8) / 5)) return null;
  return fromBase32(clean, RECOVERY_BYTES);
}

// ----- Passphrase rules -----

export interface PassphraseCheck {
  ok: boolean;
  /** 0–4, for the 4-segment strength meter. */
  score: 0 | 1 | 2 | 3 | 4;
  message: string | null;
}

/**
 * Minimum 12 characters (enforced) plus a rough strength score for the meter.
 * The score estimates entropy from length and character variety and penalises
 * repetition; a 4–5 random-word phrase scores 4.
 */
export function checkPassphrase(passphrase: string): PassphraseCheck {
  const p = passphrase.normalize('NFC');
  const length = [...p].length;
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/\d/.test(p)) pool += 10;
  if (/[^A-Za-z0-9]/.test(p)) pool += 33;
  const unique = new Set(p).size;
  const variety = Math.min(1, unique / Math.max(1, Math.min(length, 16)));
  const bits = length * Math.log2(Math.max(pool, 2)) * variety;
  const score = (bits >= 90 ? 4 : bits >= 70 ? 3 : bits >= 50 ? 2 : bits >= 30 ? 1 : 0) as PassphraseCheck['score'];
  if (length < MIN_PASSPHRASE_LENGTH) {
    return { ok: false, score: Math.min(score, 1) as PassphraseCheck['score'], message: `Use at least ${MIN_PASSPHRASE_LENGTH} characters` };
  }
  return { ok: true, score, message: score < 2 ? 'Weak: add more words or characters' : null };
}

function assertPassphrase(p: string): void {
  const c = checkPassphrase(p);
  if (!c.ok) throw new WeakPassphraseError(c.message ?? 'Passphrase is too weak');
}

// ----- Key material (the user_keys row) -----

/** The user_keys row (without user_id and timestamps). Everything here is safe to store. */
export interface UserKeyMaterial {
  kdfSalt: string;
  kdfIterations: number;
  wrappedDek: string;
  recoverySalt: string;
  wrappedDekRecovery: string;
}

export interface SetupResult {
  keys: UserKeyMaterial;
  /** Non-extractable; keep it in memory only. */
  dek: CryptoKey;
  /** Show once (grouped), then forget. */
  recoveryCode: string;
}

/**
 * First run: generates the DEK, wraps it with the passphrase KEK and with a new
 * recovery code, and returns the key material to store plus a non-extractable DEK.
 */
export async function setupKeys(passphrase: string, options: { iterations?: number } = {}): Promise<SetupResult> {
  assertPassphrase(passphrase);
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const extractable = await subtle().generateKey(AES_GCM_256, true, ['encrypt', 'decrypt']);

  const kdfSalt = randomBytes(SALT_BYTES);
  const kek = await deriveKek(passphrase, kdfSalt, iterations);
  const code = randomBytes(RECOVERY_BYTES);
  const recoverySalt = randomBytes(SALT_BYTES);
  const rk = await deriveRecoveryKey(code, recoverySalt);

  const keys: UserKeyMaterial = {
    kdfSalt: toBase64(kdfSalt),
    kdfIterations: iterations,
    wrappedDek: await wrapDek(extractable, kek),
    recoverySalt: toBase64(recoverySalt),
    wrappedDekRecovery: await wrapDek(extractable, rk),
  };
  // The extractable copy goes out of scope here; the app only ever holds this one.
  const dek = await unwrapDek(keys.wrappedDek, kek, false);
  return { keys, dek, recoveryCode: formatRecoveryCode(code) };
}

/** Unlock: derive the KEK and unwrap the DEK (non-extractable). Wrong passphrase → WrongPassphraseError. */
export async function unlockWithPassphrase(keys: UserKeyMaterial, passphrase: string): Promise<CryptoKey> {
  const kek = await deriveKek(passphrase, fromBase64(keys.kdfSalt), keys.kdfIterations);
  try {
    return await unwrapDek(keys.wrappedDek, kek, false);
  } catch (e) {
    if (e instanceof CiphertextFormatError) throw e;
    throw new WrongPassphraseError();
  }
}

async function unwrapWithRecovery(keys: UserKeyMaterial, recoveryCode: string, extractable: boolean): Promise<CryptoKey> {
  const code = parseRecoveryCode(recoveryCode);
  if (!code) throw new WrongRecoveryCodeError();
  const rk = await deriveRecoveryKey(code, fromBase64(keys.recoverySalt));
  try {
    return await unwrapDek(keys.wrappedDekRecovery, rk, extractable);
  } catch (e) {
    if (e instanceof CiphertextFormatError) throw e;
    throw new WrongRecoveryCodeError();
  }
}

/** Unlock with the recovery code instead of the passphrase. */
export function unlockWithRecoveryCode(keys: UserKeyMaterial, recoveryCode: string): Promise<CryptoKey> {
  return unwrapWithRecovery(keys, recoveryCode, false);
}

/**
 * Forgotten passphrase: the recovery code unlocks the DEK, which is re-wrapped
 * with a new passphrase (new salt). The recovery copy is unchanged; the data is untouched.
 */
export async function recoverWithCode(
  keys: UserKeyMaterial,
  recoveryCode: string,
  newPassphrase: string,
  options: { iterations?: number } = {},
): Promise<{ keys: UserKeyMaterial; dek: CryptoKey }> {
  assertPassphrase(newPassphrase);
  const extractable = await unwrapWithRecovery(keys, recoveryCode, true);
  const next = await rewrapWithPassphrase(keys, extractable, newPassphrase, options.iterations ?? keys.kdfIterations);
  return { keys: next, dek: await unlockWithPassphrase(next, newPassphrase) };
}

/** Change passphrase: needs the current one; only wrapped_dek and kdf_salt change. */
export async function changePassphrase(
  keys: UserKeyMaterial,
  currentPassphrase: string,
  newPassphrase: string,
  options: { iterations?: number } = {},
): Promise<UserKeyMaterial> {
  assertPassphrase(newPassphrase);
  const kek = await deriveKek(currentPassphrase, fromBase64(keys.kdfSalt), keys.kdfIterations);
  let extractable: CryptoKey;
  try {
    extractable = await unwrapDek(keys.wrappedDek, kek, true);
  } catch {
    throw new WrongPassphraseError();
  }
  return rewrapWithPassphrase(keys, extractable, newPassphrase, options.iterations ?? keys.kdfIterations);
}

async function rewrapWithPassphrase(keys: UserKeyMaterial, extractableDek: CryptoKey, passphrase: string, iterations: number): Promise<UserKeyMaterial> {
  const salt = randomBytes(SALT_BYTES);
  const kek = await deriveKek(passphrase, salt, iterations);
  return { ...keys, kdfSalt: toBase64(salt), kdfIterations: iterations, wrappedDek: await wrapDek(extractableDek, kek) };
}

/** New recovery code (the old one stops working). Needs the passphrase to re-wrap the DEK. */
export async function newRecoveryCode(keys: UserKeyMaterial, passphrase: string): Promise<{ keys: UserKeyMaterial; recoveryCode: string }> {
  const kek = await deriveKek(passphrase, fromBase64(keys.kdfSalt), keys.kdfIterations);
  let extractable: CryptoKey;
  try {
    extractable = await unwrapDek(keys.wrappedDek, kek, true);
  } catch {
    throw new WrongPassphraseError();
  }
  const code = randomBytes(RECOVERY_BYTES);
  const salt = randomBytes(SALT_BYTES);
  const rk = await deriveRecoveryKey(code, salt);
  return {
    keys: { ...keys, recoverySalt: toBase64(salt), wrappedDekRecovery: await wrapDek(extractable, rk) },
    recoveryCode: formatRecoveryCode(code),
  };
}

// ----- Payloads -----

/** Encrypts a JSON-serialisable value with the DEK → `v1:<iv>:<ciphertext>`. A fresh IV every time. */
export async function encryptPayload(dek: CryptoKey, value: unknown): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, dek, plain));
  return formatSealed({ iv, data });
}

/** Decrypts a `v1:<iv>:<ciphertext>` payload. Tampered or foreign ciphertext → DecryptionError. */
export async function decryptPayload<T = unknown>(dek: CryptoKey, text: string): Promise<T> {
  const { iv, data } = parseSealed(text);
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv }, dek, data);
  } catch {
    throw new DecryptionError();
  }
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
