import { describe, expect, it, vi } from 'vitest';
import { readLocalConfig } from '../src/config.js';
import { checkHistory, migrate, assertCurrentSchema } from '../src/db/migrate.js';
import { checksum, migrations } from '../src/db/migrations.js';
import type { Sql } from '../src/db/sql.js';

const environment = { V2_DATABASE_HOST: '127.0.0.1', V2_DATABASE_NAME: 'amigo_oculto_v2_dev',
  V2_DATABASE_USER: 'local-fixture', V2_DATABASE_PASSWORD: 'only-a-test-fixture' };
const plan = [{ id: '001_test_only', statements: ['CREATE TABLE fictitious_test (id INT PRIMARY KEY)'] }];

function fixtureSql(history: object[] = [], acquired = 1) {
  const query = vi.fn(async (statement: string): Promise<object[]> => {
    if (statement === 'SELECT DATABASE() AS name') return [{ name: 'amigo_oculto_v2_test_fixture' }];
    if (statement.includes('GET_LOCK')) return [{ acquired }];
    if (statement.startsWith('SELECT id, checksum, state')) return history;
    return [];
  });
  return { sql: { query } as Sql, query };
}

describe('configuração e migrações locais', () => {
  it('Google é desabilitado por padrão e usa callback derivado da origem exata', () => {
    expect(readLocalConfig(environment).google.enabled).toBe(false);
    expect(() => readLocalConfig({ ...environment, V2_GOOGLE_ENABLED: 'true' })).toThrow();
    const config = readLocalConfig({ ...environment, V2_GOOGLE_ENABLED: 'true', V2_GOOGLE_CLIENT_ID: 'fixture.apps.googleusercontent.com',
      V2_GOOGLE_CLIENT_SECRET: 'only-a-fixture-secret', V2_GOOGLE_CONTEXT_KEY: 'c'.repeat(64), V2_GOOGLE_REDIRECT_URI: 'https://evil.invalid' });
    if (!config.google.enabled) throw new Error('Expected fixture configuration.');
    expect(config.google.redirectUri).toBe('http://127.0.0.1:3001/auth/google/callback');
  });
  it('e-mail é desabilitado por padrão e só habilita caixa local com chave explícita', () => {
    expect(readLocalConfig(environment).mail.mode).toBe('disabled');
    expect(() => readLocalConfig({ ...environment, V2_MAIL_MODE: 'smtp' })).toThrow();
    expect(() => readLocalConfig({ ...environment, V2_MAIL_MODE: 'local' })).toThrow();
    expect(readLocalConfig({ ...environment, V2_MAIL_MODE: 'local', V2_MAIL_ENCRYPTION_KEY: 'b'.repeat(64) }).mail.mode).toBe('local');
  });
  it('aceita apenas banco V2 local dedicado, sem fallback para variáveis da V1', () => {
    expect(readLocalConfig(environment).database.database).toBe('amigo_oculto_v2_dev');
    for (const override of [
      { V2_DATABASE_HOST: 'production.example' }, { V2_DATABASE_NAME: 'amigo_oculto_dev' },
      { NODE_ENV: 'production' }, { V2_PORT: '0' }, { V2_DATABASE_NAME: 'amigo_oculto_v2_dev;DROP DATABASE x' },
    ]) expect(() => readLocalConfig({ ...environment, ...override })).toThrow();
    expect(() => readLocalConfig({ DATABASE: 'amigo_oculto_dev', DB_HOST: '127.0.0.1' })).toThrow();
  });
  it('checksum muda quando a migração muda', () => {
    expect(checksum(plan[0])).toHaveLength(64);
    expect(checksum(plan[0])).not.toBe(checksum({ ...plan[0], statements: ['changed'] }));
  });
  it('rejeita histórico alterado, desconhecido, incompleto ou fora de ordem', () => {
    for (const row of [
      { id: plan[0].id, checksum: 'invalid', state: 'applied' as const },
      { id: 'unknown', checksum: checksum(plan[0]), state: 'applied' as const },
      { id: plan[0].id, checksum: checksum(plan[0]), state: 'running' as const },
    ]) expect(() => checkHistory([row], plan)).toThrow();
    const next = { id: '002_test_only', statements: ['second'] };
    expect(() => checkHistory([{ id: next.id, checksum: checksum(next), state: 'applied' }], [...plan, next])).toThrow();
  });
  it('marca execução antes de DDL e conclusão depois, liberando lock', async () => {
    const { sql, query } = fixtureSql();
    await migrate(sql, 'amigo_oculto_v2_test_fixture', plan);
    const statements = query.mock.calls.map(([statement]) => statement);
    expect(statements.findIndex(statement => statement.startsWith('INSERT INTO schema_migrations')))
      .toBeLessThan(statements.indexOf(plan[0].statements[0]));
    expect(statements.findIndex(statement => statement.startsWith('UPDATE schema_migrations')))
      .toBeGreaterThan(statements.indexOf(plan[0].statements[0]));
    expect(statements.at(-1)).toBe('SELECT RELEASE_LOCK(?)');
  });
  it('não reaplica migração concluída', async () => {
    const { sql, query } = fixtureSql([{ id: plan[0].id, checksum: checksum(plan[0]), state: 'applied' }]);
    await migrate(sql, 'amigo_oculto_v2_test_fixture', plan);
    expect(query.mock.calls.some(([statement]) => statement === plan[0].statements[0])).toBe(false);
  });
  it('lock concorrente impede qualquer DDL', async () => {
    const { sql, query } = fixtureSql([], 0);
    await expect(migrate(sql, 'amigo_oculto_v2_test_fixture', plan)).rejects.toThrow();
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('recusa banco estável ou conexão diferente antes de qualquer DDL', async () => {
    const { sql, query } = fixtureSql();
    await expect(migrate(sql, 'amigo_oculto_dev', plan)).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
    await expect(migrate(sql, 'amigo_oculto_v2_dev', plan)).rejects.toThrow();
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('falha de DDL não marca sucesso e libera lock, sem prometer rollback', async () => {
    const { sql, query } = fixtureSql();
    query.mockImplementation(async statement => {
      if (statement === 'SELECT DATABASE() AS name') return [{ name: 'amigo_oculto_v2_test_fixture' }];
      if (statement.includes('GET_LOCK')) return [{ acquired: 1 }];
      if (statement === plan[0].statements[0]) throw new Error('injected DDL failure');
      return [];
    });
    await expect(migrate(sql, 'amigo_oculto_v2_test_fixture', plan)).rejects.toThrow();
    expect(query.mock.calls.some(([statement]) => statement.startsWith('UPDATE schema_migrations'))).toBe(false);
    expect(query.mock.calls.at(-1)?.[0]).toBe('SELECT RELEASE_LOCK(?)');
  });
  it('startup exige schema completo e compatível', async () => {
    const missing = fixtureSql();
    await expect(assertCurrentSchema(missing.sql)).rejects.toThrow();
    const complete = fixtureSql(migrations.map(item => ({ id: item.id, checksum: checksum(item), state: 'applied' })));
    await expect(assertCurrentSchema(complete.sql)).resolves.toBeUndefined();
  });
});
