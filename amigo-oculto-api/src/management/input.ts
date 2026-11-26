import { Temporal } from '@js-temporal/polyfill';
import { displayName, emailAddress, PublicError } from '../identity/security.js';

export const badInput = (message: string): never => { throw new PublicError(400, message); };
export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)) return badInput('Identificador inválido.');
  return value.toLowerCase();
}
export function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 4_000_000_000) return badInput('Atualize o evento antes de salvar.');
  return value;
}
function fields(body: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(body).some(key => !allowed.includes(key))) badInput('Há campos não permitidos nesta operação.');
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') return badInput('Escolha as opções de participação e acesso.');
  return value;
}
export function optionalEmail(value: unknown): string | null {
  return value === '' || value === null || value === undefined ? null : emailAddress(value);
}
export function money(value: unknown): string | null {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{1,8}(\.\d{1,2})?$/.test(value)) return badInput('Informe valores não negativos, com até duas casas decimais.');
  return Number(value).toFixed(2);
}
function date(value: unknown, timezone: string): string | null {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return badInput('Informe data e horário válidos entre 2000 e 2099.');
  try {
    const plain = Temporal.PlainDateTime.from(value, { overflow: 'reject' });
    return plain.toZonedDateTime(timezone, { disambiguation: 'reject' }).toInstant().toString({ smallestUnit: 'millisecond' });
  } catch { return badInput('Data/horário inválido ou ambíguo no fuso escolhido. Ajuste o horário.'); }
}
export function localDate(value: string | null, timezone: string): string {
  return value ? Temporal.Instant.from(value.replace(' ', 'T') + 'Z').toZonedDateTimeISO(timezone).toPlainDateTime().toString({ smallestUnit: 'minute' }) : '';
}
export function eventInput(body: Record<string, unknown>, editing = false) {
  fields(body, ['name', 'timezone', 'exchangeAt', 'confirmationDeadline', 'currency', 'giftMin', 'giftMax', 'instructions', ...(editing ? ['version', 'state'] : [])]);
  const name = displayName(body.name);
  const timezone = body.timezone;
  if (typeof timezone !== 'string' || timezone.length > 64 || !timezone.includes('/')) return badInput('Escolha um fuso horário IANA, como America/Sao_Paulo.');
  try { new Intl.DateTimeFormat('pt-BR', { timeZone: timezone }); } catch { return badInput('Fuso horário inválido.'); }
  const exchangeAt = date(body.exchangeAt, timezone), confirmationDeadline = date(body.confirmationDeadline, timezone);
  if (exchangeAt && confirmationDeadline && confirmationDeadline > exchangeAt) badInput('O prazo de confirmação deve ser anterior ou igual à troca.');
  const giftMin = money(body.giftMin), giftMax = money(body.giftMax);
  if (giftMin && giftMax && Number(giftMin) > Number(giftMax)) badInput('O valor mínimo não pode superar o máximo.');
  const currency = body.currency;
  if (currency !== 'BRL' && currency !== 'USD' && currency !== 'EUR') return badInput('Escolha BRL, USD ou EUR.');
  const instructions = body.instructions ?? '';
  if (typeof instructions !== 'string' || [...instructions].length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(instructions)) return badInput('As instruções devem ter até 4.000 caracteres, sem controles inválidos.');
  const state = editing ? body.state : 'draft';
  if (!['draft', 'registration_open', 'registration_closed'].includes(state as string)) return badInput('Esse estado não está disponível nesta etapa.');
  return { name, timezone, exchangeAt, confirmationDeadline, currency, giftMin, giftMax, instructions: instructions.trim(), state: state as 'draft' | 'registration_open' | 'registration_closed', ...(editing ? { version: version(body.version) } : {}) };
}
export function personInput(body: Record<string, unknown>, editing = false) {
  fields(body, ['name', 'email', 'kind', 'participating', 'confirmation', 'ownAccess', 'guardianIds', 'version', ...(editing ? [] : ['keepInFamily', 'familyPersonId'])]);
  const name = displayName(body.name), email = optionalEmail(body.email);
  if (body.kind !== 'person' && body.kind !== 'dependent') return badInput('Escolha pessoa ou dependente.');
  const participating = bool(body.participating), ownAccess = bool(body.ownAccess);
  if (!['pending', 'confirmed', 'declined'].includes(body.confirmation as string)) return badInput('Escolha a situação da confirmação.');
  if (!participating && body.confirmation !== 'pending') badInput('Quem não participa deve ficar sem confirmação.');
  if (body.kind === 'dependent' && !participating) badInput('Dependentes participam individualmente do evento.');
  if (!Array.isArray(body.guardianIds) || body.guardianIds.length > 10) return badInput('Escolha até dez responsáveis deste evento.');
  const guardianIds = body.guardianIds.map(uuid);
  if (new Set(guardianIds).size !== guardianIds.length || (body.kind === 'person' && guardianIds.length) || (body.kind === 'dependent' && !guardianIds.length)) badInput('Dependentes precisam de pelo menos um responsável, sem repetições.');
  const familyPersonId = !editing && body.familyPersonId ? uuid(body.familyPersonId) : null;
  const keepInFamily = !editing ? bool(body.keepInFamily) : false;
  if (familyPersonId && keepInFamily) badInput('Essa pessoa já está na lista da família.');
  return { name, email, kind: body.kind, participating, ownAccess, confirmation: body.confirmation as 'pending' | 'confirmed' | 'declined', guardianIds, familyPersonId, keepInFamily, version: version(body.version) };
}
