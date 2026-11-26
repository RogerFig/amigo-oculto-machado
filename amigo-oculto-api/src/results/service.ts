import { randomUUID } from 'node:crypto';
import type { createDatabase, Sql } from '../db/sql.js';
import { audit } from '../identity/repository.js';
import { digest, newToken } from '../identity/security.js';
import { grantInput, linkInput, releaseInput, revealInput, revokeInput } from './input.js';
import { activeSession, assertIntegrity, conflict, context, lockFamily, organizer, released, requireDraw, unavailable, utc, type Context } from './context.js';

type Database = ReturnType<typeof createDatabase>;
type Grant = { id: string; family_id: string; event_id: string; draw_id: string; participant_id: string; recipient_id: string; kind: 'self' | 'guardian'; generation: number; token_hash: string | null; token_expires_at: string | null; bound_user_id: string | null; revoked_at: string | null };
type Person = { id: string; name: string; kind: string; own_access: number };
const grantColumns = 'id, family_id, event_id, draw_id, participant_id, recipient_id, kind, generation, token_hash, token_expires_at, bound_user_id, revoked_at';

async function eligible(sql: Sql, ctx: Context, subjectId: string, recipientId: string, kind: string) {
  const [subject] = await sql.query<Person>(`SELECT p.id, d.display_name AS name, p.kind, p.own_access FROM draw_entries d
    JOIN event_people p ON p.family_id = d.family_id AND p.event_id = d.event_id AND p.id = d.participant_id
    WHERE d.family_id = ? AND d.event_id = ? AND d.draw_id = ? AND d.participant_id = ?`, [ctx.familyId, ctx.eventId, ctx.drawId, subjectId]);
  if (!subject) throw unavailable();
  if (kind === 'self') { if (subjectId !== recipientId || !subject.own_access) throw conflict('Acesso próprio não autorizado neste cadastro.'); return { subjectName: subject.name, accessRecipientName: subject.name }; }
  const [guardian] = await sql.query<{ name: string }>(`SELECT p.name FROM event_guardians g JOIN event_people p ON p.family_id = g.family_id AND p.event_id = g.event_id AND p.id = g.guardian_id
    WHERE g.family_id = ? AND g.event_id = ? AND g.dependent_id = ? AND g.guardian_id = ? AND p.kind = 'person'`, [ctx.familyId, ctx.eventId, subjectId, recipientId]);
  if (subject.kind !== 'dependent' || subjectId === recipientId || !guardian) throw conflict('Responsável não autorizado para este dependente neste evento.');
  return { subjectName: subject.name, accessRecipientName: guardian.name };
}
async function checkedGrant(sql: Sql, ctx: Context, grant: Grant) {
  if (grant.revoked_at || grant.draw_id !== ctx.drawId) throw unavailable();
  const names = await eligible(sql, ctx, grant.participant_id, grant.recipient_id, grant.kind);
  await assertIntegrity(sql, ctx);
  return { familyName: ctx.familyName, eventName: ctx.eventName, ...names, kind: grant.kind, released: released(ctx) };
}
async function byToken(sql: Sql, token: string, actor?: { id: string; hash: string; recent?: boolean }) {
  const hash = digest(token);
  const [initial] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE token_hash = ? AND revoked_at IS NULL AND token_expires_at > UTC_TIMESTAMP(3)`, [hash]);
  if (!initial) throw unavailable();
  await lockFamily(sql, initial.family_id);
  if (actor) await activeSession(sql, actor.id, actor.hash, actor.recent);
  const ctx = await context(sql, initial.family_id, initial.event_id);
  const [grant] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE id = ? AND token_hash = ? AND revoked_at IS NULL AND token_expires_at > UTC_TIMESTAMP(3) FOR UPDATE`, [initial.id, hash]);
  if (!grant) throw unavailable();
  const metadata = await checkedGrant(sql, ctx, grant);
  return { ctx, grant, metadata };
}
async function reveal(sql: Sql, ctx: Context, grant: Grant, metadata: Awaited<ReturnType<typeof checkedGrant>>, channel: 'link' | 'session', userId: string | null) {
  if (!released(ctx)) throw conflict('Os resultados ainda não foram liberados pelo organizador.');
  const [pair] = await sql.query<{ name: string }>(`SELECT target.display_name AS name FROM draw_pairs p JOIN draw_entries target
    ON target.family_id = p.family_id AND target.event_id = p.event_id AND target.draw_id = p.draw_id AND target.participant_id = p.recipient_id
    WHERE p.family_id = ? AND p.event_id = ? AND p.draw_id = ? AND p.giver_id = ?`, [ctx.familyId, ctx.eventId, ctx.drawId, grant.participant_id]);
  if (!pair) throw conflict('Resultado indisponível. Peça revisão ao organizador.');
  const [view] = await sql.query<{ id: string }>('SELECT id FROM result_views WHERE grant_id = ? AND generation = ? AND channel = ? FOR UPDATE', [grant.id, grant.generation, channel]);
  if (!view) {
    const id = randomUUID();
    await sql.query('INSERT INTO result_views (id, grant_id, generation, channel, viewer_user_id, first_revealed_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [id, grant.id, grant.generation, channel, userId]);
    await audit(sql, userId, 'result.revealed', id, ctx.familyId);
  }
  return { context: metadata, giftRecipientName: pair.name };
}

export function createResultsService(db: Database) {
  return {
    async release(actor: string, sessionHash: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = releaseInput(body);
      return db.transaction(async sql => {
        await organizer(sql, actor, sessionHash, familyId);
        const ctx = await context(sql, familyId, eventId);
        requireDraw(ctx, input.drawId);
        await assertIntegrity(sql, ctx);
        if (released(ctx) && (input.version === ctx.releaseVersion || input.version === ctx.version)) return;
        requireDraw(ctx, input.drawId, input.version);
        if (ctx.state !== 'drawn' || ctx.releasedAt) throw conflict('Este evento não permite nova liberação. Atualize a tela.');
        await sql.query('INSERT INTO result_releases (draw_id, family_id, event_id, source_version, released_by, released_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [ctx.drawId, familyId, eventId, ctx.version, actor]);
        await sql.query("UPDATE events SET state = 'released', version = version + 1 WHERE family_id = ? AND id = ?", [familyId, eventId]);
        await audit(sql, actor, 'event.results_released', ctx.drawId!, familyId);
      });
    },
    async accesses(actor: string, sessionHash: string, familyId: string, eventId: string) {
      return db.transaction(async sql => {
        await organizer(sql, actor, sessionHash, familyId);
        const ctx = await context(sql, familyId, eventId);
        await assertIntegrity(sql, ctx);
        const entries = await sql.query<Person>(`SELECT p.id, d.display_name AS name, p.kind, p.own_access FROM draw_entries d JOIN event_people p
          ON p.family_id = d.family_id AND p.event_id = d.event_id AND p.id = d.participant_id WHERE d.family_id = ? AND d.event_id = ? AND d.draw_id = ? ORDER BY d.display_name, p.id`, [familyId, eventId, ctx.drawId]);
        const guardians = await sql.query<{ dependent_id: string; guardian_id: string; name: string }>(`SELECT g.dependent_id, g.guardian_id, p.name FROM event_guardians g JOIN event_people p
          ON p.family_id = g.family_id AND p.event_id = g.event_id AND p.id = g.guardian_id WHERE g.family_id = ? AND g.event_id = ? AND p.kind = 'person' ORDER BY p.name, p.id`, [familyId, eventId]);
        const grants = await sql.query<Grant & { viewed: number; viewed_link: number; viewed_session: number }>(`SELECT ${grantColumns},
          EXISTS(SELECT 1 FROM result_views v WHERE v.grant_id = result_grants.id) AS viewed,
          EXISTS(SELECT 1 FROM result_views v WHERE v.grant_id = result_grants.id AND v.channel = 'link') AS viewed_link,
          EXISTS(SELECT 1 FROM result_views v WHERE v.grant_id = result_grants.id AND v.channel = 'session') AS viewed_session
          FROM result_grants WHERE family_id = ? AND event_id = ? AND draw_id = ?`, [familyId, eventId, ctx.drawId]);
        const project = (subjectId: string, recipientId: string, recipientName: string, kind: 'self' | 'guardian') => {
          const row = grants.find(g => g.participant_id === subjectId && g.recipient_id === recipientId);
          return { recipientId, recipientName, kind, grant: row ? { id: row.id, generation: row.generation, revoked: Boolean(row.revoked_at), expiresAt: utc(row.token_expires_at), hasAccount: Boolean(row.bound_user_id), viewed: Boolean(row.viewed), viewedByLink: Boolean(row.viewed_link), viewedBySession: Boolean(row.viewed_session) } : null };
        };
        return { drawId: ctx.drawId!, version: ctx.version, released: released(ctx), releasedAt: utc(ctx.releasedAt), participants: entries.map(person => ({ id: person.id, name: person.name,
          recipients: [...(person.own_access ? [project(person.id, person.id, person.name, 'self')] : []), ...(person.kind === 'dependent' ? guardians.filter(g => g.dependent_id === person.id).map(g => project(person.id, g.guardian_id, g.name, 'guardian')) : [])] })) };
      });
    },
    async issue(actor: string, sessionHash: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = grantInput(body), token = newToken();
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      return db.transaction(async sql => {
        await organizer(sql, actor, sessionHash, familyId);
        const ctx = await context(sql, familyId, eventId);
        requireDraw(ctx, input.drawId, input.version); await assertIntegrity(sql, ctx);
        await eligible(sql, ctx, input.participantId, input.recipientId, input.kind);
        const [existing] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE draw_id = ? AND participant_id = ? AND recipient_id = ? FOR UPDATE`, [ctx.drawId, input.participantId, input.recipientId]);
        if ((existing?.generation ?? null) !== input.expectedGeneration) throw conflict('Este acesso mudou em outra aba. Atualize antes de gerar outro link.');
        const id = existing?.id || randomUUID(), generation = existing ? existing.generation + 1 : 1;
        if (existing) await sql.query('UPDATE result_grants SET generation = ?, token_hash = ?, token_expires_at = ?, bound_user_id = NULL, granted_by = ?, granted_at = UTC_TIMESTAMP(3), revoked_at = NULL WHERE id = ?', [generation, digest(token), expiresAt, actor, id]);
        else await sql.query('INSERT INTO result_grants (id, family_id, event_id, draw_id, participant_id, recipient_id, kind, generation, token_hash, token_expires_at, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [id, familyId, eventId, ctx.drawId, input.participantId, input.recipientId, input.kind, generation, digest(token), expiresAt, actor]);
        await audit(sql, actor, existing ? 'result_access.reissued' : 'result_access.granted', id, familyId);
        return { grantId: id, generation, token, expiresAt: expiresAt.toISOString() };
      });
    },
    async revoke(actor: string, sessionHash: string, familyId: string, eventId: string, grantId: string, body: Record<string, unknown>) {
      const input = revokeInput(body);
      await db.transaction(async sql => {
        await organizer(sql, actor, sessionHash, familyId);
        const ctx = await context(sql, familyId, eventId); requireDraw(ctx, input.drawId, input.version);
        const [grant] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE id = ? AND family_id = ? AND event_id = ? AND draw_id = ? FOR UPDATE`, [grantId, familyId, eventId, ctx.drawId]);
        if (!grant) throw unavailable();
        if (grant.generation !== input.generation) throw conflict('Este acesso mudou em outra aba. Atualize antes de revogar.');
        if (grant.revoked_at) return;
        await sql.query('UPDATE result_grants SET token_hash = NULL, token_expires_at = NULL, bound_user_id = NULL, revoked_at = UTC_TIMESTAMP(3) WHERE id = ?', [grant.id]);
        await audit(sql, actor, 'result_access.revoked', grant.id, familyId);
      });
    },
    async inspect(body: Record<string, unknown>) {
      const token = linkInput(body, 'inspect');
      return db.transaction(async sql => {
        const { grant, metadata } = await byToken(sql, token);
        return { context: metadata, expiresAt: utc(grant.token_expires_at), hasAccount: Boolean(grant.bound_user_id) };
      });
    },
    async revealLink(body: Record<string, unknown>) {
      const token = linkInput(body, 'reveal');
      return db.transaction(async sql => { const { ctx, grant, metadata } = await byToken(sql, token); return reveal(sql, ctx, grant, metadata, 'link', null); });
    },
    async claim(actor: string, sessionHash: string, body: Record<string, unknown>) {
      const token = linkInput(body, 'claim');
      await db.transaction(async sql => {
        const { ctx, grant } = await byToken(sql, token, { id: actor, hash: sessionHash, recent: true });
        if (grant.bound_user_id && grant.bound_user_id !== actor) throw conflict('Este acesso já está vinculado a outra conta. Peça revisão ao organizador; não há transferência automática.');
        if (grant.bound_user_id === actor) return;
        await sql.query('UPDATE result_grants SET bound_user_id = ? WHERE id = ?', [actor, grant.id]);
        await audit(sql, actor, 'result_access.claimed', grant.id, ctx.familyId);
      });
    },
    async myAccesses(actor: string, sessionHash: string) {
      const rows = await db.sql.query<{ id: string; familyName: string; eventName: string; subjectName: string; accessRecipientName: string; kind: string; released: number; viewed: number }>(`SELECT g.id, f.name AS familyName, e.name AS eventName, d.display_name AS subjectName, p.name AS accessRecipientName, g.kind,
        (e.state = 'released' AND r.draw_id IS NOT NULL) AS released, EXISTS(SELECT 1 FROM result_views v WHERE v.grant_id = g.id) AS viewed
        FROM result_grants g JOIN families f ON f.id = g.family_id AND f.status = 'active'
        JOIN events e ON e.id = g.event_id AND e.family_id = g.family_id AND e.state IN ('drawn', 'released')
        JOIN draw_entries d ON d.family_id = g.family_id AND d.event_id = g.event_id AND d.draw_id = g.draw_id AND d.participant_id = g.participant_id
        JOIN event_people p ON p.family_id = g.family_id AND p.event_id = g.event_id AND p.id = g.recipient_id
        LEFT JOIN result_releases r ON r.family_id = g.family_id AND r.event_id = g.event_id AND r.draw_id = g.draw_id
        WHERE g.bound_user_id = ? AND g.revoked_at IS NULL AND EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.user_id = ? AND s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3) AND u.status = 'active')
        ORDER BY g.granted_at DESC, g.id LIMIT 200`, [actor, actor, sessionHash]);
      return { accesses: rows.map(row => ({ ...row, released: Boolean(row.released), viewed: Boolean(row.viewed) })), limit: 200 };
    },
    async revealMine(actor: string, sessionHash: string, grantId: string, body: Record<string, unknown>) {
      revealInput(body);
      return db.transaction(async sql => {
        const [initial] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE id = ? AND bound_user_id = ? AND revoked_at IS NULL`, [grantId, actor]);
        if (!initial) throw unavailable();
        await lockFamily(sql, initial.family_id); await activeSession(sql, actor, sessionHash);
        const ctx = await context(sql, initial.family_id, initial.event_id);
        const [grant] = await sql.query<Grant>(`SELECT ${grantColumns} FROM result_grants WHERE id = ? AND bound_user_id = ? AND revoked_at IS NULL FOR UPDATE`, [grantId, actor]);
        if (!grant) throw unavailable();
        const metadata = await checkedGrant(sql, ctx, grant);
        return reveal(sql, ctx, grant, metadata, 'session', actor);
      });
    },
  };
}
export type ResultsService = ReturnType<typeof createResultsService>;
