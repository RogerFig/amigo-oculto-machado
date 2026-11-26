import { randomUUID } from 'node:crypto';
import type { createDatabase, Sql } from '../db/sql.js';
import type { FamilySummary } from '../access/repository.js';
import { PublicError } from './security.js';

type Database = ReturnType<typeof createDatabase>;
type Credential = { id: string; password_hash: string };
type SessionInput = { hash: string; expiresAt: Date };

export async function audit(sql: Sql, actor: string | null, action: string, target: string, family: string | null = null) {
  await sql.query('INSERT INTO audit_events (id, actor_user_id, action, target_id, family_id, occurred_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
    [randomUUID(), actor, action, target, family]);
}

async function requireAdmin(sql: Sql, actor: string) {
  const [admin] = await sql.query<{ id: string }>(`SELECT u.id FROM users u JOIN global_roles g ON g.user_id = u.id
    WHERE u.id = ? AND u.status = 'active' AND g.role = 'platform_admin' FOR UPDATE`, [actor]);
  if (!admin) throw new PublicError(403, 'Acesso restrito à administração geral.');
}

export async function invitation(sql: Sql, tokenHash: string) {
  const [invite] = await sql.query<{ id: string; family_id: string; email: string }>(`SELECT i.id, i.family_id, i.email
    FROM organizer_invitations i JOIN families f ON f.id = i.family_id
    WHERE i.token_hash = ? AND i.revoked_at IS NULL AND i.accepted_at IS NULL
      AND i.expires_at > UTC_TIMESTAMP(3) AND f.status = 'active' FOR UPDATE`, [tokenHash]);
  if (!invite) throw new PublicError(404, 'Convite inválido ou indisponível.');
  return invite;
}

export async function grantInvitation(sql: Sql, invite: { id: string; family_id: string }, userId: string) {
  await sql.query(`INSERT INTO family_memberships (family_id, user_id, role, status) VALUES (?, ?, 'organizer', 'active')
    ON DUPLICATE KEY UPDATE role = 'organizer', status = 'active'`, [invite.family_id, userId]);
  await sql.query('UPDATE organizer_invitations SET accepted_by = ?, accepted_at = UTC_TIMESTAMP(3) WHERE id = ?', [userId, invite.id]);
  await audit(sql, userId, 'organizer_invitation.accepted', invite.id, invite.family_id);
}

export function createIdentityRepository(db: Database) {
  return {
    async credential(email: string): Promise<Credential | null> {
      const [row] = await db.sql.query<Credential>(`SELECT u.id, p.password_hash FROM users u
        JOIN password_credentials p ON p.user_id = u.id WHERE u.email = ? AND u.status = 'active' LIMIT 1`, [email]);
      return row || null;
    },
    async startSession(userId: string, session: SessionInput, previousHash: string | null, expectedPasswordHash: string) {
      await db.transaction(async sql => {
        // A password reset must also invalidate a login that verified the old hash
        // before this transaction obtained its lock.
        const [user] = await sql.query<{ id: string }>(`SELECT u.id FROM users u JOIN password_credentials p ON p.user_id = u.id
          WHERE u.id = ? AND u.status = 'active' AND BINARY p.password_hash = BINARY ? FOR UPDATE`, [userId, expectedPasswordHash]);
        if (!user) throw new PublicError(401, 'E-mail ou senha inválidos.');
        if (previousHash) await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [previousHash]);
        await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [session.hash, userId, session.expiresAt]);
        await audit(sql, userId, 'session.started', userId);
      });
    },
    async endSession(userId: string, tokenHash: string) {
      await db.transaction(async sql => {
        await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ? AND user_id = ?', [tokenHash, userId]);
        await audit(sql, userId, 'session.ended', userId);
      });
    },
    async createFamily(actor: string, name: string): Promise<FamilySummary> {
      return db.transaction(async sql => {
        await requireAdmin(sql, actor);
        const id = randomUUID();
        await sql.query('INSERT INTO families (id, name, created_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [id, name]);
        await audit(sql, actor, 'family.created', id, id);
        return { id, name, status: 'active', hasImage: false };
      });
    },
    async inviteOrganizer(actor: string, familyId: string, email: string, tokenHash: string, expiresAt: Date) {
      await db.transaction(async sql => {
        await requireAdmin(sql, actor);
        const [family] = await sql.query<{ id: string }>("SELECT id FROM families WHERE id = ? AND status = 'active' FOR UPDATE", [familyId]);
        if (!family) throw new PublicError(404, 'Família indisponível.');
        // Reissuing an invitation revokes unused previous invitations for this email/context.
        await sql.query('UPDATE organizer_invitations SET revoked_at = UTC_TIMESTAMP(3) WHERE family_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL', [familyId, email]);
        const id = randomUUID();
        await sql.query('INSERT INTO organizer_invitations (id, token_hash, family_id, email, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
          [id, tokenHash, familyId, email, actor, expiresAt]);
        await audit(sql, actor, 'organizer_invitation.created', id, familyId);
      });
    },
    async acceptNew(tokenHash: string, name: string, passwordHash: string, session: SessionInput) {
      await db.transaction(async sql => {
        const invite = await invitation(sql, tokenHash);
        const [existing] = await sql.query<{ id: string }>('SELECT id FROM users WHERE email = ? FOR UPDATE', [invite.email]);
        if (existing) throw new PublicError(409, 'Entre com a conta convidada para aceitar este convite.');
        const userId = randomUUID();
        await sql.query('INSERT INTO users (id, display_name, email, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [userId, name, invite.email]);
        await sql.query('INSERT INTO password_credentials (user_id, password_hash, created_at) VALUES (?, ?, UTC_TIMESTAMP(3))', [userId, passwordHash]);
        await grantInvitation(sql, invite, userId);
        await sql.query('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))', [session.hash, userId, session.expiresAt]);
        await audit(sql, userId, 'session.started', userId);
      });
    },
    async acceptExisting(tokenHash: string, userId: string) {
      await db.transaction(async sql => {
        const invite = await invitation(sql, tokenHash);
        const [user] = await sql.query<{ email: string }>("SELECT email FROM users WHERE id = ? AND status = 'active' FOR UPDATE", [userId]);
        if (!user || user.email !== invite.email) throw new PublicError(403, 'Este convite não está disponível para sua conta.');
        await grantInvitation(sql, invite, userId);
      });
    },
  };
}

export type IdentityRepository = ReturnType<typeof createIdentityRepository>;
