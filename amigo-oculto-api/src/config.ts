import { fileURLToPath } from 'node:url';

export type LocalConfig = {
  port: number;
  origin: string;
  mail: { mode: 'disabled' } | { mode: 'local'; key: string; directory: string };
  google: { enabled: false } | { enabled: true; clientId: string; clientSecret: string; key: string; redirectUri: string };
  database: { host: string; port: number; database: string; user: string; password: string };
};

export function readLocalConfig(env: NodeJS.ProcessEnv): LocalConfig {
  const host = env.V2_DATABASE_HOST;
  const database = env.V2_DATABASE_NAME;
  const port = Number(env.V2_PORT || 3001);
  const databasePort = Number(env.V2_DATABASE_PORT || 3306);
  const origin = env.V2_APP_ORIGIN || `http://127.0.0.1:${port}`;
  const parsedOrigin = new URL(origin);
  if (parsedOrigin.origin !== origin || parsedOrigin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(parsedOrigin.hostname)) {
    throw new Error('Configure uma origem HTTP local exata para a V2.');
  }
  if (env.NODE_ENV === 'production') throw new Error('A API V2 ainda não está habilitada para produção.');
  if (host !== '127.0.0.1' && host !== 'localhost') throw new Error('A base V2 deve ser local nesta etapa.');
  if (!database || !/^amigo_oculto_v2_(dev|test_[a-z0-9_]+)$/.test(database)) {
    throw new Error('Use um banco V2 local separado da versão estável.');
  }
  if (!env.V2_DATABASE_USER || !env.V2_DATABASE_PASSWORD || env.V2_DATABASE_PASSWORD.startsWith('replace-')) {
    throw new Error('Configure credenciais locais exclusivas para a V2.');
  }
  if (![port, databasePort].every(value => Number.isInteger(value) && value > 0 && value <= 65535)) {
    throw new Error('Portas locais inválidas.');
  }
  const mailMode = env.V2_MAIL_MODE || 'disabled';
  if (!['disabled', 'local'].includes(mailMode)) throw new Error('Somente caixa local de e-mail é suportada nesta etapa.');
  if (mailMode === 'local' && !/^[a-f0-9]{64}$/.test(env.V2_MAIL_ENCRYPTION_KEY || '')) throw new Error('Configure V2_MAIL_ENCRYPTION_KEY com 32 bytes aleatórios em hexadecimal.');
  const mail: LocalConfig['mail'] = mailMode === 'local'
    ? { mode: 'local', key: env.V2_MAIL_ENCRYPTION_KEY!, directory: fileURLToPath(new URL('../.local-mail/', import.meta.url)) }
    : { mode: 'disabled' };
  const googleEnabled = env.V2_GOOGLE_ENABLED || 'false';
  if (!['true', 'false'].includes(googleEnabled)) throw new Error('V2_GOOGLE_ENABLED deve ser true ou false.');
  if (googleEnabled === 'true' && (!/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(env.V2_GOOGLE_CLIENT_ID || '')
    || !env.V2_GOOGLE_CLIENT_SECRET || env.V2_GOOGLE_CLIENT_SECRET.length < 16 || /[\s\u0000-\u001f]/.test(env.V2_GOOGLE_CLIENT_SECRET)
    || !/^[a-f0-9]{64}$/.test(env.V2_GOOGLE_CONTEXT_KEY || ''))) throw new Error('Configure credenciais Google e chave de contexto locais explícitas.');
  const google: LocalConfig['google'] = googleEnabled === 'true'
    ? { enabled: true, clientId: env.V2_GOOGLE_CLIENT_ID!, clientSecret: env.V2_GOOGLE_CLIENT_SECRET!, key: env.V2_GOOGLE_CONTEXT_KEY!, redirectUri: `${origin}/auth/google/callback` }
    : { enabled: false };
  return { port, origin, mail, google, database: { host, port: databasePort, database, user: env.V2_DATABASE_USER, password: env.V2_DATABASE_PASSWORD } };
}
