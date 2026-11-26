import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import * as argon2 from 'argon2';

export class PublicError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const sessionTtlSeconds = 8 * 60 * 60;
export function newToken(): string { return randomBytes(32).toString('hex'); }
export function digest(token: string): string { return createHash('sha256').update(token).digest('hex'); }
export function validToken(token: unknown): token is string { return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token); }
export function csrfToken(session: string): string { return createHmac('sha256', session).update('amigo-v2-csrf').digest('hex'); }
export function newSession() {
  const token = newToken();
  return { token, csrfToken: csrfToken(token), hash: digest(token), expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000) };
}
export function matchesCsrf(session: string, provided: unknown): boolean {
  return validToken(provided) && timingSafeEqual(Buffer.from(csrfToken(session), 'hex'), Buffer.from(provided, 'hex'));
}

export function emailAddress(value: unknown): string {
  if (typeof value !== 'string') throw new PublicError(400, 'Informe um e-mail válido.');
  const email = value.trim().toLowerCase();
  // Deliberately conservative until international email delivery is supported.
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(email)
    || email.includes('..') || email.startsWith('.') || email.includes('.@')) {
    throw new PublicError(400, 'Informe um e-mail válido.');
  }
  return email;
}

export function displayName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 120 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new PublicError(400, 'Informe um nome de até 120 caracteres.');
  }
  return value.trim();
}

export function passwordInput(value: unknown): string {
  if (typeof value !== 'string' || [...value].length < 15 || [...value].length > 128) {
    throw new PublicError(400, 'Use uma senha de 15 a 128 caracteres. Uma frase longa é uma boa opção.');
  }
  return value; // Never trim, truncate or normalize passwords.
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try { return await argon2.verify(hash, password); } catch { return false; }
}
