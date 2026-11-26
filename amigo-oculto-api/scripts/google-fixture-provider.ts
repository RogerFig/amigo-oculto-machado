// Test-only provider. Never imported by src/server.ts, configured by .env, or
// exposed without the explicit disposable browser fixture entrypoint.
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { GoogleContext, GoogleIdentity, GoogleProvider } from '../src/identity/google-provider.js';

export function createGoogleFixtureProvider(origin: string) {
  const accounts = Object.create(null) as Record<string, GoogleIdentity>;
  for (const variant of ['desktop', 'mobile']) {
    accounts[`existing-${variant}`] = { subject: `fixture-existing-${variant}`, email: `browser-google-${variant}@example.invalid`, name: `Pessoa Google ${variant}` };
    accounts[`new-${variant}`] = { subject: `fixture-new-${variant}`, email: `browser-google-new-${variant}@example.invalid`, name: `Nova pessoa Google ${variant}` };
  }
  accounts.unknown = { subject: 'fixture-unknown', email: 'unknown-google@example.invalid', name: 'Google sem convite' };
  const requests = new Map<string, GoogleContext>();
  const codes = new Map<string, { context: GoogleContext; identity: GoogleIdentity }>();
  const stats = { verifications: 0 };
  function authorize(state: string, account: string) {
    const context = requests.get(state), identity = accounts[account];
    if (!context || !identity) throw new Error('Invalid fixture request.');
    requests.delete(state);
    const code = randomBytes(32).toString('hex'); codes.set(code, { context, identity });
    return `${origin}/auth/google/callback?${new URLSearchParams({ state, code })}`;
  }
  const provider: GoogleProvider = {
    authorizationUrl(context) { requests.set(context.state, context); return `${origin}/auth/google/test-provider?${new URLSearchParams({ state: context.state })}`; },
    async verify(code, context) {
      stats.verifications++;
      const entry = codes.get(code); codes.delete(code);
      if (!entry || entry.context.nonce !== context.nonce || entry.context.verifier !== context.verifier) throw new Error('Invalid fixture proof.');
      return entry.identity;
    },
  };
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const url = new URL(req.url || '/', origin);
      if (req.method === 'GET' && url.pathname === '/auth/google/test-provider') {
        const state = url.searchParams.get('state');
        if (!state || !requests.has(state)) throw new Error('Invalid fixture state.');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'");
        res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Simulador local de OAuth</title><style>body{font:18px system-ui;max-width:650px;margin:40px auto;padding:20px}select,button{font:inherit;min-height:48px;width:100%;margin:16px 0}</style><main><h1>Simulador local de Google OAuth</h1><p>Somente testes com dados fictícios. Não é o Google e não pede senha ou credenciais reais.</p><form id="consent"><label for="account">Identidade fictícia</label><select id="account">${Object.entries(accounts).map(([id, value]) => `<option value="${id}">${value.email}</option>`).join('')}</select><button>Autorizar conta fictícia</button></form><p id="error" role="alert"></p></main><script>document.querySelector('#consent').addEventListener('submit',async event=>{event.preventDefault();const button=document.querySelector('button');button.disabled=true;try{const response=await fetch('/auth/google/test-provider/authorize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:${JSON.stringify(state)},account:document.querySelector('#account').value})});if(!response.ok)throw Error();const result=await response.json();location.assign(result.url)}catch{document.querySelector('#error').textContent='Falha no simulador local.';button.disabled=false}})</script></html>`);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/auth/google/test-provider/authorize' && req.headers.origin === origin && req.headers['content-type'] === 'application/json') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 4096) throw new Error('Fixture body too large.'); }
        const data = JSON.parse(body);
        const redirect = authorize(data.state, data.account);
        res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ url: redirect })); return;
      }
      res.statusCode = 404; res.end('Fixture não encontrada.');
    } catch { res.statusCode = 400; res.end('Pedido de teste inválido.'); }
  }
  return { provider, authorize, handle, stats };
}
