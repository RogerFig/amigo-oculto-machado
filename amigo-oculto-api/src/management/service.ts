import { randomUUID } from 'node:crypto';
import type { createDatabase, Sql, SqlValue } from '../db/sql.js';
import { audit } from '../identity/repository.js';
import { PublicError } from '../identity/security.js';
import { eventInput, localDate, personInput, version } from './input.js';
import { assessRestrictions, planRestrictions, restrictionInput, type Restriction } from './restrictions.js';
import { drawInput, drawReadiness } from '../draw/readiness.js';
import { drawSummary, executePrivateDraw } from '../draw/persistence.js';

type Database = ReturnType<typeof createDatabase>;
type EventRow = { id: string; name: string; state: string; version: number; timezone: string; exchange_at: string | null; confirmation_deadline: string | null; deadline_passed: number; currency: string; gift_min: string | null; gift_max: string | null; instructions: string | null };
type PersonRow = { id: string; family_person_id: string | null; name: string; email: string | null; kind: 'person' | 'dependent'; participating: number; confirmation: string; own_access: number };
const unavailable = () => new PublicError(404, 'Evento ou pessoa não disponível nesta família.');
const conflict = (message: string) => new PublicError(409, message);

// Repeat authorization under transaction locks: a stale UI/global role is not
// authority. Family locking also serializes quotas and all roster mutations.
async function organizer(sql: Sql, actor: string, familyId: string) {
  const [row] = await sql.query<{ id: string }>(`SELECT f.id FROM families f JOIN family_memberships m ON m.family_id = f.id
    JOIN users u ON u.id = m.user_id WHERE f.id = ? AND f.status = 'active' AND m.user_id = ?
    AND m.role = 'organizer' AND m.status = 'active' AND u.status = 'active' FOR UPDATE`, [familyId, actor]);
  if (!row) throw new PublicError(404, 'Família não disponível para organização.');
}
async function eventRow(sql: Sql, familyId: string, eventId: string): Promise<EventRow> {
  const [event] = await sql.query<EventRow>(`SELECT id, name, state, version, timezone, exchange_at, confirmation_deadline,
    (confirmation_deadline IS NOT NULL AND confirmation_deadline <= UTC_TIMESTAMP(3)) AS deadline_passed,
    currency, gift_min, gift_max, instructions FROM events WHERE family_id = ? AND id = ? FOR UPDATE`, [familyId, eventId]);
  if (!event) throw unavailable();
  return event;
}
function editable(event: EventRow, expectedVersion: number, roster = false) {
  if (event.version !== expectedVersion) throw conflict('O evento mudou em outra aba. Atualize os dados antes de salvar novamente.');
  if (!['draft', 'registration_open', 'registration_closed'].includes(event.state)) throw conflict('Este evento já não permite alterações nesta etapa.');
  if (roster && (event.state === 'registration_closed' || event.deadline_passed)) throw conflict('Inscrições encerradas ou prazo vencido. Revise o prazo e reabra as inscrições nas configurações antes de alterar pessoas.');
}
async function changed(sql: Sql, actor: string, familyId: string, eventId: string, action: string, target = eventId) {
  await sql.query('UPDATE events SET version = version + 1 WHERE family_id = ? AND id = ?', [familyId, eventId]);
  await audit(sql, actor, action, target, familyId);
}
async function people(sql: Sql, familyId: string, eventId: string) {
  return sql.query<PersonRow>('SELECT id, family_person_id, name, email, kind, participating, confirmation, own_access FROM event_people WHERE family_id = ? AND event_id = ? ORDER BY name, id', [familyId, eventId]);
}
async function restrictions(sql: Sql, familyId: string, eventId: string) {
  return sql.query<Restriction>('SELECT giver_id AS giverId, recipient_id AS recipientId FROM event_restrictions WHERE family_id = ? AND event_id = ? ORDER BY giver_id, recipient_id', [familyId, eventId]);
}
async function requireNoRestrictions(sql: Sql, familyId: string, eventId: string, personId: string) {
  const [rule] = await sql.query<{ giver_id: string }>('SELECT giver_id FROM event_restrictions WHERE family_id = ? AND event_id = ? AND (giver_id = ? OR recipient_id = ?) LIMIT 1', [familyId, eventId, personId, personId]);
  if (rule) throw conflict('Retire as restrições desta pessoa antes de removê-la ou retirá-la do sorteio. Nenhuma regra será apagada automaticamente.');
}

