import { badInput, uuid, version } from '../management/input.js';
import { assessRestrictions, type Candidate, type Restriction } from '../management/restrictions.js';

export function drawInput(body: Record<string, unknown>, executing = false) {
  if (Object.keys(body).some(key => !(executing ? ['version', 'requestId', 'confirmation'] : ['version']).includes(key))) badInput('Há campos não permitidos nesta operação.');
  const expectedVersion = version(body.version);
  if (!executing) return { version: expectedVersion, requestId: null };
  if (body.confirmation !== 'SORTEAR') badInput('Digite SORTEAR para confirmar o sorteio real.');
  return { version: expectedVersion, requestId: uuid(body.requestId) };
}
export function drawReadiness(event: { id: string; name: string; state: string; version: number }, people: (Candidate & { name: string })[], rules: Restriction[]) {
  const validation = assessRestrictions(people, rules);
  const blockers: string[] = [];
  if (event.state !== 'registration_closed') blockers.push('Encerre as inscrições antes de sortear. Você pode fazer isso aqui, no painel do sorteio.');
  if (validation.pendingCount) blockers.push('Resolva todas as participações pendentes: confirme ou registre a recusa antes de sortear. Se já encerrou as inscrições, reabra e revise o prazo para editar.');
  if (validation.status === 'insufficient_participants') blockers.push('Confirme pelo menos duas pessoas participantes.');
  if (validation.status === 'impossible') blockers.push('As restrições impedem um sorteio completo entre os confirmados. Revise as regras.');
  const project = (person: Candidate & { name: string }) => ({ id: person.id, name: person.name });
  return { version: event.version, eventId: event.id, eventName: event.name, ready: blockers.length === 0, blockers, validation,
    confirmed: people.filter(person => person.participating && person.confirmation === 'confirmed').map(project),
    pending: people.filter(person => person.participating && person.confirmation === 'pending').map(project),
    declined: people.filter(person => person.participating && person.confirmation === 'declined').map(project),
    nonParticipants: people.filter(person => !person.participating).map(project) };
}
