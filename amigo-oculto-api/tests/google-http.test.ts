import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createApp, googleCookieName, sessionCookieName } from '../src/app.js';
import { GoogleLinkRequired, type GoogleService } from '../src/identity/google.js';
import type { AccessRepository } from '../src/access/repository.js';
import { csrfToken, digest, newSession } from '../src/identity/security.js';

const token = 'a'.repeat(64), browser = 'b'.repeat(64), state = 'c'.repeat(64), origin = 'http://127.0.0.1:5175';
let server: Server, base: string, google: GoogleService;
beforeEach(async () => {
  const access: AccessRepository = { resolveSession: async () => ({ id: 'session-user', displayName: 'Pessoa fictícia', platformAdmin: false }),
    listPlatformFamilies: async () => [], listOrganizerFamilies: async () => [], findOrganizerFamily: async () => null, listFamilyEvents: async () => [] };
  google = { start: vi.fn(async () => ({ browser, url: 'https://accounts.google.com/o/oauth2/v2/auth?fixture=true' })),
    status: vi.fn(async () => ({ linked: true })), complete: vi.fn(async () => ({ status: 'success' as const, session: newSession() })) };
  server = createServer(createApp(access, { google, origin }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
function start(intent: string, headers: Record<string, string> = {}) {
  return fetch(`${base}/auth/google/start`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ intent, userId: 'not-the-actor' }) });
}
it('início exige Origin; vinculação exige sessão e CSRF da conta atual', async () => {
  expect((await start('login', { Origin: 'https://evil.invalid' })).status).toBe(403);
  expect((await start('link')).status).toBe(401);
  expect((await start('link', { Cookie: `${sessionCookieName}=${token}` })).status).toBe(403);
  expect((await start('link', { Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token) })).status).toBe(200);
  expect(google.start).toHaveBeenCalledWith(expect.any(Object), { id: 'session-user', sessionHash: digest(token) });
});
it('cookie de fluxo é HttpOnly/Lax, curto e restrito ao callback', async () => {
  const response = await start('login');
  const cookie = response.headers.get('set-cookie')!;
  expect(cookie).toContain(googleCookieName); expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('SameSite=Lax');
  expect(cookie).toContain('Path=/auth/google/callback'); expect(cookie).toContain('Max-Age=600');
  expect(await response.text()).not.toContain(browser);
});
it('callback não devolve code/erros do provedor e valida cookies duplicados como ausentes', async () => {
  vi.mocked(google.complete).mockRejectedValue(new Error('sensitive-code-and-client-secret-fixture'));
  const response = await fetch(`${base}/auth/google/callback?state=${state}&code=private-code`, { redirect: 'manual', headers: { Cookie: `${googleCookieName}=${browser}; ${googleCookieName}=${browser}` } });
  expect(response.status).toBe(303); expect(response.headers.get('location')).toBe(`${origin}/#google=failed`);
  expect(google.complete).toHaveBeenCalledWith(state, null, 'private-code', null);
  expect(await response.text()).not.toContain('private-code');
});
it('conta sem vínculo não é autenticada apenas pela coincidência de e-mail', async () => {
  vi.mocked(google.complete).mockRejectedValue(new GoogleLinkRequired());
  const response = await fetch(`${base}/auth/google/callback?state=${state}&code=fixture`, { redirect: 'manual', headers: { Cookie: `${googleCookieName}=${browser}` } });
  expect(response.headers.get('location')).toBe(`${origin}/#google=link-required`);
  expect(response.headers.getSetCookie().some(cookie => cookie.startsWith(`${sessionCookieName}=`))).toBe(false);
});
it('estado do vínculo usa somente o usuário autenticado e não revela subject', async () => {
  const response = await fetch(`${base}/api/v2/me/google?userId=other`, { headers: { Cookie: `${sessionCookieName}=${token}` } });
  expect(await response.json()).toEqual({ linked: true }); expect(google.status).toHaveBeenCalledWith('session-user');
});
it('a aplicação normal nunca expõe o simulador de provedor dos testes', async () => {
  expect((await fetch(`${base}/auth/google/test-provider`)).status).toBe(404);
});
