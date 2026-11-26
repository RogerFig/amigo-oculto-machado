import { describe, expect, it } from 'vitest';
import { grantInput, linkInput, releaseInput, revealInput, revokeInput } from '../src/results/input.js';

const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const release = { version: 4, drawId: a, confirmation: 'LIBERAR' };
const grant = { ...release, confirmation: 'AUTORIZAR', participantId: a, recipientId: a, kind: 'self', expectedGeneration: null };
describe('liberação e credenciais individuais: entradas estritas', () => {
  it('liberação exige versão, sorteio e confirmação exata', () => { expect(releaseInput(release)).toEqual({ version: 4, drawId: a }); });
  it.each([{ confirmation: 'liberar' }, { confirmation: ' LIBERAR' }, { confirmation: true }, { version: 0 }, { version: '4' }, { drawId: 'invalid' }, { token: 'a'.repeat(64) }])('recusa liberação inválida %j', patch => { expect(() => releaseInput({ ...release, ...patch })).toThrow(); });
  it('acesso próprio e delegação não são intercambiáveis; geração é explícita', () => {
    expect(grantInput(grant)).toMatchObject({ kind: 'self', expectedGeneration: null });
    expect(grantInput({ ...grant, kind: 'guardian', recipientId: b, expectedGeneration: 2 })).toMatchObject({ kind: 'guardian', expectedGeneration: 2 });
    expect(() => grantInput({ ...grant, kind: 'guardian' })).toThrow();
    expect(() => grantInput({ ...grant, recipientId: b })).toThrow();
    expect(() => grantInput({ ...grant, expectedGeneration: undefined })).toThrow();
  });
  it.each([{ kind: 'admin' }, { userId: b }, { expectedGeneration: 0 }, { confirmation: 'AUTORIZO' }, { result: b }])('recusa autorização inválida %j', patch => { expect(() => grantInput({ ...grant, ...patch })).toThrow(); });
  it('revogação exige geração e confirmação explícitas', () => {
    expect(revokeInput({ ...release, generation: 2, confirmation: 'REVOGAR' })).toMatchObject({ generation: 2 });
    expect(() => revokeInput({ ...release, generation: 2 })).toThrow();
    expect(() => revokeInput({ ...release, generation: null, confirmation: 'REVOGAR' })).toThrow();
  });
  it('inspecionar nunca é revelar nem vincular', () => {
    const token = 'a'.repeat(64);
    expect(linkInput({ token }, 'inspect')).toBe(token);
    expect(() => linkInput({ token, confirmation: 'REVELAR' }, 'inspect')).toThrow();
    expect(() => linkInput({ token }, 'reveal')).toThrow();
    expect(() => linkInput({ token, confirmation: 'REVELAR' }, 'claim')).toThrow();
    expect(linkInput({ token, confirmation: 'VINCULAR' }, 'claim')).toBe(token);
    expect(linkInput({ token, confirmation: 'REVELAR' }, 'reveal')).toBe(token);
  });
  it.each(['', 'invalid', 'a'.repeat(63), 'A'.repeat(64), null])('recusa bearer malformado %j', token => { expect(() => linkInput({ token }, 'inspect')).toThrow(); });
  it('consulta autenticada não aceita outros destinatários/IDs no corpo', () => {
    expect(() => revealInput({ confirmation: 'REVELAR' })).not.toThrow();
    expect(() => revealInput({ confirmation: 'REVELAR', participantId: b })).toThrow();
    expect(() => revealInput({})).toThrow();
  });
});
