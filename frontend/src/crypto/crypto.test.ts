import { describe, expect, it } from 'vitest';
import {
  changePassphrase,
  checkPassphrase,
  CiphertextFormatError,
  decryptPayload,
  DecryptionError,
  encryptPayload,
  formatRecoveryCode,
  fromBase64,
  newRecoveryCode,
  parseRecoveryCode,
  parseSealed,
  PBKDF2_ITERATIONS,
  recoverWithCode,
  setupKeys,
  toBase64,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
  WeakPassphraseError,
  WrongPassphraseError,
  WrongRecoveryCodeError,
} from './crypto';

// Tests use a low iteration count for speed; one test checks the real default.
const FAST = { iterations: 1000 };
const PASS = 'correct horse battery staple';
const PASS2 = 'another long test passphrase';
const payload = { name: 'Test asset', quantity: 10.75, note: 'Кирилица ok' };

describe('setup and unlock', () => {
  it('stores 600,000 PBKDF2 iterations by default', async () => {
    const { keys } = await setupKeys(PASS);
    expect(keys.kdfIterations).toBe(PBKDF2_ITERATIONS);
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('round-trips a payload in the v1:<iv>:<ciphertext> format', async () => {
    const { dek } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    expect(text).toMatch(/^v1:[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}$/);
    expect(fromBase64(text.split(':')[1]!).length).toBe(12);
    expect(text).not.toContain('Test asset');
    expect(await decryptPayload(dek, text)).toEqual(payload);
  });

  it('uses a fresh IV every time', async () => {
    const { dek } = await setupKeys(PASS, FAST);
    const a = await encryptPayload(dek, payload);
    const b = await encryptPayload(dek, payload);
    expect(a).not.toBe(b);
    expect(a.split(':')[1]).not.toBe(b.split(':')[1]);
  });

  it('the DEK is non-extractable', async () => {
    const { keys, dek } = await setupKeys(PASS, FAST);
    expect(dek.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', dek)).rejects.toThrow();
    const unlocked = await unlockWithPassphrase(keys, PASS);
    expect(unlocked.extractable).toBe(false);
  });

  it('unlocking with the passphrase gives the same DEK', async () => {
    const { keys, dek } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    const again = await unlockWithPassphrase(keys, PASS);
    expect(await decryptPayload(again, text)).toEqual(payload);
  });

  it('a wrong passphrase is a typed error', async () => {
    const { keys } = await setupKeys(PASS, FAST);
    await expect(unlockWithPassphrase(keys, 'wrong passphrase!!')).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(unlockWithPassphrase(keys, 'wrong passphrase!!')).rejects.toThrow('Wrong passphrase');
  });

  it('refuses a passphrase shorter than 12 characters', async () => {
    await expect(setupKeys('short', FAST)).rejects.toBeInstanceOf(WeakPassphraseError);
  });

  it('stores only wrapped keys and salts', async () => {
    const { keys } = await setupKeys(PASS, FAST);
    expect(Object.keys(keys).sort()).toEqual(['kdfIterations', 'kdfSalt', 'recoverySalt', 'wrappedDek', 'wrappedDekRecovery']);
    expect(fromBase64(keys.kdfSalt).length).toBe(16);
    expect(keys.wrappedDek).toMatch(/^v1:/);
    expect(keys.wrappedDekRecovery).toMatch(/^v1:/);
    expect(JSON.stringify(keys)).not.toContain(PASS);
  });
});

describe('recovery code', () => {
  it('is 128 bits shown as 26 Crockford base32 characters in blocks of 4', async () => {
    const { recoveryCode } = await setupKeys(PASS, FAST);
    expect(recoveryCode).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/);
    expect(parseRecoveryCode(recoveryCode)!.length).toBe(16);
  });

  it('parses leniently (case, spaces, dashes, O/I/L)', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 255]);
    const code = formatRecoveryCode(bytes);
    expect(parseRecoveryCode(code)).toEqual(bytes);
    expect(parseRecoveryCode(code.toLowerCase().replace(/-/g, ' '))).toEqual(bytes);
    expect(parseRecoveryCode(code.replace(/0/g, 'O').replace(/1/g, 'I'))).toEqual(bytes);
    expect(parseRecoveryCode('ABC')).toBeNull();
    expect(parseRecoveryCode('U'.repeat(26))).toBeNull();
  });

  it('unlocks the same DEK', async () => {
    const { keys, dek, recoveryCode } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    const viaCode = await unlockWithRecoveryCode(keys, recoveryCode);
    expect(viaCode.extractable).toBe(false);
    expect(await decryptPayload(viaCode, text)).toEqual(payload);
  });

  it('a wrong or malformed code is a typed error', async () => {
    const { keys } = await setupKeys(PASS, FAST);
    const other = formatRecoveryCode(new Uint8Array(16));
    await expect(unlockWithRecoveryCode(keys, other)).rejects.toBeInstanceOf(WrongRecoveryCodeError);
    await expect(unlockWithRecoveryCode(keys, 'nonsense')).rejects.toBeInstanceOf(WrongRecoveryCodeError);
  });

  it('recovery sets a new passphrase; data and the recovery copy are untouched', async () => {
    const { keys, dek, recoveryCode } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    const { keys: next, dek: recovered } = await recoverWithCode(keys, recoveryCode, PASS2);
    expect(next.wrappedDekRecovery).toBe(keys.wrappedDekRecovery);
    expect(next.recoverySalt).toBe(keys.recoverySalt);
    expect(next.kdfSalt).not.toBe(keys.kdfSalt);
    expect(await decryptPayload(recovered, text)).toEqual(payload);
    await expect(unlockWithPassphrase(next, PASS)).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(await decryptPayload(await unlockWithPassphrase(next, PASS2), text)).toEqual(payload);
  });

  it('a new recovery code replaces the old one and needs the passphrase', async () => {
    const { keys, dek, recoveryCode } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    await expect(newRecoveryCode(keys, 'wrong passphrase!!')).rejects.toBeInstanceOf(WrongPassphraseError);
    const { keys: next, recoveryCode: code2 } = await newRecoveryCode(keys, PASS);
    expect(code2).not.toBe(recoveryCode);
    expect(next.wrappedDek).toBe(keys.wrappedDek);
    await expect(unlockWithRecoveryCode(next, recoveryCode)).rejects.toBeInstanceOf(WrongRecoveryCodeError);
    expect(await decryptPayload(await unlockWithRecoveryCode(next, code2), text)).toEqual(payload);
  });
});

