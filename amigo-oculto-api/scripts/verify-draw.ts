// Real draw in a disposable local schema, fictitious people only. Never loads
// .env, reads persistent identities, invokes V1 or prints private assignments.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createConnection } from 'mysql2/promise';
import { createApp, sessionCookieName } from '../src/app.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createDatabase } from '../src/db/sql.js';
import { migrate } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createIdentityService } from '../src/identity/service.js';
import { createManagementService } from '../src/management/service.js';
import { csrfToken } from '../src/identity/security.js';
import { assertCompleteMatching, type Pair } from '../src/draw/matching.js';

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local only.');
  const schema = `amigo_oculto_v2_test_draw_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined, server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    const conn = await db.acquire(); try { await migrate(conn.sql, schema); await migrate(conn.sql, schema); } finally { conn.release(); }
    const sql = db.sql, password = 'uma frase ficticia para testar sorteio';
    const admin = await bootstrapAdmin(db, { name: 'Admin fictício', email: 'admin@example.invalid', password });
    const identity = await createIdentityService(createIdentityRepository(db)), management = createManagementService(db), access = createAccessRepository(sql);
    const family = await identity.createFamily(admin, { name: 'Família fictícia do sorteio' }), foreignFamily = await identity.createFamily(admin, { name: 'Outra família fictícia' });
    const invite = await identity.inviteOrganizer(admin, family.id, { email: 'organizer@example.invalid' });
    const session = await identity.acceptNew({ token: invite.token, displayName: 'Organizador fictício', password });
    const actor = (await access.resolveSession(session.hash))!.id, adminSession = await identity.login({ email: 'admin@example.invalid', password }, null);
    const secondInvite = await identity.inviteOrganizer(admin, family.id, { email: 'second@example.invalid' });
    const secondSession = await identity.acceptNew({ token: secondInvite.token, displayName: 'Segundo organizador fictício', password });
    const settings = { name: 'Evento fictício', timezone: 'America/Sao_Paulo', exchangeAt: '', confirmationDeadline: '', currency: 'BRL', giftMin: '', giftMax: '', instructions: '' };
    const person = { name: 'Pessoa fictícia', email: '', kind: 'person', participating: true, confirmation: 'confirmed', ownAccess: true, guardianIds: [], keepInFamily: false };
    const { keepInFamily: _keep, ...personEdit } = person;
    async function fixture(name: string, extras = false) {
      const event = await management.createEvent(actor, family.id, { ...settings, name });
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) ids.push((await management.savePerson(actor, family.id, event.id, null, { ...person, name: `Pessoa ${i}`, version: (await management.detail(actor, family.id, event.id)).event.version })).id);
      if (extras) {
        await management.savePerson(actor, family.id, event.id, null, { ...person, confirmation: 'declined', name: 'Pessoa que recusou', version: (await management.detail(actor, family.id, event.id)).event.version });
        await management.savePerson(actor, family.id, event.id, null, { ...person, participating: false, confirmation: 'pending', name: 'Responsável fora do sorteio', version: (await management.detail(actor, family.id, event.id)).event.version });
      }
      return { id: event.id, ids };
    }
    const detail = (id: string) => management.detail(actor, family.id, id);
    async function close(id: string) { const { id: _id, rosterEditable: _editable, ...values } = (await detail(id)).event; await management.updateEvent(actor, family.id, id, { ...values, state: 'registration_closed' }); }
    const origin = 'http://127.0.0.1:5175';
    let revokeAfterResolve = false;
    server = createServer(createApp({ ...access, async resolveSession(hash) {
      const principal = await access.resolveSession(hash);
      // Deterministic test of revocation after HTTP resolved the session but
      // before the draw transaction rechecks it. Real sessions/MySQL throughout.
      if (revokeAfterResolve && principal) { revokeAfterResolve = false; await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [hash]); }
      return principal;
    } }, { identity, management, origin }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, path = (id: string) => `/api/v2/families/${family.id}/events/${id}`;
    const post = (suffix: string, body: object, token = session.token, headers: Record<string, string> = {}) => fetch(base + suffix, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token), ...headers }, body: JSON.stringify(body) });
    const get = (suffix: string, token = session.token) => fetch(base + suffix, { headers: { Cookie: `${sessionCookieName}=${token}` } });
    const command = async (id: string) => ({ version: (await detail(id)).event.version, requestId: randomUUID(), confirmation: 'SORTEAR' });
    async function noDraw(id: string) {
      assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM event_draws WHERE event_id = ?', [id]))[0].count, 0);
      assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM draw_entries WHERE event_id = ?', [id]))[0].count, 0);
      assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM draw_pairs WHERE event_id = ?', [id]))[0].count, 0);
    }
    phase = 'authorization, read-only preview and readiness';
    const event = await fixture('Sorteio principal fictício', true), other = await fixture('Outro evento fictício');
    const input = await command(event.id);
    assert.equal((await get(path(event.id) + '/draw')).status, 404);
    const preview = await post(path(event.id) + '/draw/preview', { version: input.version });
    assert.equal(preview.status, 200); assert.equal((await preview.json()).ready, false);
    await noDraw(event.id); assert.equal((await detail(event.id)).event.version, input.version);
    assert.equal((await post(path(event.id) + '/draw', input)).status, 409); // Rascunho.
    assert.equal((await post(path(event.id) + '/draw', input, adminSession.token)).status, 404);
    assert.equal((await post(path(event.id).replace(family.id, foreignFamily.id) + '/draw', input)).status, 404);
    assert.equal((await post(path(event.id) + '/draw', input, session.token, { Origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await post(path(event.id) + '/draw', input, session.token, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await post(path(event.id) + '/draw', { ...input, confirmation: 'sortear' })).status, 400);
    assert.equal((await post(path(event.id) + '/draw', { ...input, pairs: [] })).status, 400);
    const pending = await management.savePerson(actor, family.id, event.id, null, { ...person, confirmation: 'pending', version: (await detail(event.id)).event.version });
    await close(event.id);
    assert.equal((await post(path(event.id) + '/draw', await command(event.id))).status, 409);
    await noDraw(event.id);
    // Reopen explicitly to resolve pending, then close again.
    const { id: _id, rosterEditable: _editable, ...values } = (await detail(event.id)).event;
    await management.updateEvent(actor, family.id, event.id, { ...values, state: 'registration_open' });
    await management.savePerson(actor, family.id, event.id, pending.id, { ...personEdit, confirmation: 'declined', version: (await detail(event.id)).event.version });
    await close(event.id);
    // Add a directional restriction after closing the roster.
    await management.applyRestrictions(actor, family.id, event.id, { version: (await detail(event.id)).event.version, action: 'add', template: 'custom', giverId: event.ids[0], recipientId: event.ids[1], reciprocal: false, acknowledgeImpossible: false });
    const ready = await management.previewDraw(actor, family.id, event.id, { version: (await detail(event.id)).event.version });
    assert.equal(ready.ready, true); assert.equal(ready.confirmed.length, 4); assert.equal(ready.declined.length, 2); assert.equal(ready.nonParticipants.length, 1);
    assert.ok(!('pairs' in ready));

    phase = 'stale review, session revalidation and rollback';
    assert.equal((await post(path(event.id) + '/draw', input)).status, 409);
    await assert.rejects(management.executeDraw(actor, family.id, event.id, await command(event.id), randomBytes(32).toString('hex')), /sessão terminou/);
    const current = await command(event.id), before = await detail(event.id);
    await root.query("CREATE TRIGGER ??.draw_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected fixture failure'", [schema, schema]);
    assert.equal((await post(path(event.id) + '/draw', current)).status, 500);
    await noDraw(event.id); assert.deepEqual(await detail(event.id), before);
    await root.query('DROP TRIGGER ??.draw_audit_failure', [schema]);
    await root.query("CREATE TRIGGER ??.draw_pair_failure BEFORE INSERT ON ??.draw_pairs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected fixture failure'", [schema, schema]);
    assert.equal((await post(path(event.id) + '/draw', current)).status, 500);
    await noDraw(event.id); assert.deepEqual(await detail(event.id), before);
    await root.query('DROP TRIGGER ??.draw_pair_failure', [schema]);

    phase = 'atomic draw, concurrency, idempotency and privacy';
    const results = await Promise.all([post(path(event.id) + '/draw', current), post(path(event.id) + '/draw', current)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 201]);
    const responseBodies = await Promise.all(results.map(r => r.json())); assert.deepEqual(responseBodies[0], responseBodies[1]);
    const drawing = responseBodies[0].drawing;
    assert.deepEqual(Object.keys(drawing).sort(), ['id', 'sourceVersion', 'participantCount', 'ruleCount', 'declinedCount', 'createdAt', 'resultsReleased'].sort());
    assert.equal(drawing.participantCount, 4); assert.equal(drawing.resultsReleased, false);
    const internal = await sql.query<Pair>('SELECT giver_id AS giverId, recipient_id AS recipientId FROM draw_pairs WHERE draw_id = ?', [drawing.id]);
    assertCompleteMatching(event.ids, [{ giverId: event.ids[0], recipientId: event.ids[1] }], internal); // Never printed.
    assert.equal((await detail(event.id)).event.state, 'drawn'); assert.equal((await detail(event.id)).event.version, current.version + 1);
    assert.equal((await detail(other.id)).drawing, null);
    const audit = await sql.query<{ action: string }>("SELECT action FROM audit_events WHERE action = 'event.drawn' AND target_id = ?", [drawing.id]); assert.equal(audit.length, 1);
    assert.equal((await post(path(event.id) + '/draw', { ...current, requestId: randomUUID() })).status, 409);
    assert.equal((await post(path(event.id) + '/draw', current, secondSession.token)).status, 409);
    const httpDetail = await (await get(path(event.id))).json(); assert.equal(httpDetail.drawing.id, drawing.id);
    for (const key of ['pairs', 'assignments', 'requestId', 'recipients', 'recipientId']) assert.ok(!(key in httpDetail) && !(key in drawing));
    assert.equal((await get(path(event.id) + '/results')).status, 404);
    assert.equal((await post(path(event.id) + '/release', {})).status, 404);
    assert.equal((await get(path(event.id) + '/draw-pairs')).status, 404);
    assert.equal((await post(path(event.id) + '/draw/reset', {})).status, 404);
    assert.equal((await sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM mail_outbox'))[0].count, 0);
    await assert.rejects(management.removePerson(actor, family.id, event.id, event.ids[0], { version: (await detail(event.id)).event.version }));
    await assert.rejects(management.applyRestrictions(actor, family.id, event.id, { version: (await detail(event.id)).event.version, action: 'remove', template: 'custom', giverId: event.ids[0], recipientId: event.ids[1], reciprocal: false, acknowledgeImpossible: false }));

    phase = 'database constraints and impossible graph';
    await assert.rejects(sql.query('INSERT INTO draw_pairs VALUES (?, ?, ?, ?, ?)', [family.id, event.id, drawing.id, event.ids[0], event.ids[0]]));
    await assert.rejects(sql.query('INSERT INTO draw_pairs VALUES (?, ?, ?, ?, ?)', [family.id, other.id, drawing.id, other.ids[0], other.ids[1]]));
    const bad = await fixture('Impossível fictício');
    await management.applyRestrictions(actor, family.id, bad.id, { version: (await detail(bad.id)).event.version, action: 'add', template: 'household', memberIds: bad.ids, acknowledgeImpossible: true });
    await close(bad.id); assert.equal((await post(path(bad.id) + '/draw', await command(bad.id))).status, 409); await noDraw(bad.id);
    const race = await fixture('Concorrência fictícia'); await close(race.id);
    const raceInput = await command(race.id);
    const rivalInput = { ...raceInput, requestId: randomUUID() };
    const racing = await Promise.all([post(path(race.id) + '/draw', raceInput), post(path(race.id) + '/draw', rivalInput)]);
    assert.deepEqual(racing.map(r => r.status).sort(), [201, 409]);
    const winner = racing[0].status === 201 ? raceInput : rivalInput;
    const raceDrawing = (await detail(race.id)).drawing!;
    await sql.query('DELETE FROM draw_pairs WHERE draw_id = ? LIMIT 1', [raceDrawing.id]); // Inject corruption in this disposable fixture only.
    assert.equal((await post(path(race.id) + '/draw', winner)).status, 409);
    assert.equal((await get(path(race.id))).status, 409); // Never certify a partial stored result.

    phase = 'revocation and suspension';
    const undrawn = await fixture('Revogação fictícia'); await close(undrawn.id); const undrawnInput = await command(undrawn.id);
    await sql.query("UPDATE family_memberships SET status = 'revoked' WHERE family_id = ? AND user_id = ?", [family.id, actor]);
    assert.equal((await post(path(undrawn.id) + '/draw', undrawnInput)).status, 404);
    await sql.query("UPDATE family_memberships SET status = 'active' WHERE family_id = ? AND user_id = ?", [family.id, actor]);
    await sql.query("UPDATE families SET status = 'suspended' WHERE id = ?", [family.id]);
    await assert.rejects(management.executeDraw(actor, family.id, undrawn.id, undrawnInput, session.hash));
    await sql.query("UPDATE families SET status = 'active' WHERE id = ?", [family.id]);
    revokeAfterResolve = true;
    assert.equal((await post(path(undrawn.id) + '/draw', undrawnInput)).status, 401);
    assert.equal((await post(path(undrawn.id) + '/draw', undrawnInput)).status, 401);
    await noDraw(undrawn.id);
    console.log('Sorteio/MySQL: prévia sem escrita, sessão/Origin/CSRF/papel local, inscritos confirmados, restrições, rollback total, concorrência, idempotência e sigilo aprovados. Somente eventos fictícios; nenhum par foi impresso ou liberado.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (db) await db.close();
    try { if (created) await root.query('DROP DATABASE ??', [schema]); } finally { await root.end(); }
  }
}
main().catch(error => { console.error(`Ensaio de sorteio falhou na etapa ${phase} (${error instanceof assert.AssertionError ? error.message : 'erro técnico'}). Apenas fixtures locais foram usadas; nenhum resultado privado foi registrado.`); process.exitCode = 1; });
