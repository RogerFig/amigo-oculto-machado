import { afterEach, expect, it, vi } from 'vitest';
import { ApiError, createApi, readAccessFragment, readInvitationFragment, readResultFragment } from './api';

afterEach(() => { vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });
it('usa sessão em cookie same-origin e CSRF apenas na memória', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: 'id', displayName: 'Exemplo' }, roles: { platformAdmin: true }, csrfToken: 'b'.repeat(64) })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ family: { id: 'family' } })));
  const api = createApi(); await api.me(); await api.createFamily('Família fictícia');
  expect(fetch.mock.calls[0][1]?.credentials).toBe('same-origin');
  expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'X-CSRF-Token': 'b'.repeat(64) });
  expect(window.localStorage.getItem('csrfToken')).toBeNull();
});
it('resultado usa fragmento exclusivo, removido antes de pedidos e sem armazenamento', () => {
  const token = 'd'.repeat(64);
  window.history.replaceState(null, '', `/resultado#resultado=${token}`);
  expect(readResultFragment()).toEqual({ present: true, token });
  expect(window.location.hash).toBe(''); expect(window.localStorage.getItem('resultado')).toBeNull();
  expect(readResultFragment()).toEqual({ present: true, token: null });
  for (const fragment of [`resultado=${token}&resultado=${token}`, `resultado=${token}&convite=${token}`, 'resultado=invalid']) {
    window.history.replaceState(null, '', `/resultado#${fragment}`);
    expect(readResultFragment()).toEqual({ present: true, token: null }); expect(window.location.hash).toBe('');
  }
});
it('consulta pública omite cookies e CSRF mesmo após autenticar; segredo só no JSON', async () => {
  const token = 'd'.repeat(64);
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: 'id', displayName: 'Exemplo' }, roles: { platformAdmin: false }, csrfToken: 'b'.repeat(64) })))
    .mockImplementation(async () => new Response('{}'));
  const api = createApi(); await api.me(); await api.inspectResult(token); await api.revealResult(token);
  for (const [url, options] of fetch.mock.calls.slice(1)) {
    expect(String(url)).not.toContain(token); expect(options?.credentials).toBe('omit');
    expect(options?.headers).not.toHaveProperty('X-CSRF-Token'); expect(JSON.parse(options!.body as string).token).toBe(token);
  }
});
it('erro do servidor não é tratado como sucesso', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ message: 'Não autorizado.' }), { status: 403 }));
  await expect(createApi().createFamily('Exemplo')).rejects.toMatchObject({ status: 403, message: 'Não autorizado.' });
});
it('resposta inválida do proxy e falha de rede são compreensíveis', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('bad gateway', { status: 502 })).mockRejectedValueOnce(new Error('network'));
  await expect(createApi().me()).rejects.toBeInstanceOf(ApiError);
  await expect(createApi().createFamily('Exemplo')).rejects.toThrow(/confirmar a operação/);
  expect(fetch).toHaveBeenCalledTimes(2); // No automatic retry of a mutation.
});
it('convite é consumido do fragmento sem persistência em URL ou storage', () => {
  const token = 'a'.repeat(64);
  window.history.replaceState(null, '', `/#convite=${token}`);
  expect(readInvitationFragment()).toBe(token);
  expect(window.location.hash).toBe('');
  expect(window.localStorage.getItem('invitation')).toBeNull();
});
it('convite malformado é retirado do endereço e rejeitado', () => {
  window.history.replaceState(null, '', '/#convite=invalido');
  expect(readInvitationFragment()).toBeNull();
  expect(window.location.hash).toBe('');
});
it('sessão fora do contrato não causa acesso parcial ou erro de renderização', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
  await expect(createApi().me()).rejects.toMatchObject({ status: 502 });
});
it('links de login e recuperação são distintos e rejeitam credenciais múltiplas', () => {
  for (const [fragment, kind] of [['acesso', 'email-login'], ['redefinir', 'password-reset']]) {
    window.history.replaceState(null, '', `/#${fragment}=${'c'.repeat(64)}`);
    expect(readAccessFragment()).toEqual({ kind, token: 'c'.repeat(64), invalid: false });
    expect(window.location.hash).toBe('');
  }
  window.history.replaceState(null, '', `/#acesso=${'a'.repeat(64)}&convite=${'b'.repeat(64)}`);
  expect(readAccessFragment()).toMatchObject({ token: null, invalid: true });
  window.history.replaceState(null, '', `/#acesso=${'a'.repeat(64)}&acesso=${'b'.repeat(64)}`);
  expect(readAccessFragment()).toMatchObject({ token: null, invalid: true });
});