describe('change passphrase', () => {
  it('re-wraps only the DEK; old ciphertext stays readable', async () => {
    const { keys, dek, recoveryCode } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    const next = await changePassphrase(keys, PASS, PASS2);
    expect(next.wrappedDek).not.toBe(keys.wrappedDek);
    expect(next.kdfSalt).not.toBe(keys.kdfSalt);
    expect(next.wrappedDekRecovery).toBe(keys.wrappedDekRecovery);
    expect(await decryptPayload(await unlockWithPassphrase(next, PASS2), text)).toEqual(payload);
    await expect(unlockWithPassphrase(next, PASS)).rejects.toBeInstanceOf(WrongPassphraseError);
    // the recovery code still works
    expect(await decryptPayload(await unlockWithRecoveryCode(next, recoveryCode), text)).toEqual(payload);
  });

  it('needs the current passphrase and a valid new one', async () => {
    const { keys } = await setupKeys(PASS, FAST);
    await expect(changePassphrase(keys, 'wrong passphrase!!', PASS2)).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(changePassphrase(keys, PASS, 'short')).rejects.toBeInstanceOf(WeakPassphraseError);
  });
});

describe('ciphertext errors', () => {
  it('tampered ciphertext fails to decrypt', async () => {
    const { dek } = await setupKeys(PASS, FAST);
    const text = await encryptPayload(dek, payload);
    const [v, iv, data] = text.split(':') as [string, string, string];
    const bytes = fromBase64(data);
    bytes[0]! ^= 1;
    await expect(decryptPayload(dek, `${v}:${iv}:${toBase64(bytes)}`)).rejects.toBeInstanceOf(DecryptionError);
  });

  it('another key cannot decrypt', async () => {
    const a = await setupKeys(PASS, FAST);
    const b = await setupKeys(PASS, FAST);
    await expect(decryptPayload(b.dek, await encryptPayload(a.dek, payload))).rejects.toBeInstanceOf(DecryptionError);
  });

  it('rejects a bad format or an unknown version', () => {
    expect(() => parseSealed('plain text')).toThrow(CiphertextFormatError);
    expect(() => parseSealed('v2:AAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAA==')).toThrow('Unsupported ciphertext version "v2"');
    expect(() => parseSealed('v1:AAAA:AAAAAAAAAAAAAAAAAAAAAA==')).toThrow('Invalid IV length');
    expect(() => parseSealed('v1:!!!!:xx')).toThrow('Invalid base64');
  });
});

describe('checkPassphrase', () => {
  it('enforces 12 characters and scores strength 0–4', () => {
    expect(checkPassphrase('short1!')).toMatchObject({ ok: false, message: 'Use at least 12 characters' });
    expect(checkPassphrase('aaaaaaaaaaaa').score).toBeLessThanOrEqual(1);
    expect(checkPassphrase('aaaaaaaaaaaa').ok).toBe(true);
    expect(checkPassphrase('quiet lantern orbit maple violet').score).toBe(4);
    expect(checkPassphrase('Tr0ub4dor&3xyz').score).toBeGreaterThanOrEqual(2);
  });
});
