import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, sessionCookieName } from '../src/app.js';
import type { AccessRepository } from '../src/access/repository.js';
import type { IdentityService } from '../src/identity/service.js';
import { csrfToken } from '../src/identity/security.js';
import type { EmailAccessService } from '../src/identity/email-access.js';

const token = 'a'.repeat(64), origin = 'http://127.0.0.1:5173';
let server: Server, base: string, admin: boolean, identity: IdentityService;
let emailAccess: EmailAccessService;
beforeEach(async () => {
  admin = true;
  const session = { token, hash: 'hash', csrfToken: csrfToken(token), expiresAt: new Date() };
  identity = { login: vi.fn(async () => session), acceptNew: vi.fn(async () => session), acceptExisting: vi.fn(async () => {}),
    createFamily: vi.fn(async () => ({ id: 'family', name: 'Exemplo', status: 'active' as const, hasImage: false })),
    inviteOrganizer: vi.fn(async () => ({ token: 'b'.repeat(64), expiresAt: new Date().toISOString(), delivery: 'manual-local-only' as const })),
    logout: vi.fn(async () => {}) };
  emailAccess = { request: vi.fn(async () => {}), login: vi.fn(async () => session), reset: vi.fn(async () => {}) };
  const access: AccessRepository = {
    resolveSession: async () => ({ id: 'user', displayName: 'Pessoa fictícia', platformAdmin: admin }),
    listPlatformFamilies: async () => [], listOrganizerFamilies: async () => [], findOrganizerFamily: async () => null, listFamilyEvents: async () => [],
  };
  server = createServer(createApp(access, { identity, email: emailAccess, origin }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });

function post(path: string, overrides: Record<string, string> = {}, body = '{}') {
  return fetch(`${base}${path}`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
    Cookie: `${sessionCookieName}=${token}`, 'X-CSRF-Token': csrfToken(token), ...overrides }, body });
}

it('somente administrador cria famílias; organizador não pode elevar privilégios pelo corpo', async () => {
  expect((await post('/api/v2/admin/families', {}, '{"name":"Família"}')).status).toBe(201);
  admin = false;
  expect((await post('/api/v2/admin/families', {}, '{"platformAdmin":true}')).status).toBe(403);
  expect(identity.createFamily).toHaveBeenCalledTimes(1);
});
it('Origin, JSON e CSRF são obrigatórios para escrita', async () => {
  expect((await post('/api/v2/admin/families', { Origin: 'https://evil.example' })).status).toBe(403);
  expect((await post('/api/v2/admin/families', { 'X-CSRF-Token': 'bad' })).status).toBe(403);
  expect((await post('/api/v2/admin/families', { 'Content-Type': 'text/plain' })).status).toBe(415);
  expect(identity.createFamily).not.toHaveBeenCalled();
});
it('login exige origem exata e emite cookie HttpOnly sem token no JSON', async () => {
  expect((await post('/auth/login', { Origin: 'https://evil.example' })).status).toBe(403);
  const response = await post('/auth/login');
  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/);
  expect(response.headers.get('set-cookie')).toMatch(/SameSite=Lax/);
  expect(response.headers.get('set-cookie')).not.toMatch(/Domain=/);
  expect(await response.text()).not.toContain(token);
  expect(identity.login).toHaveBeenCalledTimes(1);
});
it('logout exige sessão/CSRF e remove o cookie somente após revogação', async () => {
  expect((await post('/api/v2/logout', { 'X-CSRF-Token': '' })).status).toBe(403);
  const response = await post('/api/v2/logout');
  expect(response.status).toBe(204);
  expect(identity.logout).toHaveBeenCalledTimes(1);
  expect(response.headers.get('set-cookie')).toMatch(/Expires=Thu, 01 Jan 1970/);
});
it('limita tentativas antes de verificar mais senhas', async () => {
  for (let index = 0; index < 10; index++) expect((await post('/auth/login')).status).toBe(200);
  expect((await post('/auth/login')).status).toBe(429);
  expect(identity.login).toHaveBeenCalledTimes(10);
});
it('JSON inválido ou excessivo recebe erro sem detalhes internos', async () => {
  expect((await post('/auth/login', {}, '{invalid')).status).toBe(400);
  expect((await post('/auth/login', {}, JSON.stringify({ value: 'x'.repeat(20000) }))).status).toBe(413);
  expect(identity.login).not.toHaveBeenCalled();
});
it('não há cadastro público nem promoção automática de usuário', async () => {
  expect((await post('/auth/register')).status).toBe(404);
  expect((await post('/api/v2/invitations/accept', {}, '{"token":"example","userId":"attacker"}')).status).toBe(204);
  expect(identity.acceptExisting).toHaveBeenCalledWith(expect.any(Object), 'user');
});
it('opções de autenticação publicam somente disponibilidade, não configuração privada', async () => {
  const response = await fetch(`${base}/auth/options`);
  expect(await response.json()).toEqual({ password: true, emailLink: true, passwordRecovery: true, google: false, mailDelivery: 'local-only' });
});
it('pedido por e-mail devolve resposta genérica sem link ou credencial', async () => {
  const first = await post('/auth/email-link', {}, '{"email":"known@example.invalid"}');
  const second = await post('/auth/email-link', {}, '{"email":"unknown@example.invalid"}');
  expect(first.status).toBe(202); expect(second.status).toBe(202);
  expect(await first.text()).toBe(await second.text());
  expect(emailAccess.request).toHaveBeenCalledWith('known@example.invalid', 'login');
});
it('abrir GET não consome link; confirmação exige Origin e devolve somente CSRF', async () => {
  expect((await fetch(`${base}/auth/email-link/consume`)).status).toBe(404);
  expect((await post('/auth/email-link/consume', { Origin: 'https://evil.example' })).status).toBe(403);
  expect(emailAccess.login).not.toHaveBeenCalled();
  const response = await post('/auth/email-link/consume', {}, JSON.stringify({ token: 'b'.repeat(64) }));
  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/);
  expect(await response.text()).not.toContain(token);
});
it('recuperação não emite sessão e apaga cookie após confirmação', async () => {
  expect((await post('/auth/password-recovery', {}, '{"email":"fixture@example.invalid"}')).status).toBe(202);
  expect(emailAccess.request).toHaveBeenCalledWith('fixture@example.invalid', 'reset_password');
  const response = await post('/auth/password-recovery/complete', {}, '{"token":"link-fixture","password":"uma frase longa ficticia"}');
  expect(response.status).toBe(204);
  expect(response.headers.get('set-cookie')).toMatch(/Expires=Thu, 01 Jan 1970/);
  expect(emailAccess.reset).toHaveBeenCalledWith('link-fixture', 'uma frase longa ficticia');
});
it('login, pedidos e consumo de e-mail compartilham limite de tentativas', async () => {
  for (let index = 0; index < 5; index++) expect((await post('/auth/login')).status).toBe(200);
  for (let index = 0; index < 5; index++) expect((await post('/auth/email-link')).status).toBe(202);
  expect((await post('/auth/password-recovery')).status).toBe(429);
});
it('falha operacional não revela conta existente nem imprime o erro sensível', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    vi.mocked(emailAccess.request).mockRejectedValueOnce(new Error('private-email-and-token-fixture'));
    const response = await post('/auth/email-link', {}, '{"email":"fixture@example.invalid"}');
    expect(response.status).toBe(202);
    expect(await response.text()).not.toContain('private-email-and-token-fixture');
    expect(log).toHaveBeenCalledWith('Falha técnica ao preparar acesso por e-mail. Nenhum destinatário ou segredo foi registrado.');
  } finally { log.mockRestore(); }
});
