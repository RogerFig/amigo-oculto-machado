import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { beforeEach, expect, it, vi } from 'vitest';
import { createGoogleProvider } from '../src/identity/google-provider.js';

const settings = { clientId: 'fixture.apps.googleusercontent.com', clientSecret: 'fictitious-client-secret-only', redirectUri: 'http://127.0.0.1:5175/auth/google/callback' };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const context = { state: 'a'.repeat(64), nonce: 'b'.repeat(64), verifier: 'c'.repeat(64) };
let client: OAuth2Client, idToken: string;
function jwt(overrides: Record<string, unknown> = {}, signer = privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'fixture-key' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: settings.clientId, sub: 'google-fixture-subject',
    email: 'person@example.invalid', email_verified: true, nonce: context.nonce, iat: now - 5, exp: now + 120, name: 'Pessoa fictícia', ...overrides })).toString('base64url');
  const unsigned = `${header}.${payload}`;
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), signer).toString('base64url')}`;
}
beforeEach(() => {
  client = new OAuth2Client(settings); idToken = jwt();
  vi.spyOn(client, 'getToken').mockImplementation(async () => ({ tokens: { id_token: idToken, access_token: 'discard-this-fixture-token' }, res: null }));
  vi.spyOn(client, 'getFederatedSignonCertsAsync').mockResolvedValue({ certs: { 'fixture-key': publicKey.export({ type: 'spki', format: 'pem' }).toString() }, format: 'PEM' as Awaited<ReturnType<typeof client.getFederatedSignonCertsAsync>>['format'] });
});
it('gera autorização Google com state, nonce, PKCE S256 e escopos mínimos', () => {
  const provider = createGoogleProvider(settings, client);
  const url = new URL(provider.authorizationUrl(context));
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('state')).toBe(context.state);
  expect(url.searchParams.get('nonce')).toBe(context.nonce);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(context.verifier).digest('base64url'));
  expect(url.searchParams.get('scope')?.split(' ')).toEqual(['openid', 'email', 'profile']);
  expect(url.toString()).not.toContain(settings.clientSecret);
  expect(url.toString()).not.toContain(context.verifier);
});
it('verifica JWT RSA com o SDK real e descarta os demais tokens', async () => {
  const result = await createGoogleProvider(settings, client).verify('code-fixture', context);
  expect(result).toEqual({ subject: 'google-fixture-subject', email: 'person@example.invalid', name: 'Pessoa fictícia' });
  expect(client.getToken).toHaveBeenCalledWith({ code: 'code-fixture', codeVerifier: context.verifier, redirect_uri: settings.redirectUri });
  expect(result).not.toHaveProperty('access_token');
});
it('rejeita issuer/audience, nonce, azp e e-mail não verificado', async () => {
  const provider = createGoogleProvider(settings, client);
  for (const invalid of [{ iss: 'https://evil.invalid' }, { aud: 'other-client' }, { nonce: 'd'.repeat(64) }, { azp: 'other-client' }, { email_verified: false }, { email_verified: 'true' }]) {
    idToken = jwt(invalid); await expect(provider.verify('fixture', context)).rejects.toThrow();
  }
});
it('rejeita assinatura inválida, expiração e algoritmo inesperado', async () => {
  const provider = createGoogleProvider(settings, client);
  const wrong = generateKeyPairSync('rsa', { modulusLength: 2048 });
  idToken = jwt({}, wrong.privateKey); await expect(provider.verify('fixture', context)).rejects.toThrow();
  idToken = jwt({ exp: Math.floor(Date.now() / 1000) - 1 }); await expect(provider.verify('fixture', context)).rejects.toThrow();
  idToken = `eyJhbGciOiJub25lIn0.${Buffer.from('{}').toString('base64url')}.`; await expect(provider.verify('fixture', context)).rejects.toThrow();
});
