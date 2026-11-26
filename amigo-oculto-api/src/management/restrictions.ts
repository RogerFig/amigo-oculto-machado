import { PublicError } from '../identity/security.js';
import { badInput, uuid, version } from './input.js';
import { findCompleteMatching } from '../draw/matching.js';

export type Restriction = { giverId: string; recipientId: string };
export type Candidate = { id: string; participating: number | boolean; confirmation: string };
export type Assessment = { status: 'possible' | 'impossible' | 'insufficient_participants'; confirmedCount: number; pendingCount: number; declinedCount: number; ruleCount: number; inactiveRuleCount: number };
export const restrictionKey = (rule: Restriction) => `${rule.giverId}:${rule.recipientId}`;
export function restrictionInput(body: Record<string, unknown>, applying = false) {
  const common = ['version', 'action', 'template'];
  if (body.template === 'custom') common.push('giverId', 'recipientId', 'reciprocal');
  else if (body.template === 'couple' || body.template === 'household') common.push('memberIds');
  else badInput('Escolha regra personalizada, casal ou mesma casa.');
  if (applying) common.push('acknowledgeImpossible');
  if (Object.keys(body).some(key => !common.includes(key))) badInput('Há campos não permitidos nesta operação.');
  if (body.action !== 'add' && body.action !== 'remove') return badInput('Escolha adicionar ou remover regras.');
  if (body.action === 'remove' && body.template !== 'custom') badInput('Remova regras explicitamente pela opção personalizada.');
  let rules: Restriction[];
  if (body.template === 'custom') {
    const giverId = uuid(body.giverId), recipientId = uuid(body.recipientId);
    if (giverId === recipientId) badInput('Ninguém pode tirar a si mesmo; essa proteção já é automática.');
    if (typeof body.reciprocal !== 'boolean') badInput('Informe se a regra vale nos dois sentidos.');
    rules = [{ giverId, recipientId }];
    if (body.reciprocal) rules.push({ giverId: recipientId, recipientId: giverId });
  } else {
    if (!Array.isArray(body.memberIds) || body.memberIds.length < 2 || body.memberIds.length > (body.template === 'couple' ? 2 : 20)) return badInput('Selecione duas pessoas para casal ou de duas a vinte para mesma casa.');
    const members = body.memberIds.map(uuid);
    if (new Set(members).size !== members.length) badInput('Escolha pessoas diferentes para o modelo.');
    rules = members.flatMap(giverId => members.filter(id => id !== giverId).map(recipientId => ({ giverId, recipientId })));
  }
  if (applying && typeof body.acknowledgeImpossible !== 'boolean') badInput('Confirme a revisão das regras antes de salvar.');
  return { version: version(body.version), action: body.action as 'add' | 'remove', rules, acknowledgeImpossible: body.acknowledgeImpossible === true };
}

export function planRestrictions(current: Restriction[], requested: Restriction[], action: 'add' | 'remove', people: Candidate[]) {
  const participants = new Set(people.filter(person => person.participating).map(person => person.id));
  if (requested.some(rule => !participants.has(rule.giverId) || !participants.has(rule.recipientId))) {
    throw new PublicError(409, 'Escolha participantes deste evento. Pessoas somente responsáveis não entram nas restrições de sorteio.');
  }
  const saved = new Map(current.map(rule => [restrictionKey(rule), rule]));
  const additions: Restriction[] = [], removals: Restriction[] = [];
  for (const rule of requested) {
    const key = restrictionKey(rule);
    if (action === 'add' && !saved.has(key)) { saved.set(key, rule); additions.push(rule); }
    if (action === 'remove' && saved.has(key)) { saved.delete(key); removals.push(rule); }
  }
  if (saved.size > 2000) throw new PublicError(409, 'Limite local de 2.000 regras direcionais por evento atingido. Revise as regras existentes.');
  return { additions, removals, unchanged: requested.length - additions.length - removals.length, validation: assessRestrictions(people, [...saved.values()]) };
}

// Deterministic Hopcroft–Karp feasibility check. It does not draw, randomize,
// return, persist or log a matching. Pending/declined people are never included.
export function assessRestrictions(people: Candidate[], restrictions: Restriction[]): Assessment {
  const ids = people.filter(person => person.participating && person.confirmation === 'confirmed').map(person => person.id);
  const confirmed = new Set(ids);
  const result: Assessment = { status: 'insufficient_participants', confirmedCount: ids.length,
    pendingCount: people.filter(person => person.participating && person.confirmation === 'pending').length,
    declinedCount: people.filter(person => person.participating && person.confirmation === 'declined').length,
    ruleCount: restrictions.length, inactiveRuleCount: restrictions.filter(rule => !confirmed.has(rule.giverId) || !confirmed.has(rule.recipientId)).length };
  if (ids.length < 2) return result;
  return { ...result, status: findCompleteMatching(ids, restrictions) ? 'possible' : 'impossible' };
}
