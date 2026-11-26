import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function keyBytes(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Configure uma chave de 32 bytes aleatórios em hexadecimal.');
  return Buffer.from(key, 'hex');
}
export function sealEnvelope(key: string, id: string, text: string): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keyBytes(key), iv);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('base64')].join(':');
}
export function openEnvelope(key: string, id: string, payload: string): string {
  const [version, iv, tag, encrypted, extra] = payload.split(':');
  if (version !== 'v1' || !/^[a-f0-9]{24}$/.test(iv || '') || !/^[a-f0-9]{32}$/.test(tag || '') || !encrypted || extra !== undefined) throw new Error('Envelope inválido.');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(key), Buffer.from(iv, 'hex'));
  decipher.setAAD(Buffer.from(id)); decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]).toString('utf8');
}
