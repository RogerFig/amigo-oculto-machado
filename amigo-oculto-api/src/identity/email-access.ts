import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { createDatabase, Sql } from '../db/sql.js';
import { audit } from './repository.js';
import { digest, emailAddress, hashPassword, newSession, newToken, passwordInput, PublicError, validToken } from './security.js';
import { encryptMail } from '../mail/crypto.js';

export type EmailPurpose = 'login' | 'reset_password';
type Database = ReturnType<typeof createDatabase>;
export const emailRequestMessage = 'Se houver uma conta ativa para este e-mail e o serviço estiver disponível, um link será preparado. Aguarde pelo menos um minuto antes de pedir outro. Em desenvolvimento, consulte a caixa local.';

async function lockToken(sql: Sql, hash: string, purpose: EmailPurpose) {
  const [row] = await sql.query<{ id: string; user_id: string }>(`SELECT t.id, t.user_id FROM email_access_tokens t
    JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.purpose = ? AND u.status = 'active'
      AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > UTC_TIMESTAMP(3) FOR UPDATE`, [hash, purpose]);
  if (!row) throw new PublicError(404, 'Link inválido, expirado ou já utilizado. Peça um novo.');
  return row;
}

export function createEmailAccessService(db: Database, settings: { key: string; origin: string }) {
  return {
    async request(emailInput: unknown, purpose: EmailPurpose) {
      const start = performance.now();
      try {
        let email: string;
        try { email = emailAddress(emailInput); } catch { return; }
        await db.transaction(async sql => {
          const [user] = await sql.query<{ id: string; email: string }>("SELECT id, email FROM users WHERE email = ? AND status = 'active' FOR UPDATE", [email]);
          if (!user) return; // No signup or account existence disclosure.
          const [recent] = await sql.query<{ id: string }>(`SELECT id FROM email_access_tokens WHERE user_id = ? AND purpose = ?
            AND created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE) LIMIT 1`, [user.id, purpose]);
          if (recent) return;
          await sql.query(`UPDATE mail_outbox m JOIN email_access_tokens t ON t.id = m.credential_id
            SET m.status = 'cancelled' WHERE t.user_id = ? AND t.purpose = ? AND m.status = 'pending'`, [user.id, purpose]);
          await sql.query('UPDATE email_access_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL AND revoked_at IS NULL', [user.id, purpose]);
          const credentialId = randomUUID(), messageId = randomUUID(), token = newToken();
          const url = new URL('/', settings.origin);
          url.hash = new URLSearchParams({ [purpose === 'login' ? 'acesso' : 'redefinir']: token }).toString();
          const message = { to: user.email, subject: purpose === 'login' ? 'Seu acesso ao Amigo' : 'Recupere sua senha do Amigo',
            text: `${purpose === 'login' ? 'Entre na sua conta' : 'Escolha uma nova senha'} pelo link abaixo. Ele vale por 15 minutos a partir do pedido e só pode ser usado uma vez.\n\n${url}\n\nSe você não pediu, ignore esta mensagem. Não compartilhe este link.` };
          await sql.query('INSERT INTO email_access_tokens (id, token_hash, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 15 MINUTE), UTC_TIMESTAMP(3))', [credentialId, digest(token), user.id, purpose]);
          await sql.query('INSERT INTO mail_outbox (id, credential_id, encrypted_payload, available_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))', [messageId, credentialId, encryptMail(settings.key, messageId, JSON.stringify(message))]);
          await audit(sql, null, 'email_access.requested', credentialId);
        });
      } finally { await delay(Math.max(0, 150 - (performance.now() - start))); }
    },
    async login(token: unknown, previousHash: string | null) {
      if (!validToken(token)) throw new PublicError(404, 'Link inválido, expirado ou já utilizado. Peça um novo.');
      const session = newSession();
      await db.transaction(async sql => {
        const credential = await lockToken(sql, digest(token), 'login');
        await sql.query('UPDATE email_access_tokens SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ?', [credential.id]);
        if (previousHash) await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [previousHash]);
        await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [session.hash, credential.user_id, session.expiresAt]);
        await sql.query("UPDATE mail_outbox SET status = 'cancelled' WHERE credential_id = ? AND status = 'pending'", [credential.id]);
        await audit(sql, credential.user_id, 'email_access.used', credential.id);
        await audit(sql, credential.user_id, 'session.started', credential.user_id);
      });
      return session;
    },
    async reset(token: unknown, newPassword: unknown) {
      if (!validToken(token)) throw new PublicError(404, 'Link inválido, expirado ou já utilizado. Peça um novo.');
      const passwordHash = await hashPassword(passwordInput(newPassword));
      await db.transaction(async sql => {
        const credential = await lockToken(sql, digest(token), 'reset_password');
        await sql.query('INSERT INTO password_credentials (user_id, password_hash, created_at) VALUES (?, ?, UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)', [credential.user_id, passwordHash]);
        await sql.query('UPDATE email_access_tokens SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ?', [credential.id]);
        await sql.query('UPDATE email_access_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND consumed_at IS NULL AND revoked_at IS NULL', [credential.user_id]);
        await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL', [credential.user_id]);
        await sql.query("UPDATE mail_outbox m JOIN email_access_tokens t ON t.id = m.credential_id SET m.status = 'cancelled' WHERE t.user_id = ? AND m.status = 'pending'", [credential.user_id]);
        await audit(sql, credential.user_id, 'password.reset', credential.user_id);
      });
    },
  };
}
export type EmailAccessService = ReturnType<typeof createEmailAccessService>;