export function createManagementService(db: Database) {
  return {
    directory: (actor: string, familyId: string) => db.transaction(async sql => {
      await organizer(sql, actor, familyId);
      return sql.query<{ id: string; name: string; email: string | null }>('SELECT id, name, email FROM family_people WHERE family_id = ? ORDER BY name, id', [familyId]);
    }),
    detail: (actor: string, familyId: string, eventId: string) => db.transaction(async sql => {
      await organizer(sql, actor, familyId);
      const row = await eventRow(sql, familyId, eventId), roster = await people(sql, familyId, eventId);
      const guardians = await sql.query<{ dependent_id: string; guardian_id: string }>('SELECT dependent_id, guardian_id FROM event_guardians WHERE family_id = ? AND event_id = ? ORDER BY guardian_id', [familyId, eventId]);
      const rules = await restrictions(sql, familyId, eventId);
      return { event: { id: row.id, name: row.name, state: row.state, version: row.version, timezone: row.timezone,
        exchangeAt: localDate(row.exchange_at, row.timezone), confirmationDeadline: localDate(row.confirmation_deadline, row.timezone),
        currency: row.currency, giftMin: row.gift_min || '', giftMax: row.gift_max || '', instructions: row.instructions || '',
        rosterEditable: ['draft', 'registration_open'].includes(row.state) && !row.deadline_passed },
      people: roster.map(person => ({ id: person.id, familyPersonId: person.family_person_id, name: person.name, email: person.email || '',
        kind: person.kind, participating: Boolean(person.participating), confirmation: person.confirmation, ownAccess: Boolean(person.own_access),
        guardianIds: guardians.filter(link => link.dependent_id === person.id).map(link => link.guardian_id) })),
      restrictions: rules, validation: assessRestrictions(roster, rules), drawing: await drawSummary(sql, familyId, eventId) };
    }),
    async createEvent(actor: string, familyId: string, body: Record<string, unknown>) {
      const input = eventInput(body);
      return db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const [{ count }] = await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM events WHERE family_id = ?', [familyId]);
        if (count >= 100) throw conflict('Limite local de 100 eventos por família atingido.');
        const id = randomUUID();
        await sql.query(`INSERT INTO events (id, family_id, name, exchange_at, confirmation_deadline, timezone, currency, gift_min, gift_max, instructions, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`, [id, familyId, input.name, sqlDate(input.exchangeAt), sqlDate(input.confirmationDeadline), input.timezone, input.currency, input.giftMin, input.giftMax, input.instructions]);
        await audit(sql, actor, 'event.created', id, familyId);
        return { id };
      });
    },
    async updateEvent(actor: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = eventInput(body, true);
      await db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const event = await eventRow(sql, familyId, eventId);
        editable(event, input.version!);
        if (event.state !== 'draft' && input.state === 'draft') throw conflict('Um evento aberto não pode voltar a rascunho.');
        if (input.state === 'registration_open' && input.confirmationDeadline && Date.parse(input.confirmationDeadline) <= Date.now()) throw conflict('Prorrogue o prazo antes de reabrir as inscrições.');
        await sql.query(`UPDATE events SET name = ?, exchange_at = ?, confirmation_deadline = ?, timezone = ?, currency = ?, gift_min = ?, gift_max = ?, instructions = ?, state = ?
          WHERE family_id = ? AND id = ?`, [input.name, sqlDate(input.exchangeAt), sqlDate(input.confirmationDeadline), input.timezone, input.currency, input.giftMin, input.giftMax, input.instructions, input.state, familyId, eventId]);
        await changed(sql, actor, familyId, eventId, 'event.updated');
      });
    },
    async savePerson(actor: string, familyId: string, eventId: string, personId: string | null, body: Record<string, unknown>) {
      const input = personInput(body, Boolean(personId));
      return db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const event = await eventRow(sql, familyId, eventId);
        editable(event, input.version, true);
        const roster = await people(sql, familyId, eventId), previous = roster.find(person => person.id === personId);
        if (personId && !previous) throw unavailable();
        if (personId && !input.participating) await requireNoRestrictions(sql, familyId, eventId, personId);
        if (!personId && roster.length >= 500) throw conflict('Limite local de 500 pessoas por evento atingido.');
        if (input.guardianIds.some(id => id === personId || !roster.some(person => person.id === id && person.kind === 'person'))) throw conflict('Escolha responsáveis sem dependência cadastrados neste evento; eles não precisam participar do sorteio.');
        const [assigned] = personId ? await sql.query<{ id: string }>('SELECT dependent_id AS id FROM event_guardians WHERE family_id = ? AND event_id = ? AND guardian_id = ? LIMIT 1', [familyId, eventId, personId]) : [];
        if (assigned && input.kind === 'dependent') throw conflict('Reatribua os dependentes desta pessoa antes de torná-la dependente.');
        let familyPersonId = previous?.family_person_id || input.familyPersonId;
        if (input.familyPersonId) {
          const [saved] = await sql.query<{ id: string; name: string; email: string | null }>('SELECT id, name, email FROM family_people WHERE family_id = ? AND id = ?', [familyId, input.familyPersonId]);
          if (!saved) throw unavailable();
          if (roster.some(person => person.family_person_id === saved.id)) throw conflict('Essa pessoa da família já está neste evento. Edite o cadastro existente.');
        }
        if (input.keepInFamily) {
          const [{ count }] = await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM family_people WHERE family_id = ?', [familyId]);
          if (count >= 1000) throw conflict('Limite local de 1.000 pessoas na lista da família atingido.');
          familyPersonId = randomUUID();
          await sql.query('INSERT INTO family_people (id, family_id, name, email, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))', [familyPersonId, familyId, input.name, input.email]);
        }
        const id = personId || randomUUID();
        const confirmedChanged = !previous || Boolean(previous.participating) !== input.participating || previous.confirmation !== input.confirmation;
        const values: SqlValue[] = [input.name, input.email, input.kind, input.participating, input.confirmation, input.ownAccess];
        if (previous) {
          await sql.query('UPDATE event_people SET name = ?, email = ?, kind = ?, participating = ?, confirmation = ?, own_access = ? WHERE family_id = ? AND event_id = ? AND id = ?', [...values, familyId, eventId, id]);
        } else {
          await sql.query(`INSERT INTO event_people (name, email, kind, participating, confirmation, own_access, id, family_id, event_id, family_person_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`, [...values, id, familyId, eventId, familyPersonId]);
        }
        if (confirmedChanged) await sql.query(`UPDATE event_people SET confirmed_by = ?, confirmed_at = ${input.confirmation === 'pending' ? 'NULL' : 'UTC_TIMESTAMP(3)'} WHERE family_id = ? AND event_id = ? AND id = ?`, [input.confirmation === 'pending' ? null : actor, familyId, eventId, id]);
        const previousGuardians = await sql.query<{ guardian_id: string }>('SELECT guardian_id FROM event_guardians WHERE family_id = ? AND event_id = ? AND dependent_id = ?', [familyId, eventId, id]);
        // Preserve existing grants instead of silently regranting every link
        // when an unrelated field (such as a name) changes.
        for (const link of previousGuardians.filter(link => !input.guardianIds.includes(link.guardian_id))) {
          await sql.query('DELETE FROM event_guardians WHERE family_id = ? AND event_id = ? AND dependent_id = ? AND guardian_id = ?', [familyId, eventId, id, link.guardian_id]);
        }
        for (const guardianId of input.guardianIds.filter(id => !previousGuardians.some(link => link.guardian_id === id))) {
          await sql.query('INSERT INTO event_guardians (family_id, event_id, dependent_id, guardian_id, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [familyId, eventId, id, guardianId, actor]);
        }
        await changed(sql, actor, familyId, eventId, previous ? 'event_person.updated' : 'event_person.created', id);
        return { id };
      });
    },
    async removePerson(actor: string, familyId: string, eventId: string, personId: string, body: Record<string, unknown>) {
      if (Object.keys(body).some(key => key !== 'version')) throw new PublicError(400, 'Há campos não permitidos nesta operação.');
      const expected = version(body.version);
      await db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        editable(await eventRow(sql, familyId, eventId), expected, true);
        if (!(await people(sql, familyId, eventId)).some(person => person.id === personId)) throw unavailable();
        await requireNoRestrictions(sql, familyId, eventId, personId);
        const [assigned] = await sql.query<{ id: string }>('SELECT dependent_id AS id FROM event_guardians WHERE family_id = ? AND event_id = ? AND guardian_id = ? LIMIT 1', [familyId, eventId, personId]);
        if (assigned) throw conflict('Esta pessoa é responsável por dependentes. Reatribua ou retire essas delegações antes de removê-la.');
        await sql.query('DELETE FROM event_guardians WHERE family_id = ? AND event_id = ? AND dependent_id = ?', [familyId, eventId, personId]);
        await sql.query('DELETE FROM event_people WHERE family_id = ? AND event_id = ? AND id = ?', [familyId, eventId, personId]);
        await changed(sql, actor, familyId, eventId, 'event_person.removed', personId);
      });
    },
    async previewRestrictions(actor: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = restrictionInput(body);
      return db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const event = await eventRow(sql, familyId, eventId);
        editable(event, input.version);
        return { version: event.version, ...planRestrictions(await restrictions(sql, familyId, eventId), input.rules, input.action, await people(sql, familyId, eventId)) };
      });
    },
    async applyRestrictions(actor: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = restrictionInput(body, true);
      await db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const event = await eventRow(sql, familyId, eventId);
        editable(event, input.version);
        const plan = planRestrictions(await restrictions(sql, familyId, eventId), input.rules, input.action, await people(sql, familyId, eventId));
        if (plan.validation.status === 'impossible' && !input.acknowledgeImpossible) throw conflict('Estas regras impedem um sorteio completo entre os confirmados. Revise a prévia e confirme o alerta explicitamente se quiser salvar esta configuração intermediária.');
        for (const rule of plan.removals) await sql.query('DELETE FROM event_restrictions WHERE family_id = ? AND event_id = ? AND giver_id = ? AND recipient_id = ?', [familyId, eventId, rule.giverId, rule.recipientId]);
        for (const rule of plan.additions) await sql.query('INSERT INTO event_restrictions (family_id, event_id, giver_id, recipient_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [familyId, eventId, rule.giverId, rule.recipientId, actor]);
        if (plan.additions.length || plan.removals.length) await changed(sql, actor, familyId, eventId, 'event_restrictions.updated');
      });
    },
    async previewDraw(actor: string, familyId: string, eventId: string, body: Record<string, unknown>) {
      const input = drawInput(body);
      return db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const event = await eventRow(sql, familyId, eventId);
        editable(event, input.version);
        if (await drawSummary(sql, familyId, eventId)) throw conflict('Este evento já possui sorteio. Atualize a tela.');
        return drawReadiness(event, await people(sql, familyId, eventId), await restrictions(sql, familyId, eventId));
      });
    },
    async executeDraw(actor: string, familyId: string, eventId: string, body: Record<string, unknown>, sessionHash: string) {
      const input = drawInput(body, true);
      return db.transaction(async sql => {
        await organizer(sql, actor, familyId);
        const [session] = await sql.query<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3) FOR UPDATE', [sessionHash, actor]);
        if (!session) throw new PublicError(401, 'Sua sessão terminou. Entre novamente antes de sortear.');
        const event = await eventRow(sql, familyId, eventId);
        return executePrivateDraw(sql, actor, familyId, event, input, await people(sql, familyId, eventId), await restrictions(sql, familyId, eventId));
      });
    },
  };
}
function sqlDate(value: string | null) { return value ? value.replace('T', ' ').replace('Z', '') : null; }
export type ManagementService = ReturnType<typeof createManagementService>;
