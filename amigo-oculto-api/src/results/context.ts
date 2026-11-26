import type { Sql } from '../db/sql.js';
import { PublicError } from '../identity/security.js';

export const unavailable = () => new PublicError(404, 'Acesso de resultado indisponível. Confira o link ou peça um novo ao organizador.');
export const conflict = (message: string) => new PublicError(409, message);
export const utc = (value: string | null) => value ? value.replace(' ', 'T') + 'Z' : null;
export type Context = { familyId: string; familyName: string; eventId: string; eventName: string; state: string; version: number; drawId: string | null; sourceVersion: number | null; participantCount: number | null; ruleCount: number | null; releaseVersion: number | null; releasedAt: string | null };
export async function lockFamily(sql: Sql, familyId: string) {
  const [family] = await sql.query<{ id: string; name: string }>("SELECT id, name FROM families WHERE id = ? AND status = 'active' FOR UPDATE", [familyId]);
  if (!family) throw unavailable();
  return family;
}
export async function activeSession(sql: Sql, actor: string, hash: string, recent = false) {
  const [session] = await sql.query<{ id: string }>(`SELECT u.id FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE u.id = ? AND u.status = 'active' AND s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)
    ${recent ? 'AND s.created_at BETWEEN DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 5 MINUTE) AND UTC_TIMESTAMP(3)' : ''} FOR UPDATE`, [actor, hash]);
  if (!session) throw new PublicError(recent ? 403 : 401, recent ? 'Para vincular este acesso, entre novamente na sua conta. É necessário um login confirmado nos últimos cinco minutos.' : 'Sua sessão terminou. Entre novamente para continuar.');
}
export async function organizer(sql: Sql, actor: string, hash: string, familyId: string) {
  await lockFamily(sql, familyId);
  await activeSession(sql, actor, hash);
  const [member] = await sql.query<{ family_id: string }>("SELECT family_id FROM family_memberships WHERE family_id = ? AND user_id = ? AND role = 'organizer' AND status = 'active' FOR UPDATE", [familyId, actor]);
  if (!member) throw new PublicError(404, 'Família não disponível para organização.');
}
export async function context(sql: Sql, familyId: string, eventId: string): Promise<Context> {
  const family = await lockFamily(sql, familyId);
  const [event] = await sql.query<{ id: string; name: string; state: string; version: number }>('SELECT id, name, state, version FROM events WHERE family_id = ? AND id = ? FOR UPDATE', [familyId, eventId]);
  if (!event) throw unavailable();
  const [draw] = await sql.query<{ id: string; source_version: number; participant_count: number; rule_count: number }>('SELECT id, source_version, participant_count, rule_count FROM event_draws WHERE family_id = ? AND event_id = ? FOR UPDATE', [familyId, eventId]);
  const [release] = await sql.query<{ source_version: number; released_at: string }>('SELECT source_version, released_at FROM result_releases WHERE family_id = ? AND event_id = ? AND draw_id = ? FOR UPDATE', [familyId, eventId, draw?.id || null]);
  return { familyId, familyName: family.name, eventId, eventName: event.name, state: event.state, version: event.version, drawId: draw?.id || null,
    sourceVersion: draw?.source_version ?? null, participantCount: draw?.participant_count ?? null, ruleCount: draw?.rule_count ?? null,
    releaseVersion: release?.source_version ?? null, releasedAt: release?.released_at || null };
}
export function released(ctx: Context) { return ctx.state === 'released' && Boolean(ctx.releasedAt); }
export function requireDraw(ctx: Context, drawId?: string, expectedVersion?: number) {
  if (!ctx.drawId || !['drawn', 'released'].includes(ctx.state) || (drawId !== undefined && ctx.drawId !== drawId)) throw conflict('O sorteio não está disponível para esta operação. Atualize o evento.');
  if (expectedVersion !== undefined && ctx.version !== expectedVersion) throw conflict('O evento mudou em outra aba. Atualize os dados antes de continuar.');
}
export async function assertIntegrity(sql: Sql, ctx: Context) {
  requireDraw(ctx);
  const [counts] = await sql.query<{ entries: number; pairs: number; confirmed: number; pending: number; invalidEntries: number; blocked: number; rules: number }>(`SELECT
    (SELECT COUNT(*) FROM draw_entries WHERE draw_id = ?) AS entries,
    (SELECT COUNT(*) FROM draw_pairs WHERE draw_id = ?) AS pairs,
    (SELECT COUNT(*) FROM event_people WHERE family_id = ? AND event_id = ? AND participating = 1 AND confirmation = 'confirmed') AS confirmed,
    (SELECT COUNT(*) FROM draw_entries d JOIN event_people p ON p.family_id = d.family_id AND p.event_id = d.event_id AND p.id = d.participant_id WHERE d.draw_id = ? AND (p.participating <> 1 OR p.confirmation <> 'confirmed')) AS invalidEntries,
    (SELECT COUNT(*) FROM draw_pairs p JOIN event_restrictions r ON r.family_id = p.family_id AND r.event_id = p.event_id AND r.giver_id = p.giver_id AND r.recipient_id = p.recipient_id WHERE p.draw_id = ?) AS blocked,
    (SELECT COUNT(*) FROM event_restrictions WHERE family_id = ? AND event_id = ?) AS rules,
    (SELECT COUNT(*) FROM event_people WHERE family_id = ? AND event_id = ? AND participating = 1 AND confirmation = 'pending') AS pending`, [ctx.drawId, ctx.drawId, ctx.familyId, ctx.eventId, ctx.drawId, ctx.drawId, ctx.familyId, ctx.eventId, ctx.familyId, ctx.eventId]);
  if (!ctx.participantCount || ctx.participantCount < 2 || (ctx.state === 'released') !== Boolean(ctx.releasedAt) || counts.entries !== ctx.participantCount || counts.pairs !== ctx.participantCount || counts.confirmed !== ctx.participantCount || counts.pending || counts.invalidEntries || counts.blocked || counts.rules !== ctx.ruleCount) throw conflict('Integridade do sorteio indisponível. Nenhum resultado será revelado; é necessária revisão técnica.');
}
