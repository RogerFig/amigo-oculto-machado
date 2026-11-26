import { csrfToken, digest, displayName, emailAddress, hashPassword, newToken, passwordInput, PublicError, sessionTtlSeconds, validToken, verifyPassword } from './security.js';
import type { IdentityRepository } from './repository.js';

export async function createIdentityService(repository: IdentityRepository) {
  // Same verification primitive for unknown emails; never return account existence.
  const dummyHash = await hashPassword(newToken());
  function session() {
    const token = newToken();
    return { token, csrfToken: csrfToken(token), hash: digest(token), expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000) };
  }

  return {
    async login(body: Record<string, unknown>, previousHash: string | null) {
      let email: string;
      try { email = emailAddress(body.email); } catch { throw new PublicError(401, 'E-mail ou senha inválidos.'); }
      if (typeof body.password !== 'string' || [...body.password].length > 128) throw new PublicError(401, 'E-mail ou senha inválidos.');
      const credential = await repository.credential(email);
      const valid = await verifyPassword(credential?.password_hash || dummyHash, body.password);
      if (!credential || !valid) throw new PublicError(401, 'E-mail ou senha inválidos.');
      const result = session();
      await repository.startSession(credential.id, result, previousHash, credential.password_hash);
      return result;
    },
    async acceptNew(body: Record<string, unknown>) {
      if (!validToken(body.token)) throw new PublicError(404, 'Convite inválido ou indisponível.');
      const name = displayName(body.displayName), password = passwordInput(body.password);
      const result = session();
      await repository.acceptNew(digest(body.token), name, await hashPassword(password), result);
      return result;
    },
    async acceptExisting(body: Record<string, unknown>, userId: string) {
      if (!validToken(body.token)) throw new PublicError(404, 'Convite inválido ou indisponível.');
      await repository.acceptExisting(digest(body.token), userId);
    },
    async createFamily(actor: string, body: Record<string, unknown>) {
      return repository.createFamily(actor, displayName(body.name));
    },
    async inviteOrganizer(actor: string, familyId: string, body: Record<string, unknown>) {
      const email = emailAddress(body.email), token = newToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await repository.inviteOrganizer(actor, familyId, email, digest(token), expiresAt);
      // Shown once to the administrator in this local stage. No email was sent.
      return { token, expiresAt: expiresAt.toISOString(), delivery: 'manual-local-only' as const };
    },
    logout: (userId: string, hash: string) => repository.endSession(userId, hash),
  };
}
export type IdentityService = Awaited<ReturnType<typeof createIdentityService>>;
