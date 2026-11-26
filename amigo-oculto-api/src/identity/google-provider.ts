import { createHash, timingSafeEqual } from 'node:crypto';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { emailAddress, validToken } from './security.js';

export type GoogleContext = { state: string; nonce: string; verifier: string };
export type GoogleIdentity = { subject: string; email: string; name: string };
export interface GoogleProvider {
  authorizationUrl(context: GoogleContext): string;
  verify(code: string, context: Pick<GoogleContext, 'nonce' | 'verifier'>): Promise<GoogleIdentity>;
}
export type GoogleSettings = { clientId: string; clientSecret: string; redirectUri: string };

export function createGoogleProvider(settings: GoogleSettings, client = new OAuth2Client({
  clientId: settings.clientId, clientSecret: settings.clientSecret, redirectUri: settings.redirectUri,
  transporterOptions: { timeout: 10000, retry: false },
})): GoogleProvider {
  return {
    authorizationUrl(context) {
      const url = client.generateAuthUrl({ scope: ['openid', 'email', 'profile'], access_type: 'online', prompt: 'select_account',
        state: context.state, nonce: context.nonce, code_challenge_method: CodeChallengeMethod.S256,
        code_challenge: createHash('sha256').update(context.verifier).digest('base64url') });
      const parsed = new URL(url);
      if (parsed.origin !== 'https://accounts.google.com' || parsed.pathname !== '/o/oauth2/v2/auth') throw new Error('Provedor Google inválido.');
      return url;
    },
    async verify(code, context) {
      const { tokens } = await client.getToken({ code, codeVerifier: context.verifier, redirect_uri: settings.redirectUri });
      if (!tokens.id_token || tokens.id_token.length > 16384) throw new Error('ID token ausente ou inválido.');
      const header = JSON.parse(Buffer.from(tokens.id_token.split('.')[0], 'base64url').toString('utf8'));
      if (header.alg !== 'RS256') throw new Error('Algoritmo inválido.');
      // Signature, issuer, audience and time checks are performed by Google's SDK.
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: settings.clientId, maxExpiry: 7200 });
      const payload = ticket.getPayload() as ReturnType<typeof ticket.getPayload> & { nonce?: unknown; azp?: unknown };
      const now = Math.floor(Date.now() / 1000);
      if (!payload || !['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)
        || payload.aud !== settings.clientId || (payload.azp !== undefined && payload.azp !== settings.clientId)
        || typeof payload.exp !== 'number' || payload.exp <= now || typeof payload.iat !== 'number' || payload.iat > now + 60
        || payload.email_verified !== true || !validToken(payload.nonce) || !validToken(context.nonce)
        || !timingSafeEqual(Buffer.from(payload.nonce, 'hex'), Buffer.from(context.nonce, 'hex'))
        || typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,255}$/.test(payload.sub)) throw new Error('Identidade Google inválida.');
      const email = emailAddress(payload.email);
      const name = [...(typeof payload.name === 'string' ? payload.name : email.split('@')[0]).replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, 120).join('') || 'Participante';
      return { subject: payload.sub, email, name };
      // Access/refresh tokens and ID tokens are never persisted or returned.
    },
  };
}
