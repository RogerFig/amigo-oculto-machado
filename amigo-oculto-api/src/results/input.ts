import { badInput, uuid, version } from '../management/input.js';
import { validToken } from '../identity/security.js';

function fields(body: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(body).some(key => !allowed.includes(key))) badInput('Há campos não permitidos nesta operação.');
}
export function releaseInput(body: Record<string, unknown>) {
  fields(body, ['version', 'drawId', 'confirmation']);
  if (body.confirmation !== 'LIBERAR') badInput('Digite LIBERAR para confirmar a liberação dos resultados.');
  return { version: version(body.version), drawId: uuid(body.drawId) };
}
export function grantInput(body: Record<string, unknown>) {
  fields(body, ['version', 'drawId', 'participantId', 'recipientId', 'kind', 'expectedGeneration', 'confirmation']);
  if (body.confirmation !== 'AUTORIZAR') badInput('Confirme explicitamente quem poderá consultar este resultado.');
  if (body.kind !== 'self' && body.kind !== 'guardian') return badInput('Escolha acesso próprio ou de responsável.');
  const expectedGeneration = body.expectedGeneration === null ? null : version(body.expectedGeneration);
  const participantId = uuid(body.participantId), recipientId = uuid(body.recipientId);
  if ((body.kind === 'self') !== (participantId === recipientId)) badInput('Destinatário incompatível com o tipo de acesso.');
  return { version: version(body.version), drawId: uuid(body.drawId), participantId, recipientId, kind: body.kind as 'self' | 'guardian', expectedGeneration };
}
export function revokeInput(body: Record<string, unknown>) {
  fields(body, ['version', 'drawId', 'generation', 'confirmation']);
  if (body.confirmation !== 'REVOGAR') badInput('Confirme a revogação deste acesso.');
  return { version: version(body.version), drawId: uuid(body.drawId), generation: version(body.generation) };
}
export function linkInput(body: Record<string, unknown>, action: 'inspect' | 'reveal' | 'claim') {
  fields(body, action === 'inspect' ? ['token'] : ['token', 'confirmation']);
  if (!validToken(body.token)) return badInput('Link de resultado inválido. Reabra o link privado original.');
  if (action !== 'inspect' && body.confirmation !== (action === 'claim' ? 'VINCULAR' : 'REVELAR')) badInput('Confirme a ação solicitada.');
  return body.token;
}
export function revealInput(body: Record<string, unknown>) {
  fields(body, ['confirmation']);
  if (body.confirmation !== 'REVELAR') badInput('Confirme a revelação do seu resultado.');
}
