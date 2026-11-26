import { describe, expect, it } from 'vitest';
import { assessRestrictions, planRestrictions, restrictionInput, type Restriction } from '../src/management/restrictions.js';

const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
const people = ids.map(id => ({ id, participating: true, confirmation: 'confirmed' }));
const custom = { version: 1, action: 'add', template: 'custom', giverId: ids[0], recipientId: ids[1], reciprocal: false };

describe('restrições: entrada e modelos', () => {
  it('distingue direção única e regra recíproca', () => {
    expect(restrictionInput(custom).rules).toEqual([{ giverId: ids[0], recipientId: ids[1] }]);
    expect(restrictionInput({ ...custom, reciprocal: true }).rules).toHaveLength(2);
  });
  it('casal gera exatamente duas direções; mesma casa gera n*(n-1)', () => {
    expect(restrictionInput({ version: 1, action: 'add', template: 'couple', memberIds: ids.slice(0, 2) }).rules).toHaveLength(2);
    const household = restrictionInput({ version: 1, action: 'add', template: 'household', memberIds: ids });
    expect(household.rules).toHaveLength(12);
    expect(household.rules.every(rule => rule.giverId !== rule.recipientId)).toBe(true);
  });
  it.each([{ giverId: ids[1] }, { reciprocal: 'true' }, { version: '1' }, { action: 'replace' }, { template: 'unknown' }, { giverId: 'other-event' }, { role: 'organizer' }, { acknowledgeImpossible: false }])('recusa corpo inválido de prévia: %j', override => {
    expect(() => restrictionInput({ ...custom, ...override })).toThrow();
  });
  it.each([{ template: 'couple', memberIds: ids }, { template: 'couple', memberIds: [ids[0]] }, { template: 'household', memberIds: [ids[0], ids[0]] }, { template: 'household', memberIds: Array(21).fill(ids[0]) }, { template: 'household', memberIds: ids, action: 'remove' }, { template: 'household', memberIds: ids, address: 'not-collected' }])('recusa modelo inválido: %j', override => {
    expect(() => restrictionInput({ version: 1, action: 'add', ...override })).toThrow();
  });
  it('salvamento exige confirmação de revisão tipada', () => {
    expect(() => restrictionInput(custom, true)).toThrow();
    expect(() => restrictionInput({ ...custom, acknowledgeImpossible: 'false' }, true)).toThrow();
    expect(restrictionInput({ ...custom, acknowledgeImpossible: false }, true).acknowledgeImpossible).toBe(false);
  });
  it('deduplica modelos sem substituir regras existentes e remove só as direções pedidas', () => {
    const pair = restrictionInput({ ...custom, reciprocal: true }).rules;
    const initial = JSON.stringify(pair);
    expect(planRestrictions(pair, pair, 'add', people).unchanged).toBe(2);
    const removal = planRestrictions(pair, [pair[0]], 'remove', people);
    expect(removal.removals).toEqual([pair[0]]); expect(removal.validation.ruleCount).toBe(1);
    expect(JSON.stringify(pair)).toBe(initial);
  });
  it('exige inscrições participantes do mesmo evento e impõe quota sem truncar regras', () => {
    expect(() => planRestrictions([], [{ giverId: ids[0], recipientId: 'external' }], 'add', people)).toThrow();
    expect(() => planRestrictions([], [{ giverId: ids[0], recipientId: ids[1] }], 'add', people.map(p => ({ ...p, participating: false })))).toThrow();
    const full = Array.from({ length: 2000 }, (_, i) => ({ giverId: `fixture-${i}`, recipientId: 'fixture-target' }));
    expect(() => planRestrictions(full, restrictionInput(custom).rules, 'add', people)).toThrow(/2.000/);
  });
});

describe('viabilidade sem sorteio ou revelação', () => {
  it('não inclui pendentes, recusados ou responsáveis fora do sorteio', () => {
    const result = assessRestrictions([{ ...people[0], confirmation: 'pending' }, { ...people[1], confirmation: 'declined' }, { ...people[2], participating: false }, people[3]], [{ giverId: ids[0], recipientId: ids[3] }]);
    expect(result).toEqual({ status: 'insufficient_participants', confirmedCount: 1, pendingCount: 1, declinedCount: 1, ruleCount: 1, inactiveRuleCount: 1 });
    expect(assessRestrictions([], []).status).toBe('insufficient_participants');
  });
  it('dois confirmados são possíveis sem restrições, impossíveis com uma direção bloqueada', () => {
    expect(assessRestrictions(people.slice(0, 2), []).status).toBe('possible');
    expect(assessRestrictions(people.slice(0, 2), restrictionInput(custom).rules).status).toBe('impossible');
  });
  it('detecta impossibilidade global mesmo quando cada pessoa tem alguma opção', () => {
    const allowed = new Map([[ids[0], [ids[3]]], [ids[1], [ids[3]]], [ids[2], [ids[0], ids[1]]], [ids[3], [ids[2]]]]);
    const rules = ids.flatMap(giverId => ids.filter(recipientId => recipientId !== giverId && !allowed.get(giverId)!.includes(recipientId)).map(recipientId => ({ giverId, recipientId })));
    expect(assessRestrictions(people, rules).status).toBe('impossible');
  });
  it('confere todos os 4096 grafos direcionais com quatro participantes contra busca exaustiva', () => {
    const candidates = ids.flatMap(giverId => ids.filter(recipientId => recipientId !== giverId).map(recipientId => ({ giverId, recipientId })));
    function brute(rules: Restriction[], giver = 0, used = new Set<string>()): boolean {
      if (giver === ids.length) return true;
      for (const recipientId of ids) if (recipientId !== ids[giver] && !used.has(recipientId) && !rules.some(rule => rule.giverId === ids[giver] && rule.recipientId === recipientId)) {
        used.add(recipientId); if (brute(rules, giver + 1, used)) return true; used.delete(recipientId);
      }
      return false;
    }
    for (let mask = 0; mask < 4096; mask++) {
      const rules = candidates.filter((_, index) => mask & (1 << index));
      expect(assessRestrictions(people, rules).status === 'possible').toBe(brute(rules));
    }
  });
  it('suporta o limite local de 500 pessoas sem retornar pares ou mudar entradas', () => {
    const large = Array.from({ length: 500 }, (_, i) => ({ id: `fixture-${i}`, participating: true, confirmation: 'confirmed' }));
    const before = JSON.stringify(large), result = assessRestrictions(large, []);
    expect(result.status).toBe('possible');
    expect(Object.keys(result).sort()).toEqual(['status', 'confirmedCount', 'pendingCount', 'declinedCount', 'ruleCount', 'inactiveRuleCount'].sort());
    expect(JSON.stringify(large)).toBe(before);
  });
});
