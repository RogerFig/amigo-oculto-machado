import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdtemp, readFile, readdir, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { decryptMail, encryptMail } from '../src/mail/crypto.js';
import { createLocalMailbox } from '../src/mail/local-mailbox.js';

let directory: string;
const ownFiles = new Set<string>();
beforeEach(async () => { directory = await mkdtemp(join(fileURLToPath(new URL('../', import.meta.url)), '.email-test-mail-')); });
afterEach(async () => {
  await chmod(directory, 0o700);
  for (const file of ownFiles) { try { await unlink(join(directory, file)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; } }
  ownFiles.clear(); await rmdir(directory);
});
it('envelope criptografado não revela credencial e autentica ID, chave e conteúdo', () => {
  const key = randomBytes(32).toString('hex'), id = randomUUID();
  const message = 'https://local.invalid/#acesso=segredo-ficticio';
  const payload = encryptMail(key, id, message);
  expect(payload).not.toContain(message);
  expect(decryptMail(key, id, payload)).toBe(message);
  expect(encryptMail(key, id, message)).not.toBe(payload);
  expect(() => decryptMail(key, randomUUID(), payload)).toThrow();
  expect(() => decryptMail(randomBytes(32).toString('hex'), id, payload)).toThrow();
  expect(() => decryptMail(key, id, payload.replace('v1:', 'v2:'))).toThrow();
});
it('rejeita chave curta em vez de usar segredo padrão', () => {
  expect(() => encryptMail('short', randomUUID(), 'message')).toThrow();
});
it('caixa local é privada, idempotente e não sobrescreve mensagem diferente', async () => {
  const mailbox = await createLocalMailbox(directory), id = randomUUID(); ownFiles.add(`${id}.json`);
  const message = { to: 'fixture@example.invalid', subject: 'Teste', text: 'Link fictício' };
  await mailbox.write(id, message); await mailbox.write(id, message);
  expect(await readdir(directory)).toHaveLength(1);
  expect((await lstat(directory)).mode & 0o077).toBe(0);
  expect((await lstat(join(directory, `${id}.json`))).mode & 0o077).toBe(0);
  await expect(mailbox.write(id, { ...message, text: 'outro conteúdo' })).rejects.toThrow();
  expect(JSON.parse(await readFile(join(directory, `${id}.json`), 'utf8')).text).toBe(message.text);
});
it('não escreve em diretório compartilhado nem segue link simbólico', async () => {
  await chmod(directory, 0o755);
  await expect(createLocalMailbox(directory)).rejects.toThrow();
  await chmod(directory, 0o700);
  const mailbox = await createLocalMailbox(directory), id = randomUUID();
  ownFiles.add('target.json'); ownFiles.add(`${id}.json`);
  await writeFile(join(directory, 'target.json'), 'preservar', { mode: 0o600 });
  await symlink(join(directory, 'target.json'), join(directory, `${id}.json`));
  await expect(mailbox.write(id, { to: 'fixture@example.invalid', subject: 'Teste', text: 'x' })).rejects.toThrow();
  expect(await readFile(join(directory, 'target.json'), 'utf8')).toBe('preservar');
});
