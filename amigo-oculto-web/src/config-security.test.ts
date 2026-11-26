import { expect, it } from 'vitest';
import { redactAuthProxyError } from '../config/redact-auth-proxy';
import { readGoogleReturn, validateGoogleRedirect } from './connected/api';

it('remove credenciais de URL e stack antes do logger padrão do proxy', () => {
  const error = new Error('secret-in-stack-fixture'), request = { url: '/auth/google/callback?code=secret&state=secret-state' };
  const response = { req: { url: request.url } };
  redactAuthProxyError(error, request, response);
  expect(request.url).toBe('/auth/google/callback'); expect(response.req.url).toBe('/auth/google/callback');
  expect(error.stack).not.toContain('secret');
});
it('redireciona somente ao Google; provedor local exige modo explícito de fixture', () => {
  const origin = 'http://127.0.0.1:5176';
  expect(validateGoogleRedirect('https://accounts.google.com/o/oauth2/v2/auth?state=fixture', origin)).toContain('accounts.google.com');
  for (const value of ['javascript:alert(1)', 'https://evil.invalid', 'https://name:secret@accounts.google.com/o/oauth2/v2/auth', `${origin}/auth/google/test-provider`]) {
    expect(() => validateGoogleRedirect(value, origin)).toThrow();
  }
  expect(validateGoogleRedirect(`${origin}/auth/google/test-provider`, origin, true)).toContain('test-provider');
});
it('marcador de retorno não é credencial e só aceita status fixos', () => {
  window.history.replaceState(null, '', '/#google=https://evil.invalid');
  expect(readGoogleReturn()).toBe('failed'); expect(window.location.hash).toBe('');
  window.history.replaceState(null, '', '/#google=linked'); expect(readGoogleReturn()).toBe('linked');
});
