import { describe, expect, it, vi } from 'vitest';
import { createIdentityService } from '../src/identity/service.js';
import type { IdentityRepository } from '../src/identity/repository.js';
import { csrfToken, digest, emailAddress, hashPassword, matchesCsrf, passwordInput, verifyPassword } from '../src/identity/security.js';

function repository(): IdentityRepository {
  return { credential: vi.fn(async () => null), startSession: vi.fn(async () => {}), endSession: vi.fn(async () => {}),
    createFamily: vi.fn(async (_actor: string, name: string) => ({ id: 'family', name, status: 'active' as const, hasImage: false })),
    inviteOrganizer: vi.fn(async () => {}), acceptNew: vi.fn(async () => {}), acceptExisting: vi.fn(async () => {}) };
}

describe('identidade por convite', () => {
  it('hash Argon2id tem sal, verifica senha e preserva espaços', async () => {
    const password = '  uma frase longa e privada  ';
    const first = await hashPassword(password), second = await hashPassword(password);
    expect(first).toMatch(/^\$argon2id\$/);
    expect(first).not.toBe(second);
    expect(await verifyPassword(first, password)).toBe(true);
    expect(await verifyPassword(first, password.trim())).toBe(false);
  });
  it('valida limites de senha e e-mail sem aceitar controle de privilégios', () => {
    expect(() => passwordInput('curta')).toThrow();
    expect(() => passwordInput('x'.repeat(129))).toThrow();
    expect(emailAddress(' CONVIDADO@Example.Invalid ')).toBe('convidado@example.invalid');
    expect(() => emailAddress('a\nb@example.invalid')).toThrow();
  });
  it('CSRF não funciona com outra sessão nem valor inválido', () => {
    const token = 'a'.repeat(64);
    expect(matchesCsrf(token, csrfToken(token))).toBe(true);
    expect(matchesCsrf('b'.repeat(64), csrfToken(token))).toBe(false);
    expect(matchesCsrf(token, 'short')).toBe(false);
    expect(csrfToken(token)).not.toBe(token);
  });
  it('login desconhecido e senha errada retornam a mesma mensagem', async () => {
    const repo = repository(), service = await createIdentityService(repo);
    const input = { email: 'convidado@example.invalid', password: 'uma senha de exemplo longa' };
    await expect(service.login(input, null)).rejects.toThrow('E-mail ou senha inválidos.');
    vi.mocked(repo.credential).mockResolvedValue({ id: 'fixture', password_hash: await hashPassword('outra frase bem comprida') });
    await expect(service.login(input, null)).rejects.toThrow('E-mail ou senha inválidos.');
    expect(repo.startSession).not.toHaveBeenCalled();
  });
  it('login válido emite credencial nova e persiste somente hash', async () => {
    const repo = repository();
    vi.mocked(repo.credential).mockResolvedValue({ id: 'fixture', password_hash: await hashPassword('uma frase longa de exemplo') });
    const service = await createIdentityService(repo);
    const result = await service.login({ email: 'pessoa@example.invalid', password: 'uma frase longa de exemplo' }, 'previous-hash');
    expect(result.token).toHaveLength(64);
    expect(repo.startSession).toHaveBeenCalledWith('fixture', expect.objectContaining({ hash: digest(result.token) }), 'previous-hash', expect.stringMatching(/^\$argon2id\$/));
    expect(result.csrfToken).toBe(csrfToken(result.token));
  });
  it('convite usa token aleatório, hash e escopo sem elevar o convidado globalmente', async () => {
    const repo = repository(), service = await createIdentityService(repo);
    const result = await service.inviteOrganizer('admin', 'family', { email: 'CONVIDADO@example.invalid', role: 'platform_admin' });
    expect(repo.inviteOrganizer).toHaveBeenCalledWith('admin', 'family', 'convidado@example.invalid', digest(result.token), expect.any(Date));
    expect(result.delivery).toBe('manual-local-only');
    await service.acceptNew({ token: result.token, displayName: 'Pessoa convidada', password: 'uma frase longa de exemplo', platformAdmin: true });
    expect(repo.acceptNew).toHaveBeenCalledWith(digest(result.token), 'Pessoa convidada', expect.stringMatching(/^\$argon2id\$/), expect.objectContaining({ hash: expect.any(String) }));
  });
  it('convite inválido não cria conta nem aceita identidade enviada no corpo', async () => {
    const repo = repository(), service = await createIdentityService(repo);
    await expect(service.acceptNew({ token: 'invalid' })).rejects.toThrow();
    expect(repo.acceptNew).not.toHaveBeenCalled();
    await service.acceptExisting({ token: 'c'.repeat(64), userId: 'attacker' }, 'session-user');
    expect(repo.acceptExisting).toHaveBeenCalledWith(digest('c'.repeat(64)), 'session-user');
  });
});
