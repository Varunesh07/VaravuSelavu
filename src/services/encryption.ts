import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { getRandomBytes } from 'expo-crypto';
import { z } from 'zod';

const envelope = z.strictObject({
  encryption: z.literal('VS1'),
  salt: z.string().length(32),
  nonce: z.string().length(24),
  data: z.string().min(32),
});
async function derive(password: string, salt: Uint8Array) {
  if (password.length < 12) throw Error('Use at least 12 characters for the backup passphrase.');
  return pbkdf2Async(sha256, utf8ToBytes(password), salt, { c: 600000, dkLen: 32, asyncTick: 8 });
}
export async function seal(text: string, password: string) {
  const salt = getRandomBytes(16),
    nonce = getRandomBytes(12);
  const key = await derive(password, salt);
  try {
    const data = gcm(key, nonce).encrypt(utf8ToBytes(text));
    return JSON.stringify({
      encryption: 'VS1',
      salt: bytesToHex(salt),
      nonce: bytesToHex(nonce),
      data: bytesToHex(data),
    });
  } finally {
    key.fill(0);
  }
}
export async function unseal(input: unknown, password: string) {
  const box = envelope.parse(input);
  const key = await derive(password, hexToBytes(box.salt));
  try {
    return new TextDecoder().decode(gcm(key, hexToBytes(box.nonce)).decrypt(hexToBytes(box.data)));
  } catch {
    throw Error('Wrong passphrase or damaged encrypted backup.');
  } finally {
    key.fill(0);
  }
}
