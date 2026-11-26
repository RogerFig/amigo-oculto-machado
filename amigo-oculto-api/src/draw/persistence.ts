import { randomUUID } from 'node:crypto';
import type { Sql } from '../db/sql.js';
import { audit } from '../identity/repository.js';
import { PublicError } from '../identity/security.js';
import { generateDraw } from './matching.js';
import { drawReadiness } from './readiness.js';
import type { Candidate, Restriction } from '../management/restrictions.js';

type DrawRow = { id: string; request_id: string; source_version: number; participant_count: number; rule_count: number; declined_count: number; created_by: string; created_at: string; results_released?: number };
export async function drawSummary(sql: Sql, familyId: string, eventId: string) {
  const [row] = await sql.query<DrawRow>(`SELECT d.id, d.request_id, d.source_version, d.participant_count, d.rule_count, d.declined_count, d.created_by, d.created_at,
    (e.state = 'released' AND r.draw_id IS NOT NULL) AS results_released FROM event_draws d
    JOIN events e ON e.family_id = d.family_id AND e.id = d.event_id
    LEFT JOIN result_releases r ON r.family_id = d.family_id AND r.event_id = d.event_id AND r.draw_id = d.id
    WHERE d.family_id = ? AND d.event_id = ?`, [familyId, eventId]);
  if (row) await assertStoredCounts(sql, familyId, eventId, row);
  return row ? publicSummary(row) : null;
}
async function assertStoredCounts(sql: Sql, familyId: string, eventId: string, row: DrawRow) {
  const [counts] = await sql.query<{ entries: number; pairs: number }>(`SELECT
    (SELECT COUNT(*) FROM draw_entries WHERE family_id = ? AND event_id = ? AND draw_id = ?) AS entries,
    (SELECT COUNT(*) FROM draw_pairs WHERE family_id = ? AND event_id = ? AND draw_id = ?) AS pairs`, [familyId, eventId, row.id, familyId, eventId, row.id]);
  if (counts.entries !== row.participant_count || counts.pairs !== row.participant_count) throw new PublicError(409, 'Registro de sorteio inconsistente. Nenhum resultado pode ser liberado; é necessária revisão técnica.');
}
function publicSummary(row: DrawRow) {
  return { id: row.id, sourceVersion: row.source_version, participantCount: row.participant_count, ruleCount: row.rule_count,
    declinedCount: row.declined_count, createdAt: row.created_at.replace(' ', 'T') + 'Z', resultsReleased: Boolean(row.results_released) };
}

// Caller holds organizer/family/event locks for the entire transaction. No
// matching, request IDs, contact information or result token may escape here.
export async function executePrivateDraw(sql: Sql, actor: string, familyId: string, event: { id: string; name: string; state: string; version: number }, input: { version: number; requestId: string | null }, people: (Candidate & { name: string })[], rules: Restriction[]) {
  const [existing] = await sql.query<DrawRow>('SELECT id, request_id, source_version, participant_count, rule_count, declined_count, created_by, created_at FROM event_draws WHERE family_id = ? AND event_id = ? FOR UPDATE', [familyId, event.id]);
  if (existing) {
    if (['drawn', 'released'].includes(event.state) && existing.request_id === input.requestId && existing.created_by === actor && existing.source_version === input.version) {
      await assertStoredCounts(sql, familyId, event.id, existing);
      return { drawing: (await drawSummary(sql, familyId, event.id))!, replayed: true };
    }
    throw new PublicError(409, 'Este evento já possui sorteio. Atualize a tela; repetir a solicitação não refaz os pares.');
  }
  if (event.version !== input.version) throw new PublicError(409, 'O evento mudou em outra aba. Atualize os dados antes de sortear.');
  const preview = drawReadiness(event, people, rules);
  if (!preview.ready) throw new PublicError(409, preview.blockers.join(' '));
  if (!input.requestId) throw new PublicError(400, 'Identificador da solicitação inválido.');
  const pairs = generateDraw(preview.confirmed.map(person => person.id), rules);
  if (!pairs) throw new PublicError(409, 'As restrições impedem um sorteio completo. Nenhum par foi salvo.');
  const id = randomUUID();
  await sql.query('INSERT INTO event_draws (id, family_id, event_id, request_id, source_version, participant_count, rule_count, declined_count, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
    [id, familyId, event.id, input.requestId, input.version, preview.confirmed.length, rules.length, preview.declined.length, actor]);
  await sql.query('INSERT INTO draw_entries (family_id, event_id, draw_id, participant_id, display_name) VALUES ' + preview.confirmed.map(() => '(?, ?, ?, ?, ?)').join(', '),
    preview.confirmed.flatMap(person => [familyId, event.id, id, person.id, person.name]));
  await sql.query('INSERT INTO draw_pairs (family_id, event_id, draw_id, giver_id, recipient_id) VALUES ' + pairs.map(() => '(?, ?, ?, ?, ?)').join(', '),
    pairs.flatMap(pair => [familyId, event.id, id, pair.giverId, pair.recipientId]));
  const [{ count }] = await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM draw_pairs WHERE family_id = ? AND event_id = ? AND draw_id = ?', [familyId, event.id, id]);
  if (count !== preview.confirmed.length) throw new Error('Sorteio incompleto; transação recusada.');
  await sql.query("UPDATE events SET state = 'drawn', version = version + 1 WHERE family_id = ? AND id = ?", [familyId, event.id]);
  await audit(sql, actor, 'event.drawn', id, familyId);
  return { drawing: (await drawSummary(sql, familyId, event.id))!, replayed: false };
}
