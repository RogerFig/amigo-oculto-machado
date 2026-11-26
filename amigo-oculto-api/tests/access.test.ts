import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, sessionCookieName } from '../src/app.js';
import type { AccessRepository, Principal } from '../src/access/repository.js';

const familyId = '11111111-1111-4111-8111-111111111111';
const otherFamilyId = '22222222-2222-4222-8222-222222222222';
const token = 'a'.repeat(64);
let server: Server;
let base: string;
let principal: Principal | null;
let repository: AccessRepository;

beforeEach(async () => {
  principal = { id: 'user-fixture', displayName: 'Pessoa fictícia', platformAdmin: false };
  repository = {
    resolveSession: vi.fn(async () => principal),
    listPlatformFamilies: vi.fn(async () => [{ id: familyId, name: 'Família fictícia', status: 'active' as const, hasImage: false }]),
    listOrganizerFamilies: vi.fn(async () => []),
    findOrganizerFamily: vi.fn(async (_userId: string, id: string) => id === familyId ? { id, name: 'Família fictícia', status: 'active' as const, hasImage: false } : null),
    listFamilyEvents: vi.fn(async () => [{ id: 'event-fixture', name: 'Natal fictício', state: 'draft' }]),
  };
  server = createServer(createApp(repository));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });

function request(path: string, cookie = `${sessionCookieName}=${token}`) {
  return fetch(`${base}${path}`, { headers: cookie ? { Cookie: cookie } : {} });
}

describe('HTTP — isolamento V2', () => {
  it('famílias organizadas são consultadas pela identidade da sessão, não por parâmetro', async () => {
    const response = await request('/api/v2/my/families?userId=other');
    expect(response.status).toBe(200);
    expect(repository.listOrganizerFamilies).toHaveBeenCalledWith('user-fixture');
  });
  it('health não revela configuração e API rejeita acesso anônimo', async () => {
    expect((await request('/health', '')).status).toBe(200);
    expect((await request('/api/v2/me', '')).status).toBe(401);
    expect(repository.resolveSession).not.toHaveBeenCalled();
  });
  it('não aceita token inválido, cookie duplicado ou identidade por header', async () => {
    for (const cookie of [`${sessionCookieName}=previsivel`, `${sessionCookieName}=${token}; ${sessionCookieName}=${token}`]) {
      expect((await request('/api/v2/me', cookie)).status).toBe(401);
    }
    expect((await fetch(`${base}/api/v2/me`, { headers: { 'X-User-Id': 'admin', 'X-Role': 'platform_admin' } })).status).toBe(401);
    expect(repository.resolveSession).not.toHaveBeenCalled();
  });
  it('consulta sessão somente por hash e não devolve token', async () => {
    const response = await request('/api/v2/me');
    expect(response.status).toBe(200);
    expect(repository.resolveSession).toHaveBeenCalledWith(createHash('sha256').update(token).digest('hex'));
    expect(await response.text()).not.toContain(token);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('sessão ausente, expirada, revogada ou conta suspensa falha fechada', async () => {
    principal = null;
    expect((await request('/api/v2/me')).status).toBe(401);
  });
  it('organizador não acessa painel global', async () => {
    expect((await request('/api/v2/admin/families')).status).toBe(403);
    expect(repository.listPlatformFamilies).not.toHaveBeenCalled();
  });
  it('administrador global lista famílias mas não herda organização', async () => {
    principal!.platformAdmin = true;
    vi.mocked(repository.findOrganizerFamily).mockResolvedValue(null);
    expect((await request('/api/v2/admin/families')).status).toBe(200);
    expect((await request(`/api/v2/families/${familyId}/events`)).status).toBe(404);
    expect(repository.listFamilyEvents).not.toHaveBeenCalled();
  });
  it('organizador acessa somente eventos da família autorizada', async () => {
    expect((await request(`/api/v2/families/${familyId}/events`)).status).toBe(200);
    expect(repository.listFamilyEvents).toHaveBeenCalledWith(familyId);
    expect((await request(`/api/v2/families/${otherFamilyId}/events`)).status).toBe(404);
    expect(repository.listFamilyEvents).toHaveBeenCalledTimes(1);
  });
  it('não usa identificador inválido em consulta nem expõe erro interno', async () => {
    expect((await request('/api/v2/families/invalido')).status).toBe(400);
    expect(repository.findOrganizerFamily).not.toHaveBeenCalled();
    vi.mocked(repository.resolveSession).mockRejectedValue(new Error('database password and token must never appear'));
    const response = await request('/api/v2/me');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/password|token/);
  });
  it('revogação entre requisições bloqueia sessão existente', async () => {
    expect((await request('/api/v2/me')).status).toBe(200);
    principal = null;
    expect((await request('/api/v2/me')).status).toBe(401);
  });
});
