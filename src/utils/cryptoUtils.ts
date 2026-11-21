/**
 * Web Crypto helpers for PIN hashing (SHA-256 + salt) and optional
 * password-based AES-GCM encrypted backup export/import.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const payload = textEncoder.encode(`${salt}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', payload);
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyPin(
  pin: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  if (!pin || !salt || !expectedHash) return false;
  const computed = await hashPin(pin, salt);
  // Constant-time string comparison
  if (computed.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export interface EncryptedBackupEnvelope {
  luminaEncryptedBackup: true;
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-GCM-256';
  salt: string;
  iv: string;
  ciphertext: string;
}

export function isEncryptedBackup(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedBackupEnvelope>;
    return Boolean(
      parsed &&
        parsed.luminaEncryptedBackup === true &&
        typeof parsed.ciphertext === 'string' &&
        typeof parsed.salt === 'string' &&
        typeof parsed.iv === 'string'
    );
  } catch {
    return false;
  }
}

async function deriveAesKey(
  password: string,
  saltBytes: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptBackupJson(
  plainJson: string,
  password: string
): Promise<string> {
  const iterations = 100000;
  const saltBytes = new Uint8Array(16);
  const ivBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(saltBytes);
  globalThis.crypto.getRandomValues(ivBytes);

  const key = await deriveAesKey(password, saltBytes, iterations, ['encrypt']);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource },
    key,
    textEncoder.encode(plainJson)
  );

  const envelope: EncryptedBackupEnvelope = {
    luminaEncryptedBackup: true,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-GCM-256',
    salt: bytesToBase64(saltBytes),
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupJson(
  encryptedJson: string,
  password: string
): Promise<string> {
  const envelope = JSON.parse(encryptedJson) as EncryptedBackupEnvelope;
  if (!envelope?.luminaEncryptedBackup) {
    throw new Error('Not an encrypted Lumina backup file.');
  }

  const saltBytes = base64ToBytes(envelope.salt);
  const ivBytes = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.ciphertext);
  const iterations = typeof envelope.iterations === 'number' && envelope.iterations >= 10000
    ? envelope.iterations
    : 100000;

  const key = await deriveAesKey(password, saltBytes, iterations, ['decrypt']);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource },
    key,
    cipherBytes as BufferSource
  );

  return textDecoder.decode(decrypted);
}
