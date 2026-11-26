import { describe, expect, it } from 'vitest';
import { assertCompleteMatching, findCompleteMatching, generateDraw } from '../src/draw/matching.js';
import { drawInput, drawReadiness } from '../src/draw/readiness.js';

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
const event = { id: ids[0], name: 'Evento fictício', state: 'registration_closed', version: 5 };
const people = ids.map((id, i) => ({ id, name: `Pessoa fictícia ${i}`, participating: true, confirmation: 'confirmed' }));
const body = { version: 5, requestId: ids[3], confirmation: 'SORTEAR' };
describe('sorteio: pré-requisitos e confirmação explícita', () => {
  it('prévia só aceita revisão, execução exige frase exata e UUID de solicitação', () => {
    expect(drawInput({ version: 5 })).toEqual({ version: 5, requestId: null });
    expect(drawInput(body, true)).toEqual({ version: 5, requestId: ids[3] });
    expect(() => drawInput(body)).toThrow();
  });
  it.each([{ confirmation: 'sortear' }, { confirmation: ' SORTEAR' }, { confirmation: true }, { confirmation: '' }, { requestId: 'invalid' }, { version: '5' }, { pairs: [] }, { seed: 123 }, { acknowledgeImpossible: true }, { state: 'released' }])('execução recusa campos não autorizados ou inválidos: %j', override => {
    expect(() => drawInput({ ...body, ...override }, true)).toThrow();
  });
  it.each(['draft', 'registration_open', 'drawn', 'released', 'closed', 'cancelled'])('só aceita inscrições encerradas, não %s', state => {
    expect(drawReadiness({ ...event, state }, people, []).ready).toBe(false);
  });
  it('bloqueia pendentes mesmo com outros confirmados e distingue exclusões', () => {
    const preview = drawReadiness(event, [...people, { id: 'pending', name: 'Pendente', participating: true, confirmation: 'pending' }, { id: 'declined', name: 'Recusa', participating: true, confirmation: 'declined' }, { id: 'guardian', name: 'Responsável', participating: false, confirmation: 'pending' }], []);
    expect(preview.ready).toBe(false); expect(preview.confirmed).toHaveLength(4);
    expect(preview.pending).toHaveLength(1); expect(preview.declined).toHaveLength(1); expect(preview.nonParticipants).toHaveLength(1);
    expect(preview).not.toHaveProperty('pairs'); expect(preview).not.toHaveProperty('recipients');
  });
  it('é viável com pelo menos dois confirmados, sem incluir recusados/responsáveis', () => {
    const preview = drawReadiness(event, [...people.slice(0, 2), { ...people[2], confirmation: 'declined' }, { ...people[3], participating: false, confirmation: 'pending' }], []);
    expect(preview.ready).toBe(true); expect(preview.confirmed.map(p => p.id)).toEqual(ids.slice(0, 2));
    expect(drawReadiness(event, people.slice(0, 1), []).ready).toBe(false);
  });
  it('reconhecer configuração intermediária impossível não a torna sorteável', () => {
    expect(drawReadiness(event, people.slice(0, 2), [{ giverId: ids[0], recipientId: ids[1] }]).ready).toBe(false);
  });
});
describe('matching privado com aleatoriedade criptográfica', () => {
  it('gera atribuição completa sem alterar entradas ou ignorar restrições', () => {
    const rules = [{ giverId: ids[0], recipientId: ids[1] }], before = JSON.stringify({ ids, rules });
    for (let i = 0; i < 50; i++) assertCompleteMatching(ids, rules, generateDraw(ids, rules)!);
    expect(JSON.stringify({ ids, rules })).toBe(before);
  });
  it('todos os grafos de quatro participantes mantêm a viabilidade após embaralhar', () => {
    const edges = ids.flatMap(giverId => ids.filter(recipientId => recipientId !== giverId).map(recipientId => ({ giverId, recipientId })));
    for (let mask = 0; mask < 4096; mask++) {
      const rules = edges.filter((_, index) => mask & (1 << index)), result = generateDraw(ids, rules, () => 0);
      expect(Boolean(result)).toBe(Boolean(findCompleteMatching(ids, rules)));
      if (result) assertCompleteMatching(ids, rules, result);
    }
  });
  it('impossibilidade ou quantidade insuficiente nunca retorna pares parciais', () => {
    expect(generateDraw([], [])).toBeNull(); expect(generateDraw(ids.slice(0, 1), [])).toBeNull();
    expect(generateDraw(ids.slice(0, 2), [{ giverId: ids[0], recipientId: ids[1] }])).toBeNull();
  });
  it.each([{ pairs: [{ giverId: ids[0], recipientId: ids[0] }] }, { pairs: [{ giverId: ids[0], recipientId: 'foreign' }] }, { pairs: [] }])('validação independente recusa pares incompletos/inválidos', ({ pairs }) => {
    expect(() => assertCompleteMatching(ids, [], pairs)).toThrow();
  });
  it('recusa duplicidade de participantes, destinatários, fonte aleatória inválida e limite excedido', () => {
    expect(() => generateDraw([ids[0], ids[0]], [])).toThrow();
    expect(() => generateDraw(ids, [], n => n)).toThrow();
    const invalid = ids.map(giverId => ({ giverId, recipientId: ids[1] }));
    expect(() => assertCompleteMatching(ids, [], invalid)).toThrow();
    expect(() => generateDraw(Array.from({ length: 501 }, (_, i) => `fixture-${i}`), [])).toThrow();
  });
  it('gera matching completo no limite local de 500 pessoas', () => {
    const large = Array.from({ length: 500 }, (_, i) => `fixture-${i}`);
    const result = generateDraw(large, [])!;
    expect(result).toHaveLength(500); assertCompleteMatching(large, [], result);
  });
});
