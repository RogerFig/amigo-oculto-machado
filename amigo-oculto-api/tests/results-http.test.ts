import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, sessionCookieName } from '../src/app.js';
import type { AccessRepository } from '../src/access/repository.js';
import type { ResultsService } from '../src/results/service.js';
import { csrfToken, digest, PublicError } from '../src/identity/security.js';

const token = 'a'.repeat(64), origin = 'http://127.0.0.1:5175', family = '11111111-1111-4111-8111-111111111111', event = '22222222-2222-4222-8222-222222222222';
let server: Server, base: string, results: ResultsService, access: AccessRepository;
beforeEach(async () => {
  access = { resolveSession: vi.fn(async () => ({ id: 'current-user', displayName: 'Pessoa fictícia', platformAdmin: true })),
    listPlatformFamilies: async () => [], listOrganizerFamilies: async () => [], findOrganizerFamily: vi.fn(async () => ({ id: family, name: 'Família fictícia', status: 'active' as const, hasImage: false })), listFamilyEvents: async () => [] };
  results = { inspect: vi.fn(async () => ({ context: {}, expiresAt: null, hasAccount: false })), revealLink: vi.fn(async () => ({})), release: vi.fn(async () => {}), accesses: vi.fn(async () => ({})), issue: vi.fn(async () => ({})), revoke: vi.fn(async () => {}), claim: vi.fn(async () => {}), myAccesses: vi.fn(async () => ({ accesses: [], limit: 200 })), revealMine: vi.fn(async () => ({})) } as unknown as ResultsService;
  server = createServer(createApp(access, { results, origin }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
function post(path: string, body: object, headers: Record<string, string> = {}) {
  return fetch(base + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
const authenticated = { Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token) };
it('consulta pública ignora identidade/cookie, exige Origin+JSON e não devolve cookie', async () => {
  const response = await post('/api/v2/public/results/inspect', { token }, { Cookie: 'invalid' });
  expect(response.status).toBe(200); expect(access.resolveSession).not.toHaveBeenCalled(); expect(results.inspect).toHaveBeenCalledWith({ token });
  expect(response.headers.get('cache-control')).toBe('no-store'); expect(response.headers.get('referrer-policy')).toBe('no-referrer'); expect(response.headers.get('set-cookie')).toBeNull();
  expect((await post('/api/v2/public/results/reveal', { token }, { Origin: '' })).status).toBe(403);
  expect((await post('/api/v2/public/results/reveal', { token }, { 'Content-Type': 'text/plain' })).status).toBe(415);
  expect(results.revealLink).not.toHaveBeenCalled();
});
it('segredos em query não são aceitos; erros internos não são serializados', async () => {
  expect((await post('/api/v2/public/results/inspect?token=invalid', { token })).status).toBe(400);
  expect(results.inspect).not.toHaveBeenCalled();
  vi.mocked(results.inspect).mockRejectedValueOnce(new Error('private-fixture-error'));
  const response = await post('/api/v2/public/results/inspect', { token }); expect(response.status).toBe(500); expect(await response.text()).not.toContain('private-fixture-error');
});
it('vinculação usa só ator da sessão e exige CSRF; não usa userId enviado', async () => {
  expect((await post('/api/v2/my/results/claim', { token })).status).toBe(401);
  expect((await post('/api/v2/my/results/claim', { token }, { Cookie: authenticated.Cookie })).status).toBe(403);
  expect((await post('/api/v2/my/results/claim', { token, confirmation: 'VINCULAR' }, authenticated)).status).toBe(204);
  expect(results.claim).toHaveBeenCalledWith('current-user', digest(token), { token, confirmation: 'VINCULAR' });
});
it('consulta autenticada não passa família/papel como autorização do resultado', async () => {
  const response = await post(`/api/v2/my/results/${event}/reveal`, { confirmation: 'REVELAR' }, authenticated);
  expect(response.status).toBe(200); expect(results.revealMine).toHaveBeenCalledWith('current-user', digest(token), event, { confirmation: 'REVELAR' });
});
it('organização ainda exige papel local, mesmo para administrador geral', async () => {
  vi.mocked(access.findOrganizerFamily).mockResolvedValueOnce(null);
  expect((await post(`/api/v2/families/${family}/events/${event}/results/release`, {}, authenticated)).status).toBe(404);
  expect(results.release).not.toHaveBeenCalled();
});
it('limite público não compartilha quota com login ou listagem autenticada', async () => {
  for (let i = 0; i < 60; i++) expect((await post('/api/v2/public/results/inspect', { token })).status).toBe(200);
  expect((await post('/api/v2/public/results/inspect', { token })).status).toBe(429);
  expect((await fetch(base + '/api/v2/my/results', { headers: authenticated })).status).toBe(200);
});
it('indisponibilidade pública mantém erro genérico de escopo', async () => {
  vi.mocked(results.revealLink).mockRejectedValue(new PublicError(404, 'Acesso indisponível.'));
  expect((await post('/api/v2/public/results/reveal', { token, confirmation: 'REVELAR' })).status).toBe(404);
});
