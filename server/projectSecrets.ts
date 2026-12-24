import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
import { userDataDir } from './projects';
import { ProjectBackendError } from './projectBackend';
import { validateUrlForSsrf } from './ssrf';

const NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_SECRETS = 40;
const MAX_SECRET_BYTES = 8 * 1024;

export interface SecretMeta {
  name: string;
  updatedAt: number;
}

interface StoredSecret {
  name: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: number;
}

function safeProjectId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'project';
}

function secretsPath(uid: string, projectId: string): string {
  const dir = path.join(userDataDir(uid), 'secrets');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${safeProjectId(projectId)}.json`);
}

function keyBytes(): Buffer {
  return crypto.createHash('sha256').update(config.cookieSecret).digest();
}

function encrypt(value: string): { iv: string; tag: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: ciphertext.toString('hex') };
}

function decrypt(entry: StoredSecret): string {
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes(), Buffer.from(entry.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(entry.tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(entry.ciphertext, 'hex')), decipher.final()]).toString('utf8');
}

function loadSecrets(uid: string, projectId: string): StoredSecret[] {
  const file = secretsPath(uid, projectId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSecrets(uid: string, projectId: string, secrets: StoredSecret[]): void {
  const file = secretsPath(uid, projectId);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(secrets), 'utf8');
  fs.renameSync(tmp, file);
}

export function sanitizeSecretName(name: unknown): string {
  const value = String(name || '').trim().toUpperCase();
  if (!NAME_RE.test(value)) throw new ProjectBackendError(400, 'Secret name must be uppercase letters, numbers, or underscores.');
  return value;
}

export function listProjectSecrets(uid: string, projectId: string): SecretMeta[] {
  return loadSecrets(uid, projectId)
    .map((entry) => ({ name: entry.name, updatedAt: entry.updatedAt }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function setProjectSecret(uid: string, projectId: string, name: unknown, value: unknown): SecretMeta {
  const clean = sanitizeSecretName(name);
  const text = typeof value === 'string' ? value : '';
  if (!text) throw new ProjectBackendError(400, 'Secret value is required.');
  if (Buffer.byteLength(text, 'utf8') > MAX_SECRET_BYTES) throw new ProjectBackendError(413, 'Secret is too large.');
  const secrets = loadSecrets(uid, projectId);
  const encrypted = encrypt(text);
  const next: StoredSecret = { name: clean, ...encrypted, updatedAt: Date.now() };
  const index = secrets.findIndex((entry) => entry.name === clean);
  if (index >= 0) secrets[index] = next;
  else {
    if (secrets.length >= MAX_SECRETS) throw new ProjectBackendError(400, 'This project has too many secrets.');
    secrets.push(next);
  }
  saveSecrets(uid, projectId, secrets);
  return { name: clean, updatedAt: next.updatedAt };
}

export function deleteProjectSecret(uid: string, projectId: string, name: unknown): boolean {
  const clean = sanitizeSecretName(name);
  const secrets = loadSecrets(uid, projectId);
  const next = secrets.filter((entry) => entry.name !== clean);
  if (next.length === secrets.length) return false;
  saveSecrets(uid, projectId, next);
  return true;
}

export function readProjectSecret(uid: string, projectId: string, name: unknown): string | null {
  const clean = sanitizeSecretName(name);
  const found = loadSecrets(uid, projectId).find((entry) => entry.name === clean);
  if (!found) return null;
  try {
    return decrypt(found);
  } catch {
    return null;
  }
}

export async function fetchWithProjectSecret(
  uid: string,
  projectId: string,
  body: unknown
): Promise<{ status: number; body: string }> {
  if (!body || typeof body !== 'object') throw new ProjectBackendError(400, 'A fetch request is required.');
  const input = body as { url?: unknown; secretName?: unknown; header?: unknown };
  const url = String(input.url || '');
  const secretName = sanitizeSecretName(input.secretName);
  const header = String(input.header || 'Authorization').slice(0, 80);
  const secret = readProjectSecret(uid, projectId, secretName);
  if (!secret) throw new ProjectBackendError(404, 'That secret is not set.');
  const safe = await validateUrlForSsrf(url);
  if (!safe.allowed || !safe.normalizedUrl) throw new ProjectBackendError(400, safe.reason || 'That URL is not allowed.');
  const value = header.toLowerCase() === 'authorization' && !/^bearer\s+/i.test(secret) ? `Bearer ${secret}` : secret;
  const response = await fetch(safe.normalizedUrl, {
    method: 'GET',
    headers: { [header]: value, Accept: 'application/json, text/plain, */*' },
  });
  const text = await response.text();
  return { status: response.status, body: text.slice(0, 20_000) };
}
