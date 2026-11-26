import { randomUUID } from 'node:crypto';
import type { createDatabase } from '../db/sql.js';
import { audit } from './repository.js';
import { displayName, emailAddress, hashPassword, passwordInput, PublicError } from './security.js';

export async function bootstrapAdmin(db: ReturnType<typeof createDatabase>, input: { name: unknown; email: unknown; password: unknown }) {
  const name = displayName(input.name), email = emailAddress(input.email);
  const passwordHash = await hashPassword(passwordInput(input.password));
  const connection = await db.acquire();
  let locked = false, transaction = false;
  try {
    const [database] = await connection.sql.query<{ name: string }>('SELECT DATABASE() AS name');
    if (!database || !/^amigo_oculto_v2_(dev|test_[a-z0-9_]+)$/.test(database.name)) throw new PublicError(403, 'Base local V2 obrigatória.');
    const [lock] = await connection.sql.query<{ acquired: number }>("SELECT GET_LOCK(CONCAT(DATABASE(), ':bootstrap'), 0) AS acquired");
    if (lock?.acquired !== 1) throw new PublicError(409, 'Outro provisionamento está em andamento.');
    locked = true;
    await connection.beginTransaction(); transaction = true;
    const admins = await connection.sql.query<{ user_id: string }>("SELECT user_id FROM global_roles WHERE role = 'platform_admin' FOR UPDATE");
    if (admins.length) throw new PublicError(409, 'Já existe administrador geral. Nenhuma conta foi criada ou alterada.');
    const [existing] = await connection.sql.query<{ id: string }>('SELECT id FROM users WHERE email = ? FOR UPDATE', [email]);
    if (existing) throw new PublicError(409, 'Este e-mail já tem conta. O provisionamento não promove contas existentes.');
    const id = randomUUID();
    await connection.sql.query('INSERT INTO users (id, display_name, email, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [id, name, email]);
    await connection.sql.query('INSERT INTO password_credentials (user_id, password_hash, created_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [id, passwordHash]);
    await connection.sql.query("INSERT INTO global_roles (user_id, role) VALUES (?, 'platform_admin')", [id]);
    await audit(connection.sql, id, 'platform_admin.bootstrapped', id);
    await connection.commit(); transaction = false;
    return id;
  } catch (error) {
    if (transaction) await connection.rollback();
    throw error;
  } finally {
    try { if (locked) await connection.sql.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':bootstrap'))"); }
    finally { connection.release(); }
  }
}
