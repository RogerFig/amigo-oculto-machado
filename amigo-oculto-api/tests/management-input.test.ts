import { describe, expect, it } from 'vitest';
import { eventInput, localDate, money, personInput, uuid, version } from '../src/management/input.js';

const guardian = '11111111-1111-4111-8111-111111111111';
const event = { name: 'Natal em família', timezone: 'America/Sao_Paulo', exchangeAt: '2090-12-24T19:00', confirmationDeadline: '2090-12-20T23:00', currency: 'BRL', giftMin: '50', giftMax: '150.50', instructions: 'Uma boa surpresa.\nSem pressa.' };
const person = { name: 'Pessoa assistida', email: '', kind: 'person', participating: true, confirmation: 'pending', ownAccess: true, guardianIds: [], keepInFamily: false, version: 1 };
describe('gerenciamento: validação de entrada', () => {
  it('converte horário do evento para UTC e de volta, sem usar o fuso do dispositivo', () => {
    const input = eventInput(event);
    expect(input.exchangeAt).toBe('2090-12-24T22:00:00.000Z');
    expect(localDate('2090-12-24 22:00:00.000', event.timezone)).toBe(event.exchangeAt);
    expect(input.giftMin).toBe('50.00'); expect(input.state).toBe('draft');
  });
  it.each(['2026-02-30T19:00', '2026-12-24T25:00', '2026-12-24', '2026-12-24T19:00Z', '1999-12-24T19:00'])('recusa datas normalizadas ou fora do formato: %s', exchangeAt => {
    expect(() => eventInput({ ...event, exchangeAt, confirmationDeadline: '' })).toThrow();
  });
  it.each(['2026-03-08T02:30', '2026-11-01T01:30'])('recusa horário inexistente/ambíguo durante DST: %s', exchangeAt => {
    expect(() => eventInput({ ...event, timezone: 'America/New_York', exchangeAt, confirmationDeadline: '' })).toThrow(/ambíguo/);
  });
  it('datas opcionais vazias não viram datas zero no MySQL', () => {
    expect(eventInput({ ...event, exchangeAt: '', confirmationDeadline: '' }).exchangeAt).toBeNull();
    expect(localDate(null, event.timezone)).toBe('');
  });
  it.each([{ timezone: 'Mars/Unknown' }, { timezone: '+03:00' }, { currency: 'XXX' }, { giftMin: '200' }, { instructions: 'a'.repeat(4001) }, { instructions: '\u0000' }, { confirmationDeadline: '2090-12-25T12:00' }, { familyId: guardian }, { state: 'released' }])('recusa configuração inválida ou campos privilegiados: %j', override => {
    expect(() => eventInput({ ...event, ...override })).toThrow();
  });
  it.each(['-1', '1.001', '1e2', '1,50', '100000000', 'Infinity', 5, NaN])('recusa valor monetário inválido: %s', value => expect(() => money(value)).toThrow());
  it('edição exige versão e não aceita saltar para sorteado/liberado', () => {
    expect(eventInput({ ...event, version: 1, state: 'registration_open' }, true).state).toBe('registration_open');
    expect(() => eventInput({ ...event, state: 'released', version: 1 }, true)).toThrow();
    expect(() => eventInput({ ...event, state: 'draft', version: '1' }, true)).toThrow();
  });
  it('permite cadastro sem conta/e-mail e contato compartilhado', () => {
    expect(personInput(person).email).toBeNull();
    expect(personInput({ ...person, email: 'Shared@Example.invalid', keepInFamily: true }).email).toBe('shared@example.invalid');
  });
  it('responsável pode estar fora do sorteio e dependente tem acesso próprio explícito', () => {
    expect(personInput({ ...person, participating: false }).participating).toBe(false);
    expect(personInput({ ...person, kind: 'dependent', guardianIds: [guardian], ownAccess: false }).ownAccess).toBe(false);
  });
  it.each([{ kind: 'dependent' }, { kind: 'dependent', participating: false, guardianIds: [guardian] }, { kind: 'dependent', guardianIds: [guardian, guardian] }, { guardianIds: [guardian] }, { guardianIds: ['invalid'] }, { participating: false, confirmation: 'confirmed' }, { ownAccess: 'true' }, { email: 'invalid' }, { userId: guardian }, { keepInFamily: true, familyPersonId: guardian }])('recusa relações/contatos inválidos: %j', override => {
    expect(() => personInput({ ...person, ...override })).toThrow();
  });
  it('edição não pode alterar vínculo familiar ou promover contas', () => {
    const { keepInFamily: _unused, ...edit } = person;
    expect(() => personInput(edit, true)).not.toThrow();
    expect(() => personInput(person, true)).toThrow();
    expect(() => personInput({ ...edit, role: 'organizer' }, true)).toThrow();
  });
  it('normaliza UUIDs e exige versões inteiras positivas', () => {
    expect(uuid(guardian)).toBe(guardian);
    for (const input of [0, -1, 1.1, '1', null, Infinity]) expect(() => version(input)).toThrow();
    for (const input of ['other', undefined, `${guardian}/`, 42]) expect(() => uuid(input)).toThrow();
  });
});
