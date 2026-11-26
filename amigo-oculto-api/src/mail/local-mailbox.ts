import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export type MailMessage = { to: string; subject: string; text: string };
export interface LocalMailbox { write(id: string, message: MailMessage): Promise<void> }

export async function createLocalMailbox(directory: string): Promise<LocalMailbox> {
  if (!isAbsolute(directory)) throw new Error('A caixa local exige caminho absoluto privado.');
  try { await mkdir(directory, { mode: 0o700 }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const folder = await lstat(directory);
  if (!folder.isDirectory() || folder.isSymbolicLink() || (folder.mode & 0o077) !== 0) throw new Error('A caixa local deve ser um diretório privado (0700), não um link.');
  return {
    async write(id, message) {
      if (!/^[a-f0-9-]{36}$/.test(id) || typeof message.to !== 'string' || typeof message.subject !== 'string' || typeof message.text !== 'string') throw new Error('Mensagem local inválida.');
      const file = join(directory, `${id}.json`);
      const contents = JSON.stringify({ id, to: message.to, subject: message.subject, text: message.text }, null, 2) + '\n';
      try { await writeFile(file, contents, { mode: 0o600, flag: 'wx' }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const stat = await lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || await readFile(file, 'utf8') !== contents) throw new Error('Conflito na caixa local; arquivo anterior preservado.');
        // Retrying after a write/commit failure must not create another message.
      }
    },
  };
}
