// Local MySQL + simulated provider only. No .env, Google requests or real accounts.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createConnection } from 'mysql2/promise';
import { createDatabase } from '../src/db/sql.js';
import { migrate } from '../src/db/migrate.js';
import { bootstrapAdmin } from '../src/identity/bootstrap.js';
import { createIdentityRepository } from '../src/identity/repository.js';
import { createIdentityService } from '../src/identity/service.js';
import { createAccessRepository } from '../src/access/repository.js';
import { createGoogleService, GoogleLinkRequired, type GoogleIntent } from '../src/identity/google.js';
import { digest, newToken } from '../src/identity/security.js';
import { createGoogleFixtureProvider } from './google-fixture-provider.js';

let phase = 'setup';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local tests only.');
  const schema = `amigo_oculto_v2_test_google_${randomBytes(8).toString('hex')}`;
  const credentials = { host: '127.0.0.1', port: 3306, user: process.env.V2_TEST_MYSQL_USER || 'root', password: process.env.V2_TEST_MYSQL_PASSWORD || '' };
  const root = await createConnection(credentials);
  let created = false, db: ReturnType<typeof createDatabase> | undefined;
  try {
    await root.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci', [schema]); created = true;
    db = createDatabase({ ...credentials, database: schema });
    const connection = await db.acquire();
    try { await migrate(connection.sql, schema); } finally { connection.release(); }
    const password = 'uma frase ficticia e exclusiva para teste';
    const ownerId = await bootstrapAdmin(db, { name: 'Titular fictício', email: 'browser-google-desktop@example.invalid', password });
    const identity = await createIdentityService(createIdentityRepository(db)), access = createAccessRepository(db.sql);
    const fixture = createGoogleFixtureProvider('http://127.0.0.1:5175');
    const key = randomBytes(32).toString('hex'), google = createGoogleService(db, fixture.provider, key);
    const family = await identity.createFamily(ownerId, { name: 'Família OAuth fictícia' });
    let ownerSession = await identity.login({ email: 'browser-google-desktop@example.invalid', password }, null);
    const actor = () => ({ id: ownerId, sessionHash: ownerSession.hash });
    async function flow(intent: GoogleIntent, invitationToken?: string, owner: { id: string; sessionHash: string } | null = intent === 'link' ? actor() : null) {
      const result = await google.start({ intent, invitationToken, userId: 'ignored-client-value' }, owner);
      return { ...result, state: new URL(result.url).searchParams.get('state')! };
    }
    async function complete(request: Awaited<ReturnType<typeof flow>>, account: string, session: string | null = null) {
      const url = new URL(fixture.authorize(request.state, account));
      return google.complete(request.state, request.browser, url.searchParams.get('code'), session);
    }
    const userCount = async () => (await db!.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM users'))[0].count;

    phase = 'state, cookie, replay and no implicit merge';
    const request = await flow('login'), verifications = fixture.stats.verifications;
    await assert.rejects(google.complete(request.state, newToken(), 'unused', null));
    await assert.rejects(google.complete(newToken(), request.browser, 'unused', null));
    assert.equal(fixture.stats.verifications, verifications);
    await assert.rejects(complete(request, 'existing-desktop'), GoogleLinkRequired);
    assert.equal(await userCount(), 1); assert.equal((await google.status(ownerId)).linked, false);
    const beforeReplay = fixture.stats.verifications;
    await assert.rejects(google.complete(request.state, request.browser, 'unused', null));
    assert.equal(fixture.stats.verifications, beforeReplay);
    const expired = await flow('login');
    await db.sql.query('UPDATE google_oauth_attempts SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE state_hash = ?', [digest(expired.state)]);
    await assert.rejects(google.complete(expired.state, expired.browser, 'unused', null));
    const cancelled = await flow('login');
    await assert.rejects(google.complete(cancelled.state, cancelled.browser, undefined, null));
    const [{ encrypted_context, state_hash }] = await db.sql.query<{ encrypted_context: string; state_hash: string }>('SELECT encrypted_context, state_hash FROM google_oauth_attempts WHERE state_hash = ?', [digest(cancelled.state)]);
    assert.equal(state_hash, digest(cancelled.state)); assert.ok(encrypted_context.startsWith('v1:'));
    assert.ok(!encrypted_context.includes(cancelled.browser));

    phase = 'swapped proof and session binding';
    const first = await flow('login'), second = await flow('login');
    const foreignCode = new URL(fixture.authorize(first.state, 'existing-desktop')).searchParams.get('code');
    await assert.rejects(google.complete(second.state, second.browser, foreignCode, null));
    await assert.rejects(google.start({ intent: 'link', userId: ownerId }, null));
    const changedCookie = await flow('link');
    const beforeChangedCookie = fixture.stats.verifications;
    await assert.rejects(complete(changedCookie, 'existing-desktop', digest(newToken())));
    assert.equal(fixture.stats.verifications, beforeChangedCookie);
    const loggedOut = await flow('link');
    await identity.logout(ownerId, ownerSession.hash);
    await assert.rejects(complete(loggedOut, 'existing-desktop', ownerSession.hash));
    assert.equal((await google.status(ownerId)).linked, false);
    ownerSession = await identity.login({ email: 'browser-google-desktop@example.invalid', password }, null);
    await db.sql.query('UPDATE sessions SET created_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 6 MINUTE) WHERE token_hash = ?', [ownerSession.hash]);
    await assert.rejects(flow('link'), /cinco minutos/);
    ownerSession = await identity.login({ email: 'browser-google-desktop@example.invalid', password }, ownerSession.hash);

    phase = 'explicit linking and later login';
    const linked = await complete(await flow('link'), 'existing-desktop', ownerSession.hash);
    assert.equal(linked.status, 'linked'); assert.equal(linked.session, null);
    assert.ok(await access.resolveSession(ownerSession.hash));
    const signedIn = await complete(await flow('login'), 'existing-desktop');
    assert.ok(signedIn.session);
    assert.equal((await access.resolveSession(signedIn.session.hash))!.id, ownerId);
    assert.equal((await access.resolveSession(signedIn.session.hash))!.platformAdmin, true);
    assert.deepEqual(await access.listOrganizerFamilies(ownerId), []);

    phase = 'identity conflicts and account preservation';
    const otherInvite = await identity.inviteOrganizer(ownerId, family.id, { email: 'browser-google-mobile@example.invalid' });
    const otherSession = await identity.acceptNew({ token: otherInvite.token, displayName: 'Outra pessoa fictícia', password });
    const otherUser = (await access.resolveSession(otherSession.hash))!;
    await assert.rejects(complete(await flow('link', undefined, { id: otherUser.id, sessionHash: otherSession.hash }), 'existing-desktop', otherSession.hash));
    await assert.rejects(complete(await flow('link'), 'existing-mobile', ownerSession.hash));
    assert.equal((await google.status(ownerId)).linked, true); assert.equal((await google.status(otherUser.id)).linked, false);
    assert.equal((await db.sql.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [otherUser.id]))[0].email, 'browser-google-mobile@example.invalid');
    const localExistingInvite = await identity.inviteOrganizer(ownerId, family.id, { email: 'browser-google-mobile@example.invalid' });
    await assert.rejects(complete(await flow('invitation', localExistingInvite.token), 'existing-mobile'), GoogleLinkRequired);
    assert.equal((await db.sql.query<{ accepted_at: string | null }>('SELECT accepted_at FROM organizer_invitations WHERE token_hash = ?', [digest(localExistingInvite.token)]))[0].accepted_at, null);
    assert.equal((await db.sql.query<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', [otherUser.id]))[0].display_name, 'Outra pessoa fictícia');
    await assert.rejects(complete(await flow('login'), 'unknown'), GoogleLinkRequired);

    phase = 'invitation, rollback and constrained signup';
    const invite = await identity.inviteOrganizer(ownerId, family.id, { email: 'browser-google-new-desktop@example.invalid' });
    const beforeSignup = await userCount();
    await assert.rejects(complete(await flow('invitation', invite.token), 'unknown'));
    assert.equal(await userCount(), beforeSignup);
    await root.query("CREATE TRIGGER ??.google_audit_failure BEFORE INSERT ON ??.audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected fixture failure'", [schema, schema]);
    await assert.rejects(complete(await flow('invitation', invite.token), 'new-desktop'));
    assert.equal(await userCount(), beforeSignup);
    const [{ accepted_at }] = await db.sql.query<{ accepted_at: string | null }>('SELECT accepted_at FROM organizer_invitations WHERE token_hash = ?', [digest(invite.token)]);
    assert.equal(accepted_at, null);
    await root.query('DROP TRIGGER ??.google_audit_failure', [schema]);
    const newUser = await complete(await flow('invitation', invite.token), 'new-desktop');
    assert.ok(newUser.session);
    const newPrincipal = (await access.resolveSession(newUser.session.hash))!;
    assert.equal(newPrincipal.platformAdmin, false);
    assert.deepEqual((await access.listOrganizerFamilies(newPrincipal.id)).map(item => item.id), [family.id]);
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM password_credentials WHERE user_id = ?', [newPrincipal.id]))[0].count, 0);
    await assert.rejects(flow('invitation', invite.token));

    phase = 'concurrent acceptance and suspended context';
    const nextFamily = await identity.createFamily(ownerId, { name: 'Outro contexto OAuth fictício' });
    const concurrentInvite = await identity.inviteOrganizer(ownerId, nextFamily.id, { email: 'browser-google-new-mobile@example.invalid' });
    const left = await flow('invitation', concurrentInvite.token), right = await flow('invitation', concurrentInvite.token);
    const results = await Promise.allSettled([complete(left, 'new-mobile'), complete(right, 'new-mobile')]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await db.sql.query<{ count: number }>('SELECT COUNT(*) AS count FROM users WHERE email = ?', ['browser-google-new-mobile@example.invalid']))[0].count, 1);
    const suspendedInvite = await identity.inviteOrganizer(ownerId, nextFamily.id, { email: 'browser-google-new-desktop@example.invalid' });
    const suspendedFlow = await flow('invitation', suspendedInvite.token);
    await db.sql.query("UPDATE families SET status = 'suspended' WHERE id = ?", [nextFamily.id]);
    await assert.rejects(complete(suspendedFlow, 'new-desktop'));
    const suspendedAccount = await flow('login');
    await db.sql.query("UPDATE users SET status = 'suspended' WHERE id = ?", [newPrincipal.id]);
    await assert.rejects(complete(suspendedAccount, 'new-desktop'));
    console.log('Google simulado/MySQL: state/cookie/PKCE-context, replay, sessão revogada, vínculo explícito, conflitos, convite, rollback, concorrência e suspensão aprovados. Nenhuma chamada ao Google.');
  } finally {
    if (db) await db.close();
    try { if (created) await root.query('DROP DATABASE ??', [schema]); }
    finally { await root.end(); }
  }
}
main().catch(() => { console.error(`Ensaio Google local falhou na etapa ${phase}. Nenhuma credencial real ou serviço remoto foi usado.`); process.exitCode = 1; });
