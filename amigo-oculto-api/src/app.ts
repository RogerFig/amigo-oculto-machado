import { createHash } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { AccessRepository, Principal } from './access/repository.js';
import type { IdentityService } from './identity/service.js';
import { csrfToken, digest, matchesCsrf, PublicError, sessionTtlSeconds } from './identity/security.js';
import { emailRequestMessage, type EmailAccessService } from './identity/email-access.js';
import { GoogleLinkRequired, type GoogleService } from './identity/google.js';
import type { ManagementService } from './management/service.js';
import { uuid } from './management/input.js';
import type { ResultsService } from './results/service.js';

export const sessionCookieName = 'amigo_v2_session';
export const googleCookieName = 'amigo_v2_google_flow';

function sessionToken(cookie: string | undefined, name = sessionCookieName): string | null {
  const values = (cookie || '').split(';').map(item => item.trim()).filter(item => item.startsWith(`${name}=`));
  if (values.length !== 1) return null;
  const token = values[0].slice(name.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

export function createApp(repository: AccessRepository, options: { identity?: IdentityService; email?: EmailAccessService; google?: GoogleService; management?: ManagementService; results?: ResultsService; origin?: string; authAttemptLimit?: number } = {}) {
  const app = express();
  const origin = options.origin || 'http://127.0.0.1:3001';
  const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: false, path: '/' };
  const googleCookieOptions = { ...cookieOptions, path: '/auth/google/callback' };
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) => { res.json({ status: 'ok', version: '2.0.0-alpha.0' }); });
  app.get('/auth/options', (_req, res) => { res.json({ password: Boolean(options.identity), emailLink: Boolean(options.email), passwordRecovery: Boolean(options.email), google: Boolean(options.google), mailDelivery: options.email ? 'local-only' : 'disabled' }); });

  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { next(); return; }
    if (req.headers.origin !== origin) { res.status(403).json({ message: 'Origem não autorizada.' }); return; }
    if (!req.is('application/json')) { res.status(415).json({ message: 'Envie os dados em JSON.' }); return; }
    if (!req.body || Array.isArray(req.body) || typeof req.body !== 'object') {
      res.status(400).json({ message: 'Dados inválidos.' }); return;
    }
    next();
  });

  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: options.authAttemptLimit ?? 10, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res) => {
      if (options.google && req.path === '/auth/google/callback') {
        res.clearCookie(googleCookieName, googleCookieOptions); res.redirect(303, `${origin}/#google=rate-limited`); return;
      }
      res.status(429).json({ message: 'Muitas tentativas. Aguarde antes de tentar novamente.' });
    } });
  if (options.identity) {
    const identity = options.identity;
    app.post('/auth/login', limiter, async (req, res) => {
      const previousToken = sessionToken(req.headers.cookie);
      const result = await identity.login(req.body, previousToken ? digest(previousToken) : null);
      res.cookie(sessionCookieName, result.token, { ...cookieOptions, maxAge: sessionTtlSeconds * 1000 });
      res.json({ csrfToken: result.csrfToken });
    });
    app.post('/auth/accept-invitation', limiter, async (req, res) => {
      const result = await identity.acceptNew(req.body);
      res.cookie(sessionCookieName, result.token, { ...cookieOptions, maxAge: sessionTtlSeconds * 1000 });
      res.status(201).json({ csrfToken: result.csrfToken });
    });
  }
  if (options.email) {
    const email = options.email;
    for (const [path, purpose] of [['/auth/email-link', 'login'], ['/auth/password-recovery', 'reset_password']] as const) {
      app.post(path, limiter, async (req, res) => {
        try { await email.request(req.body.email, purpose); }
        catch { console.error('Falha técnica ao preparar acesso por e-mail. Nenhum destinatário ou segredo foi registrado.'); }
        // Even partial write failures must not become an account-existence oracle.
        res.status(202).json({ message: emailRequestMessage });
      });
    }
    app.post('/auth/email-link/consume', limiter, async (req, res) => {
      const previous = sessionToken(req.headers.cookie);
      const result = await email.login(req.body.token, previous ? digest(previous) : null);
      res.cookie(sessionCookieName, result.token, { ...cookieOptions, maxAge: sessionTtlSeconds * 1000 });
      res.json({ csrfToken: result.csrfToken });
    });
    app.post('/auth/password-recovery/complete', limiter, async (req, res) => {
      await email.reset(req.body.token, req.body.password);
      res.clearCookie(sessionCookieName, cookieOptions); res.status(204).end();
    });
  }
  if (options.google) {
    const google = options.google;
    app.post('/auth/google/start', limiter, async (req, res) => {
      const token = sessionToken(req.headers.cookie);
      let actor: { id: string; sessionHash: string } | null = null;
      if (req.body.intent === 'link') {
        const principal = token ? await repository.resolveSession(digest(token)) : null;
        if (!principal) throw new PublicError(401, 'Entre na sua conta antes de vincular o Google.');
        if (!token || !matchesCsrf(token, req.headers['x-csrf-token'])) throw new PublicError(403, 'Confirmação de segurança inválida. Atualize a página.');
        actor = { id: principal.id, sessionHash: digest(token) };
      }
      const result = await google.start(req.body, actor);
      res.cookie(googleCookieName, result.browser, { ...googleCookieOptions, maxAge: 10 * 60 * 1000 });
      res.json({ url: result.url });
    });
    app.get('/auth/google/callback', limiter, async (req, res) => {
      let status: 'success' | 'linked' | 'link-required' | 'failed' = 'failed';
      try {
        const current = sessionToken(req.headers.cookie);
        const result = await google.complete(req.query.state, sessionToken(req.headers.cookie, googleCookieName), req.query.code, current ? digest(current) : null);
        status = result.status;
        if (result.session) res.cookie(sessionCookieName, result.session.token, { ...cookieOptions, maxAge: sessionTtlSeconds * 1000 });
      } catch (error) { if (error instanceof GoogleLinkRequired) status = 'link-required'; }
      res.clearCookie(googleCookieName, googleCookieOptions);
      res.redirect(303, `${origin}/#google=${status}`); // Only fixed statuses, never provider error/code/claims.
    });
  }

  if (options.results) {
    const results = options.results;
    const resultLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
      handler: (_req, res) => { res.status(429).json({ message: 'Muitas consultas. Aguarde antes de tentar novamente.' }); } });
    app.use('/api/v2/public/results', resultLimiter, (req, res, next) => {
      // Bearer proof only: cookies, identity and organizer roles are irrelevant.
      if (Object.keys(req.query).length) { res.status(400).json({ message: 'Use o link privado original, sem parâmetros na consulta.' }); return; }
      next();
    });
    app.post('/api/v2/public/results/inspect', async (req, res) => { res.json(await results.inspect(req.body)); });
    app.post('/api/v2/public/results/reveal', async (req, res) => { res.json(await results.revealLink(req.body)); });
  }

  app.use('/api/v2', async (req, res, next) => {
    const token = sessionToken(req.headers.cookie);
    const principal = token ? await repository.resolveSession(createHash('sha256').update(token).digest('hex')) : null;
    if (!principal) { res.status(401).json({ message: 'Entre com uma conta convidada para continuar.' }); return; }
    res.locals.principal = principal;
    res.locals.tokenHash = token ? digest(token) : null;
    res.locals.csrfToken = token ? csrfToken(token) : null;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (!token || !matchesCsrf(token, req.headers['x-csrf-token']))) {
      res.status(403).json({ message: 'Confirmação de segurança inválida. Atualize a página.' }); return;
    }
    next();
  });

  app.get('/api/v2/me', (_req, res) => {
    const principal = res.locals.principal as Principal;
    res.json({ user: { id: principal.id, displayName: principal.displayName }, roles: { platformAdmin: principal.platformAdmin }, csrfToken: res.locals.csrfToken });
  });
  app.get('/api/v2/my/families', async (_req, res) => {
    res.json({ families: await repository.listOrganizerFamilies(res.locals.principal.id) });
  });
  if (options.results) {
    const results = options.results;
    app.get('/api/v2/my/results', async (_req, res) => { res.json(await results.myAccesses(res.locals.principal.id, res.locals.tokenHash)); });
    app.post('/api/v2/my/results/claim', async (req, res) => {
      await results.claim(res.locals.principal.id, res.locals.tokenHash, req.body); res.status(204).end();
    });
    app.post('/api/v2/my/results/:grantId/reveal', async (req, res) => {
      res.json(await results.revealMine(res.locals.principal.id, res.locals.tokenHash, uuid(req.params.grantId), req.body));
    });
  }
  if (options.google) {
    const google = options.google;
    app.get('/api/v2/me/google', async (_req, res) => { res.json(await google.status(res.locals.principal.id)); });
  }

  if (options.identity) {
    const identity = options.identity;
    app.post('/api/v2/logout', async (_req, res) => {
      await identity.logout(res.locals.principal.id, res.locals.tokenHash);
      res.clearCookie(sessionCookieName, cookieOptions);
      res.status(204).end();
    });
    app.post('/api/v2/invitations/accept', async (req, res) => {
      await identity.acceptExisting(req.body, res.locals.principal.id);
      res.status(204).end();
    });
    app.post('/api/v2/admin/families', async (req, res) => {
      if (!res.locals.principal.platformAdmin) throw new PublicError(403, 'Acesso restrito à administração geral.');
      res.status(201).json({ family: await identity.createFamily(res.locals.principal.id, req.body) });
    });
    app.post('/api/v2/admin/families/:familyId/organizer-invitations', async (req, res) => {
      if (!res.locals.principal.platformAdmin) throw new PublicError(403, 'Acesso restrito à administração geral.');
      if (!validUuid(req.params.familyId)) throw new PublicError(400, 'Identificador de família inválido.');
      res.status(201).json({ invitation: await identity.inviteOrganizer(res.locals.principal.id, req.params.familyId, req.body) });
    });
  }

  app.get('/api/v2/admin/families', async (_req, res) => {
    const principal = res.locals.principal as Principal;
    if (!principal.platformAdmin) { res.status(403).json({ message: 'Acesso restrito à administração geral.' }); return; }
    res.json({ families: await repository.listPlatformFamilies() });
  });

  app.use('/api/v2/families/:familyId', async (req, res, next) => {
    if (!validUuid(req.params.familyId)) { res.status(400).json({ message: 'Identificador de família inválido.' }); return; }
    const principal = res.locals.principal as Principal;
    const family = await repository.findOrganizerFamily(principal.id, req.params.familyId);
    // Same response for missing families, suspension, absent membership and wrong role.
    if (!family) { res.status(404).json({ message: 'Família não disponível para organização.' }); return; }
    res.locals.family = family;
    next();
  });
  app.get('/api/v2/families/:familyId', (_req, res) => { res.json({ family: res.locals.family }); });
  app.get('/api/v2/families/:familyId/events', async (_req, res) => {
    res.json({ events: await repository.listFamilyEvents(res.locals.family.id) });
  });
  if (options.management) {
    const management = options.management;
    app.get('/api/v2/families/:familyId/people', async (_req, res) => {
      res.json({ people: await management.directory(res.locals.principal.id, res.locals.family.id) });
    });
    app.post('/api/v2/families/:familyId/events', async (req, res) => {
      res.status(201).json({ event: await management.createEvent(res.locals.principal.id, res.locals.family.id, req.body) });
    });
    app.get('/api/v2/families/:familyId/events/:eventId', async (req, res) => {
      res.json(await management.detail(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId)));
    });
    app.post('/api/v2/families/:familyId/events/:eventId', async (req, res) => {
      await management.updateEvent(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), req.body);
      res.status(204).end();
    });
    app.post('/api/v2/families/:familyId/events/:eventId/people', async (req, res) => {
      res.status(201).json({ person: await management.savePerson(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), null, req.body) });
    });
    app.post('/api/v2/families/:familyId/events/:eventId/people/:personId', async (req, res) => {
      await management.savePerson(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), uuid(req.params.personId), req.body);
      res.status(204).end();
    });
    app.post('/api/v2/families/:familyId/events/:eventId/people/:personId/remove', async (req, res) => {
      await management.removePerson(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), uuid(req.params.personId), req.body);
      res.status(204).end();
    });
    app.post('/api/v2/families/:familyId/events/:eventId/restrictions/preview', async (req, res) => {
      res.json(await management.previewRestrictions(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), req.body));
    });
    app.post('/api/v2/families/:familyId/events/:eventId/restrictions/apply', async (req, res) => {
      await management.applyRestrictions(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), req.body);
      res.status(204).end();
    });
    app.post('/api/v2/families/:familyId/events/:eventId/draw/preview', async (req, res) => {
      res.json(await management.previewDraw(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), req.body));
    });
    app.post('/api/v2/families/:familyId/events/:eventId/draw', async (req, res) => {
      const result = await management.executeDraw(res.locals.principal.id, res.locals.family.id, uuid(req.params.eventId), req.body, res.locals.tokenHash);
      res.status(result.replayed ? 200 : 201).json({ drawing: result.drawing });
    });
  }

  if (options.results) {
    const results = options.results, path = '/api/v2/families/:familyId/events/:eventId/results';
    app.get(path + '/accesses', async (req, res) => {
      res.json(await results.accesses(res.locals.principal.id, res.locals.tokenHash, res.locals.family.id, uuid(req.params.eventId)));
    });
    app.post(path + '/release', async (req, res) => {
      await results.release(res.locals.principal.id, res.locals.tokenHash, res.locals.family.id, uuid(req.params.eventId), req.body); res.status(204).end();
    });
    app.post(path + '/accesses', async (req, res) => {
      res.status(201).json(await results.issue(res.locals.principal.id, res.locals.tokenHash, res.locals.family.id, uuid(req.params.eventId), req.body));
    });
    app.post(path + '/accesses/:grantId/revoke', async (req, res) => {
      await results.revoke(res.locals.principal.id, res.locals.tokenHash, res.locals.family.id, uuid(req.params.eventId), uuid(req.params.grantId), req.body); res.status(204).end();
    });
  }
  app.use((_req, res) => { res.status(404).json({ message: 'Recurso não encontrado.' }); });
  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) { next(error); return; }
    if (error instanceof PublicError) { res.status(error.status).json({ message: error.message }); return; }
    if (error.type === 'entity.parse.failed') { res.status(400).json({ message: 'JSON inválido.' }); return; }
    if (error.type === 'entity.too.large') { res.status(413).json({ message: 'Dados excedem o tamanho permitido.' }); return; }
    res.status(500).json({ message: 'Não foi possível concluir a operação.' });
  };
  app.use(errorHandler);
  return app;
}
