// Local disposable schema only; no .env, real people, persistent draws or pair logs.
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
import { createResultsService } from '../src/results/service.js';
import { csrfToken, digest, PublicError } from '../src/identity/security.js';

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local only.');
  const schema = `amigo_oculto_v2_test_results_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined, server: Server | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    phase = 'migrations';
    const connection = await db.acquire(); try { await migrate(connection.sql, schema); await migrate(connection.sql, schema); } finally { connection.release(); }
    phase = 'fictitious accounts';
    const sql = db.sql, password = 'uma frase ficticia para testar resultados';
    const admin = await bootstrapAdmin(db, { name: 'Admin fictício', email: 'admin@example.invalid', password });
    const identity = await createIdentityService(createIdentityRepository(db)), management = createManagementService(db), results = createResultsService(db), access = createAccessRepository(sql);
    const family = await identity.createFamily(admin, { name: 'Família fictícia dos resultados' });
    async function account(email: string, familyId = family.id) {
      const invitation = await identity.inviteOrganizer(admin, familyId, { email });
      const session = await identity.acceptNew({ token: invitation.token, displayName: 'Conta fictícia', password });
      return { ...session, actor: (await access.resolveSession(session.hash))!.id };
    }
    const owner = await account('organizer@example.invalid'), second = await account('second@example.invalid');
    const adminSession = await identity.login({ email: 'admin@example.invalid', password }, null);
    const otherFamily = await identity.createFamily(admin, { name: 'Outra família fictícia' });
    const third = await account('third@example.invalid', otherFamily.id); // No membership in the result family.
    const settings = { name: 'Evento fictício', timezone: 'America/Sao_Paulo', exchangeAt: '', confirmationDeadline: '', currency: 'BRL', giftMin: '', giftMax: '', instructions: '' };
    const person = { name: 'Pessoa fictícia', email: '', kind: 'person', participating: true, confirmation: 'confirmed', ownAccess: true, guardianIds: [], keepInFamily: false };
    phase = 'fictitious roster';
    const event = await management.createEvent(owner.actor, family.id, settings);
    const detail = () => management.detail(owner.actor, family.id, event.id);
    async function add(name: string, extra: Record<string, unknown> = {}) { return (await management.savePerson(owner.actor, family.id, event.id, null, { ...person, name, ...extra, version: (await detail()).event.version })).id; }
    const alice = await add('Ana fictícia'), bob = await add('Beto fictício');
    const guardian = await add('Responsável fora do sorteio', { participating: false, confirmation: 'pending' }), guardian2 = await add('Outro responsável fora do sorteio', { participating: false, confirmation: 'pending' });
    const child = await add('Dependente com acesso próprio', { kind: 'dependent', guardianIds: [guardian, guardian2] });
    const assisted = await add('Dependente sem acesso próprio', { kind: 'dependent', ownAccess: false, guardianIds: [guardian] });
    const declined = await add('Pessoa que recusou', { confirmation: 'declined' });
    const { id: _id, rosterEditable: _editable, ...values } = (await detail()).event;
    await management.updateEvent(owner.actor, family.id, event.id, { ...values, state: 'registration_closed' });
    const drawCommand = { version: (await detail()).event.version, requestId: randomUUID(), confirmation: 'SORTEAR' };
    await management.executeDraw(owner.actor, family.id, event.id, drawCommand, owner.hash);
    const drawn = await detail(), drawId = drawn.drawing!.id;
    const release = { version: drawn.event.version, drawId, confirmation: 'LIBERAR' };
    const command = (participantId = alice, recipientId = participantId, kind = 'self', expectedGeneration: number | null = null, version = drawn.event.version) => ({ participantId, recipientId, kind, expectedGeneration, version, drawId, confirmation: 'AUTORIZAR' });
    const origin = 'http://127.0.0.1:5175';
    let revokeAfterResolve = false;
    server = createServer(createApp({ ...access, async resolveSession(hash) {
      const principal = await access.resolveSession(hash);
      if (revokeAfterResolve && principal) { revokeAfterResolve = false; await sql.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ?', [hash]); }
      return principal;
    } }, { identity, management, results, origin }));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, path = `/api/v2/families/${family.id}/events/${event.id}/results`;
    const post = (suffix: string, body: object, token: string | null = owner.token, headers: Record<string, string> = {}) => fetch(base + suffix, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token) } : {}), ...headers }, body: JSON.stringify(body) });
    const get = (suffix: string, token = owner.token) => fetch(base + suffix, { headers: { Cookie: `${sessionCookieName}=${token}` } });
    const inspect = (token: string) => post('/api/v2/public/results/inspect', { token }, null);
    const reveal = (token: string) => post('/api/v2/public/results/reveal', { token, confirmation: 'REVELAR' }, null);
    const claim = (token: string, session = second.token) => post('/api/v2/my/results/claim', { token, confirmation: 'VINCULAR' }, session);
    const count = async (table: 'result_views' | 'result_grants' | 'result_releases' | 'mail_outbox') => (await sql.query<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`))[0].count;
    const issued = async (input = command()) => { const response = await post(path + '/accesses', input); assert.equal(response.status, 201); return await response.json() as { token: string; grantId: string; generation: number }; };
    phase = 'organizer scope, Origin, CSRF, validation';
    for (const suffix of ['/release', '/accesses']) {
      const input = suffix === '/release' ? release : command();
      assert.equal((await post(path + suffix, input, null)).status, 401);
      assert.equal((await post(path + suffix, input, adminSession.token)).status, 404);
      assert.equal((await post((path + suffix).replace(family.id, otherFamily.id), input)).status, 404);
      assert.equal((await post(path + suffix, input, owner.token, { Origin: 'https://evil.invalid' })).status, 403);
      assert.equal((await post(path + suffix, input, owner.token, { 'X-CSRF-Token': '' })).status, 403);
      assert.equal((await post(path + suffix, input, owner.token, { 'Content-Type': 'text/plain' })).status, 415);
      assert.equal((await post(path + suffix, { ...input, unexpected: true })).status, 400);
      assert.equal((await post(path + suffix, { ...input, confirmation: 'sim' })).status, 400);
      assert.equal((await post(path + suffix, { ...input, version: 1 })).status, 409);
    }
    assert.equal(await count('result_releases'), 0); assert.equal(await count('result_grants'), 0);
    phase = 'explicit eligibility and pre-release denial';
    assert.equal((await post(path + '/accesses', command(guardian))).status, 404);
    assert.equal((await post(path + '/accesses', command(declined))).status, 404);
    assert.equal((await post(path + '/accesses', command(assisted))).status, 409);
    assert.equal((await post(path + '/accesses', command(child, bob, 'guardian'))).status, 409);
    assert.equal((await post(path + '/accesses', command(alice, guardian, 'guardian'))).status, 409);
    await root.query("CREATE TRIGGER ??.grant_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    const failedIssue = await post(path + '/accesses', command()); assert.equal(failedIssue.status, 500); assert.ok(!('token' in await failedIssue.json())); assert.equal(await count('result_grants'), 0);
    await root.query('DROP TRIGGER ??.grant_audit_failure', [schema]);
    const own = await issued(), childOwn = await issued(command(child)), delegated = await issued(command(child, guardian, 'guardian'));
    const delegated2 = await issued(command(child, guardian2, 'guardian')), assistedGrant = await issued(command(assisted, guardian, 'guardian'));
    const stored = (await sql.query<{ token_hash: string }>('SELECT token_hash FROM result_grants WHERE id = ?', [own.grantId]))[0];
    assert.ok(stored.token_hash === digest(own.token) && stored.token_hash !== own.token, 'Only hashes may be persisted.');
    const firstInspect = await inspect(own.token); assert.equal(firstInspect.status, 200);
    const metadata = await firstInspect.json(); assert.equal(metadata.context.released, false); assert.equal(metadata.context.subjectName, 'Ana fictícia');
    assert.ok(!('giftRecipientName' in metadata)); assert.equal(await count('result_views'), 0);
    assert.equal((await reveal(own.token)).status, 409); assert.equal(await count('result_views'), 0);
    assert.equal((await inspect(randomBytes(32).toString('hex'))).status, 404);
    assert.equal((await post('/api/v2/public/results/inspect?token=invalid', { token: own.token }, null)).status, 400);
    assert.equal((await post('/api/v2/public/results/reveal', { token: own.token }, null)).status, 400);
    assert.equal((await post('/api/v2/public/results/reveal', { token: own.token, participantId: bob, confirmation: 'REVELAR' }, null)).status, 400);
    assert.equal((await post('/api/v2/public/results/inspect', { token: own.token }, null, { Origin: '' })).status, 403);
    // Even a malformed cookie does not affect the independent public bearer API.
    assert.equal((await post('/api/v2/public/results/inspect', { token: own.token }, null, { Cookie: 'amigo_v2_session=invalid' })).status, 200);
    assert.equal((await get('/api/v2/my/results')).status, 200); assert.equal((await (await get('/api/v2/my/results')).json()).accesses.length, 0);
    assert.equal((await post(`/api/v2/my/results/${own.grantId}/reveal`, { confirmation: 'REVELAR' })).status, 404);
    await root.query("CREATE TRIGGER ??.claim_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    assert.equal((await claim(own.token)).status, 500); assert.equal((await (await get('/api/v2/my/results', second.token)).json()).accesses.length, 0);
    await root.query('DROP TRIGGER ??.claim_audit_failure', [schema]);
    assert.equal((await claim(own.token)).status, 204); assert.equal((await claim(own.token)).status, 204);
    await sql.query("UPDATE family_memberships SET status = 'revoked' WHERE family_id = ? AND user_id = ?", [family.id, second.actor]); // Explicit result proof is independent of organizer authority.
    assert.equal((await claim(own.token, third.token)).status, 409);
    assert.equal((await claim(own.token, owner.token)).status, 409);
    assert.equal((await post(`/api/v2/my/results/${own.grantId}/reveal`, { confirmation: 'REVELAR' }, second.token)).status, 409);
    assert.equal(await count('result_views'), 0);

    phase = 'atomic release, rollback, concurrency and replay';
    await root.query("CREATE TRIGGER ??.release_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    assert.equal((await post(path + '/release', release)).status, 500); assert.equal(await count('result_releases'), 0); assert.equal((await detail()).event.state, 'drawn');
    await root.query('DROP TRIGGER ??.release_audit_failure', [schema]);
    const releases = await Promise.all([post(path + '/release', release), post(path + '/release', release)]);
    assert.ok(releases.every(response => response.status === 204)); assert.equal(await count('result_releases'), 1);
    assert.equal((await detail()).event.version, release.version + 1); assert.equal((await detail()).drawing!.resultsReleased, true);
    const version = (await detail()).event.version;
    const replay = await management.executeDraw(owner.actor, family.id, event.id, drawCommand, owner.hash); assert.equal(replay.replayed, true); assert.equal(replay.drawing.resultsReleased, true);
    assert.equal((await sql.query<{ count: number }>("SELECT COUNT(*) AS count FROM audit_events WHERE action = 'event.results_released'"))[0].count, 1);
    phase = 'conscious reveal, single-result isolation, views and delegation';
    await root.query("CREATE TRIGGER ??.view_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    const failedReveal = await reveal(own.token); assert.equal(failedReveal.status, 500); assert.ok(!('giftRecipientName' in await failedReveal.json())); assert.equal(await count('result_views'), 0);
    await root.query('DROP TRIGGER ??.view_audit_failure', [schema]);
    const reveals = await Promise.all([reveal(own.token), reveal(own.token)]); assert.ok(reveals.every(response => response.status === 200));
    const ownResult = await reveals[0].json(); assert.deepEqual(ownResult, await reveals[1].json());
    assert.deepEqual(Object.keys(ownResult).sort(), ['context', 'giftRecipientName']);
    const [target] = await sql.query<{ name: string }>(`SELECT d.display_name AS name FROM draw_pairs p JOIN draw_entries d ON d.draw_id = p.draw_id AND d.participant_id = p.recipient_id WHERE p.draw_id = ? AND p.giver_id = ?`, [drawId, alice]);
    assert.ok(ownResult.giftRecipientName === target.name, 'Reveal must match only the authorized giver.');
    assert.equal(await count('result_views'), 1);
    const anonymousView = (await sql.query<{ viewer_user_id: string | null }>('SELECT viewer_user_id FROM result_views WHERE grant_id = ?', [own.grantId]))[0]; assert.equal(anonymousView.viewer_user_id, null);
    const mine = await (await get('/api/v2/my/results', second.token)).json(); assert.equal(mine.accesses.length, 1); assert.equal(mine.accesses[0].id, own.grantId); assert.ok(!('giftRecipientName' in mine.accesses[0]));
    const sessionResult = await post(`/api/v2/my/results/${own.grantId}/reveal`, { confirmation: 'REVELAR' }, second.token); assert.equal(sessionResult.status, 200);
    assert.ok((await sessionResult.json()).giftRecipientName === ownResult.giftRecipientName, 'Session and bearer scope must agree.'); assert.equal(await count('result_views'), 2);
    const childResult = await (await reveal(childOwn.token)).json(), guardianResult = await (await reveal(delegated.token)).json();
    assert.ok(childResult.giftRecipientName === guardianResult.giftRecipientName, 'Delegation must be scoped to the dependent.');
    assert.equal(guardianResult.context.accessRecipientName, 'Responsável fora do sorteio');
    assert.equal((await reveal(assistedGrant.token)).status, 200);
    const administrative = await (await get(path + '/accesses')).json();
    const adminText = JSON.stringify(administrative); assert.ok(!adminText.includes(own.token) && !adminText.includes(stored.token_hash) && !adminText.includes('giftRecipientName'));
    assert.ok(administrative.participants.find((p: { id: string }) => p.id === alice).recipients[0].grant.viewed);
    assert.equal(await count('mail_outbox'), 0);

    phase = 'rotation, concurrent issuance, revocation and independent grants';
    const nextCommand = command(alice, alice, 'self', own.generation, version);
    const rotations = await Promise.all([post(path + '/accesses', nextCommand), post(path + '/accesses', nextCommand)]);
    assert.deepEqual(rotations.map(response => response.status).sort(), [201, 409]);
    const rotated = await rotations.find(response => response.status === 201)!.json();
    assert.equal((await inspect(own.token)).status, 404); assert.equal((await reveal(own.token)).status, 404);
    assert.equal((await post(`/api/v2/my/results/${own.grantId}/reveal`, { confirmation: 'REVELAR' }, second.token)).status, 404);
    assert.equal((await (await get('/api/v2/my/results', second.token)).json()).accesses.length, 0);
    assert.equal((await inspect(rotated.token)).status, 200);
    assert.equal((await claim(rotated.token, third.token)).status, 204);
    const revoke = { version, drawId, generation: delegated.generation, confirmation: 'REVOGAR' };
    assert.equal((await post(path + `/accesses/${delegated.grantId}/revoke`, { ...revoke, generation: 99 })).status, 409);
    await root.query("CREATE TRIGGER ??.revoke_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fixture failure'", [schema, schema]);
    assert.equal((await post(path + `/accesses/${delegated.grantId}/revoke`, revoke)).status, 500); assert.equal((await inspect(delegated.token)).status, 200);
    await root.query('DROP TRIGGER ??.revoke_audit_failure', [schema]);
    assert.equal((await post(path + `/accesses/${delegated.grantId}/revoke`, revoke)).status, 204);
    assert.equal((await post(path + `/accesses/${delegated.grantId}/revoke`, revoke)).status, 204);
    assert.equal((await reveal(delegated.token)).status, 404); assert.equal((await reveal(delegated2.token)).status, 200); assert.equal((await reveal(childOwn.token)).status, 200);
    const racingAccess = await Promise.all([post(path + `/accesses/${delegated2.grantId}/revoke`, { ...revoke, generation: delegated2.generation }), reveal(delegated2.token)]);
    assert.equal(racingAccess[0].status, 204); assert.ok([200, 404].includes(racingAccess[1].status)); assert.equal((await reveal(delegated2.token)).status, 404);
    assert.equal((await post(path + `/accesses/${own.grantId}/revoke`, { ...revoke, generation: rotated.generation })).status, 204);
    assert.equal((await post(`/api/v2/my/results/${own.grantId}/reveal`, { confirmation: 'REVELAR' }, third.token)).status, 404);

    phase = 'expiry, recent-session proof, corruption and suspension';
    const fresh = await issued(command(bob, bob, 'self', null, version));
    await sql.query('UPDATE sessions SET created_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 6 MINUTE) WHERE token_hash = ?', [second.hash]);
    assert.equal((await claim(fresh.token)).status, 403);
    assert.equal((await claim(fresh.token, third.token)).status, 204);
    phase = 'expired bearer and independent account access';
    await sql.query('UPDATE result_grants SET token_expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?', [fresh.grantId]);
    assert.equal((await inspect(fresh.token)).status, 404); assert.equal((await reveal(fresh.token)).status, 404); assert.equal((await claim(fresh.token)).status, 404);
    // Account access survives bearer expiry by policy; rotation/revocation remove it.
    assert.equal((await post(`/api/v2/my/results/${fresh.grantId}/reveal`, { confirmation: 'REVELAR' }, third.token)).status, 200);
    phase = 'suspension';
    await sql.query("UPDATE families SET status = 'suspended' WHERE id = ?", [family.id]);
    assert.equal((await reveal(childOwn.token)).status, 404); assert.equal((await post(`/api/v2/my/results/${fresh.grantId}/reveal`, { confirmation: 'REVELAR' }, third.token)).status, 404);
    assert.equal((await (await get('/api/v2/my/results', third.token)).json()).accesses.length, 0);
    await sql.query("UPDATE families SET status = 'active' WHERE id = ?", [family.id]);
    phase = 'integrity and session revalidation';
    await sql.query("UPDATE event_people SET confirmation = 'pending' WHERE id = ?", [declined]);
    assert.equal((await post(path + '/release', { ...release, version })).status, 409); assert.equal((await reveal(childOwn.token)).status, 409);
    await sql.query("UPDATE event_people SET confirmation = 'declined' WHERE id = ?", [declined]);
    await sql.query('DELETE FROM draw_pairs WHERE draw_id = ? LIMIT 1', [drawId]);
    const viewsBefore = await count('result_views');
    assert.equal((await reveal(childOwn.token)).status, 409); assert.equal((await post(`/api/v2/my/results/${fresh.grantId}/reveal`, { confirmation: 'REVELAR' }, third.token)).status, 409); assert.equal(await count('result_views'), viewsBefore);
    revokeAfterResolve = true;
    assert.equal((await post(path + `/accesses/${fresh.grantId}/revoke`, { ...revoke, generation: fresh.generation })).status, 401);
    phase = 'public rate ceiling';
    let lastStatus = 0;
    for (let i = 0; i < 61; i++) lastStatus = (await inspect(randomBytes(32).toString('hex'))).status;
    assert.equal(lastStatus, 429);
    console.log('Resultados/MySQL: liberação separada e atômica, escopos individuais, responsáveis não participantes, sigilo administrativo, revelação consciente, vínculo explícito, expiração, rotação, revogação, concorrência e integridade aprovados. Apenas fixtures descartáveis; nenhum par ou token impresso.');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (db) await db.close();
    try { if (created && /^amigo_oculto_v2_test_results_[a-f0-9]{16}$/.test(schema)) await root.query('DROP DATABASE ??', [schema]); } finally { await root.end(); }
  }
}
main().catch(error => { const code = error instanceof PublicError ? error.message : error && typeof error.code === 'string' && /^[A-Z_0-9]+$/.test(error.code) ? error.code : error instanceof assert.AssertionError ? 'assertion' : 'erro técnico'; console.error(`Ensaio de resultados falhou na etapa ${phase} (${code}). Apenas fixtures descartáveis foram usadas; nenhum resultado privado foi registrado.`); process.exitCode = 1; });
