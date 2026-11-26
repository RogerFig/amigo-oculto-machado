// Disposable MySQL/HTTP fixture only. No .env, persistent identities or V1 API.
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

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local only.');
  const schema = `amigo_oculto_v2_test_restrictions_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined, server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    const conn = await db.acquire(); try { await migrate(conn.sql, schema); await migrate(conn.sql, schema); } finally { conn.release(); }
    const sql = db.sql, password = 'uma frase ficticia para testar restricoes';
    const admin = await bootstrapAdmin(db, { name: 'Admin fictício', email: 'admin@example.invalid', password });
    const identity = await createIdentityService(createIdentityRepository(db)), management = createManagementService(db), access = createAccessRepository(sql);
    const family = await identity.createFamily(admin, { name: 'Família fictícia de regras' }), otherFamily = await identity.createFamily(admin, { name: 'Outra família fictícia' });
    const invite = await identity.inviteOrganizer(admin, family.id, { email: 'organizer@example.invalid' });
    const session = await identity.acceptNew({ token: invite.token, displayName: 'Organizador fictício', password });
    const actor = (await access.resolveSession(session.hash))!.id, adminSession = await identity.login({ email: 'admin@example.invalid', password }, null);
    const settings = { name: 'Evento fictício', timezone: 'America/Sao_Paulo', exchangeAt: '', confirmationDeadline: '', currency: 'BRL', giftMin: '', giftMax: '', instructions: '' };
    const event = await management.createEvent(actor, family.id, settings), otherEvent = await management.createEvent(actor, family.id, { ...settings, name: 'Outra edição' });
    const detail = () => management.detail(actor, family.id, event.id);
    const ids: string[] = [];
    const person = { name: 'Pessoa fictícia', email: '', kind: 'person', participating: true, confirmation: 'confirmed', ownAccess: true, guardianIds: [], keepInFamily: false };
    for (let i = 0; i < 8; i++) ids.push((await management.savePerson(actor, family.id, event.id, null, { ...person, name: `Pessoa ${i}`, confirmation: i === 6 ? 'pending' : i === 7 ? 'declined' : 'confirmed', version: (await detail()).event.version })).id);
    const guardian = (await management.savePerson(actor, family.id, event.id, null, { ...person, participating: false, confirmation: 'pending', version: (await detail()).event.version })).id;
    const foreign = (await management.savePerson(actor, family.id, otherEvent.id, null, { ...person, version: (await management.detail(actor, family.id, otherEvent.id)).event.version })).id;
    const origin = 'http://127.0.0.1:5175';
    server = createServer(createApp(access, { identity, management, origin }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, path = `/api/v2/families/${family.id}/events/${event.id}/restrictions`;
    const post = (suffix: string, body: object, token = session.token, headers: Record<string, string> = {}) => fetch(base + suffix, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token), ...headers }, body: JSON.stringify(body) });
    const change = async (overrides: object = {}) => ({ version: (await detail()).event.version, action: 'add', template: 'custom', giverId: ids[0], recipientId: ids[1], reciprocal: false, ...overrides });
    const apply = async (input: object, ack = false) => post(`${path}/apply`, { ...input, acknowledgeImpossible: ack });
    const countAudit = async () => (await sql.query<{ count: number }>("SELECT COUNT(*) AS count FROM audit_events WHERE action = 'event_restrictions.updated'"))[0].count;

    phase = 'authorization and composite foreign keys';
    assert.equal((await apply(await change())).status, 204);
    assert.equal((await post(`${path}/preview`, await change(), adminSession.token)).status, 404);
    assert.equal((await post(`${path}/preview`, await change(), session.token, { Origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await post(`${path}/apply`, { ...await change(), acknowledgeImpossible: false }, session.token, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await post(`${path}/preview`, await change(), randomBytes(32).toString('hex'))).status, 401);
    assert.equal((await post(path.replace(family.id, otherFamily.id) + '/preview', await change())).status, 404);
    for (const recipientId of [foreign, guardian]) assert.equal((await post(`${path}/preview`, await change({ recipientId }))).status, 409);
    assert.equal((await post(`${path}/preview`, await change({ recipientId: ids[0] }))).status, 400);
    await assert.rejects(sql.query('INSERT INTO event_restrictions VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [family.id, event.id, ids[0], foreign, actor]));
    await assert.rejects(sql.query('INSERT INTO event_restrictions VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [otherFamily.id, event.id, ids[0], ids[2], actor]));
    await assert.rejects(sql.query('INSERT INTO event_restrictions VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))', [family.id, event.id, ids[0], ids[0], actor]));

    phase = 'preview, templates and no-op';
    const before = await detail(), auditBefore = await countAudit();
    const couple = { version: before.event.version, action: 'add', template: 'couple', memberIds: ids.slice(0, 2) };
    const response = await post(`${path}/preview`, couple); assert.equal(response.status, 200);
    const preview = await response.json(); assert.equal(preview.additions.length, 1); assert.equal(preview.unchanged, 1);
    assert.deepEqual(Object.keys(preview).sort(), ['version', 'additions', 'removals', 'unchanged', 'validation'].sort());
    assert.equal((await detail()).event.version, before.event.version); assert.equal(await countAudit(), auditBefore);
    assert.equal((await apply(couple)).status, 204);
    const savedVersion = (await detail()).event.version;
    assert.equal((await apply({ ...couple, version: savedVersion })).status, 204); assert.equal((await detail()).event.version, savedVersion);
    const household = { version: savedVersion, action: 'add', template: 'household', memberIds: ids.slice(0, 3) };
    assert.equal((await apply(household)).status, 204);
    assert.equal((await detail()).restrictions.length, 6); assert.equal((await detail()).validation.status, 'possible');
    assert.equal((await management.detail(actor, family.id, otherEvent.id)).restrictions.length, 0);
    const exact = await change({ action: 'remove' }); assert.equal((await apply(exact)).status, 204);
    assert.ok((await detail()).restrictions.some(rule => rule.giverId === ids[1] && rule.recipientId === ids[0]));
    const reciprocal = await change({ action: 'remove', reciprocal: true }); assert.equal((await apply(reciprocal)).status, 204);
    assert.ok(!(await detail()).restrictions.some(rule => rule.giverId === ids[1] && rule.recipientId === ids[0]));

    phase = 'stale versions, audit rollback and concurrent writes';
    assert.equal((await apply(exact)).status, 409);
    assert.equal((await post(`${path}/preview`, exact)).status, 409);
    const current = await change({ giverId: ids[3], recipientId: ids[4] });
    const concurrent = await Promise.all([apply(current), apply(current)]); assert.deepEqual(concurrent.map(r => r.status).sort(), [204, 409]);
    const beforeFailure = await detail();
    await root.query("CREATE TRIGGER ??.restriction_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected fixture failure'", [schema, schema]);
    assert.equal((await apply(await change({ giverId: ids[4], recipientId: ids[5], reciprocal: true }))).status, 500);
    assert.deepEqual(await detail(), beforeFailure);
    const remove = await change({ action: 'remove', giverId: ids[3], recipientId: ids[4] });
    assert.equal((await apply(remove)).status, 500); assert.deepEqual(await detail(), beforeFailure);
    await root.query('DROP TRIGGER ??.restriction_audit_failure', [schema]);

    phase = 'impossible configurations and confirmation scope';
    const all = { version: (await detail()).event.version, action: 'add', template: 'household', memberIds: ids.slice(0, 6) };
    const impossible = await (await post(`${path}/preview`, all)).json(); assert.equal(impossible.validation.status, 'impossible');
    assert.equal((await apply(all)).status, 409); assert.equal((await detail()).event.version, all.version);
    assert.equal((await apply(all, true)).status, 204); assert.equal((await detail()).restrictions.length, 30);
    assert.equal((await detail()).validation.confirmedCount, 6); assert.equal((await detail()).validation.pendingCount, 1);
    assert.equal((await apply(await change({ recipientId: ids[6] }), true)).status, 204);
    assert.equal((await detail()).validation.inactiveRuleCount, 1);
    const { id: _id, familyPersonId: _saved, ...personValues } = (await detail()).people.find(p => p.id === ids[0])!;
    await assert.rejects(management.savePerson(actor, family.id, event.id, ids[0], { ...personValues, participating: false, confirmation: 'pending', version: (await detail()).event.version }), /Retire as restrições/);
    await assert.rejects(management.removePerson(actor, family.id, event.id, ids[0], { version: (await detail()).event.version }), /Retire as restrições/);
    await management.savePerson(actor, family.id, event.id, ids[0], { ...personValues, confirmation: 'declined', version: (await detail()).event.version });
    assert.equal((await detail()).restrictions.length, 31); assert.ok((await detail()).validation.inactiveRuleCount > 1);
    await sql.query("UPDATE events SET state = 'registration_closed', confirmation_deadline = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 DAY) WHERE id = ?", [event.id]);
    assert.equal((await post(`${path}/preview`, await change())).status, 200); // Closed roster does not freeze pre-draw rules.
    await sql.query("UPDATE events SET state = 'drawn' WHERE id = ?", [event.id]);
    assert.equal((await post(`${path}/preview`, await change())).status, 409);
    assert.equal((await apply(await change(), true)).status, 409);

    phase = 'suspension and revocation';
    await sql.query("UPDATE family_memberships SET status = 'revoked' WHERE family_id = ? AND user_id = ?", [family.id, actor]);
    assert.equal((await post(`${path}/preview`, current)).status, 404);
    await assert.rejects(management.previewRestrictions(actor, family.id, event.id, { ...current, version: 1 }));
    await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [session.hash]);
    assert.equal((await post(`${path}/preview`, current)).status, 401);
    console.log('Restrições/MySQL: autorização, FKs, prévia sem escrita, modelos/direções, deduplicação, revisão, rollback atômico, confirmação de impossibilidade, escopo de confirmados e bloqueio pós-sorteio aprovados. Nenhum par sorteado.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (db) await db.close();
    try { if (created) await root.query('DROP DATABASE ??', [schema]); } finally { await root.end(); }
  }
}
main().catch(error => { console.error(`Ensaio de restrições falhou na etapa ${phase} (${error instanceof assert.AssertionError ? error.message : 'erro técnico'}). Apenas fixtures locais foram usadas.`); process.exitCode = 1; });
