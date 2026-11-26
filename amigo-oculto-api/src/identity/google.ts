import { randomUUID } from 'node:crypto';
import type { createDatabase, Sql } from '../db/sql.js';
import { openEnvelope, sealEnvelope } from '../security/envelope.js';
import { audit, grantInvitation, invitation } from './repository.js';
import { digest, newSession, newToken, PublicError, validToken } from './security.js';
import type { GoogleIdentity, GoogleProvider } from './google-provider.js';

export type GoogleIntent = 'login' | 'link' | 'invitation';
type Attempt = { id: string; intent: GoogleIntent; user_id: string | null; session_hash: string | null; invitation_hash: string | null; encrypted_context: string };
type Database = ReturnType<typeof createDatabase>;
export class GoogleLinkRequired extends Error {}
const invalid = () => new PublicError(400, 'Não foi possível confirmar o acesso Google. Inicie novamente.');

async function activeSession(sql: Sql, userId: string, hash: string) {
  const [row] = await sql.query<{ id: string }>(`SELECT u.id FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE u.id = ? AND u.status = 'active' AND s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)
      AND s.created_at BETWEEN DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 5 MINUTE) AND UTC_TIMESTAMP(3) FOR UPDATE`, [userId, hash]);
  if (!row) throw new PublicError(403, 'Para conectar o Google, saia e entre novamente na sua conta. É necessário um acesso confirmado nos últimos cinco minutos.');
}

export function createGoogleService(db: Database, provider: GoogleProvider, key: string) {
  return {
    async status(userId: string) {
      const [row] = await db.sql.query<{ user_id: string }>("SELECT user_id FROM external_identities WHERE user_id = ? AND provider = 'google'", [userId]);
      return { linked: Boolean(row) };
    },
    async start(body: Record<string, unknown>, actor: { id: string; sessionHash: string } | null) {
      const intent = body.intent;
      if (intent !== 'login' && intent !== 'link' && intent !== 'invitation') throw invalid();
      if (intent === 'link' && !actor) throw new PublicError(401, 'Entre na sua conta antes de vincular o Google.');
      if (intent === 'invitation' && !validToken(body.invitationToken)) throw invalid();
      const id = randomUUID(), state = newToken(), browser = newToken(), nonce = newToken(), verifier = newToken();
      const inviteHash = intent === 'invitation' ? digest(body.invitationToken as string) : null;
      await db.transaction(async sql => {
        if (intent === 'link') await activeSession(sql, actor!.id, actor!.sessionHash);
        if (inviteHash) await invitation(sql, inviteHash);
        await sql.query(`INSERT INTO google_oauth_attempts
          (id, state_hash, browser_hash, intent, user_id, session_hash, invitation_hash, encrypted_context, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE))`,
        [id, digest(state), digest(browser), intent, intent === 'link' ? actor!.id : null, intent === 'link' ? actor!.sessionHash : null,
          inviteHash, sealEnvelope(key, `google:${id}`, JSON.stringify({ nonce, verifier }))]);
      });
      return { browser, url: provider.authorizationUrl({ state, nonce, verifier }) };
    },
    async complete(state: unknown, browser: unknown, code: unknown, currentSessionHash: string | null) {
      if (!validToken(state) || !validToken(browser)) throw invalid();
      const attempt = await db.transaction(async sql => {
        const [row] = await sql.query<Attempt>(`SELECT id, intent, user_id, session_hash, invitation_hash, encrypted_context FROM google_oauth_attempts
          WHERE state_hash = ? AND browser_hash = ? AND consumed_at IS NULL AND expires_at > UTC_TIMESTAMP(3) FOR UPDATE`, [digest(state), digest(browser)]);
        if (!row) throw invalid();
        await sql.query('UPDATE google_oauth_attempts SET consumed_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.id]);
        return row;
      });
      if (typeof code !== 'string' || !code || code.length > 4096 || /[\u0000-\u001f\u007f]/.test(code)) throw invalid();
      if (attempt.intent === 'link' && (!currentSessionHash || currentSessionHash !== attempt.session_hash)) throw invalid();
      const context = JSON.parse(openEnvelope(key, `google:${attempt.id}`, attempt.encrypted_context));
      if (!validToken(context.nonce) || !validToken(context.verifier)) throw invalid();
      const identity = await provider.verify(code, context);
      const session = newSession();
      return db.transaction(async sql => {
        const [mapped] = await sql.query<{ user_id: string }>("SELECT user_id FROM external_identities WHERE provider = 'google' AND subject = ? FOR UPDATE", [identity.subject]);
        let userId: string;
        if (attempt.intent === 'link') {
          if (!attempt.user_id || !attempt.session_hash) throw invalid();
          await activeSession(sql, attempt.user_id, attempt.session_hash);
          userId = attempt.user_id;
          const [own] = await sql.query<{ subject: string }>("SELECT subject FROM external_identities WHERE user_id = ? AND provider = 'google' FOR UPDATE", [userId]);
          if ((mapped && mapped.user_id !== userId) || (own && own.subject !== identity.subject)) throw invalid();
          if (!own) await link(sql, userId, identity);
          return { status: 'linked' as const, session: null };
        }
        if (attempt.intent === 'invitation') {
          if (!attempt.invitation_hash) throw invalid();
          const invite = await invitation(sql, attempt.invitation_hash);
          if (invite.email !== identity.email) throw invalid();
          if (mapped) {
            const [user] = await sql.query<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = ? AND status = 'active' FOR UPDATE", [mapped.user_id]);
            if (!user || user.email !== invite.email) throw invalid();
            userId = user.id;
          } else {
            const [existing] = await sql.query<{ id: string }>('SELECT id FROM users WHERE email = ? FOR UPDATE', [identity.email]);
            if (existing) throw new GoogleLinkRequired(); // Never merge by email.
            userId = randomUUID();
            await sql.query('INSERT INTO users (id, display_name, email, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [userId, identity.name, identity.email]);
            await link(sql, userId, identity);
          }
          await grantInvitation(sql, invite, userId);
        } else {
          if (!mapped) throw new GoogleLinkRequired();
          userId = mapped.user_id;
          const [user] = await sql.query<{ id: string }>("SELECT id FROM users WHERE id = ? AND status = 'active' FOR UPDATE", [userId]);
          if (!user) throw invalid();
        }
        if (currentSessionHash) await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [currentSessionHash]);
        await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [session.hash, userId, session.expiresAt]);
        await audit(sql, userId, 'session.started', userId);
        return { status: 'success' as const, session };
      });
    },
  };
}

async function link(sql: Sql, userId: string, identity: GoogleIdentity) {
  await sql.query("INSERT INTO external_identities (provider, subject, user_id, created_at) VALUES ('google', ?, ?, UTC_TIMESTAMP(3))", [identity.subject, userId]);
  await audit(sql, userId, 'google.linked', userId);
}
export type GoogleService = ReturnType<typeof createGoogleService>;
