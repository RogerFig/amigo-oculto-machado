import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';
import { readLocalConfig } from '../src/config.js';
import { createDatabase } from '../src/db/sql.js';
import { assertCurrentSchema } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { PublicError } from '../src/identity/security.js';

async function main() {
  if (!stdin.isTTY || !stdout.isTTY) throw new PublicError(400, 'Execute em um terminal interativo local. A senha será ocultada.');
  const config = readLocalConfig(process.env);
  const db = createDatabase(config.database);
  let hidden = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!hidden) stdout.write(chunk); done(); } });
  const terminal = createInterface({ input: stdin, output, terminal: true });
  try {
    await assertCurrentSchema(db.sql);
    const name = await terminal.question('Nome do primeiro administrador: ');
    const email = await terminal.question('E-mail do primeiro administrador: ');
    stdout.write('Senha (15 a 128 caracteres; digitação oculta): '); hidden = true;
    const password = await terminal.question(''); hidden = false; stdout.write('\n');
    stdout.write('Repita a senha: '); hidden = true;
    const confirmation = await terminal.question(''); hidden = false; stdout.write('\n');
    if (password !== confirmation) throw new PublicError(400, 'As senhas não coincidem.');
    await bootstrapAdmin(db, { name, email, password });
    stdout.write('Primeiro administrador local criado. Nenhuma senha ou sessão foi impressa.\n');
  } finally { terminal.close(); await db.close(); }
}

main().catch(error => {
  console.error(error instanceof PublicError ? error.message : 'Não foi possível provisionar o administrador local. Nenhuma promoção automática foi executada.');
  process.exitCode = 1;
});
