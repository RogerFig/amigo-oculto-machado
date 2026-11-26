import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EventPerson, FamilyPerson, PersonInput } from './api';

export const confirmations = { pending: 'Pendente de confirmação', confirmed: 'Confirmada pelo organizador', declined: 'Recusada' };
export function PersonForm({ initial, people, directory, version, busy, onSave, onCancel }: { initial?: EventPerson; people: EventPerson[]; directory: FamilyPerson[]; version: number; busy: boolean; onSave: (input: PersonInput) => Promise<boolean>; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name || ''), [email, setEmail] = useState(initial?.email || '');
  const [kind, setKind] = useState<'person' | 'dependent'>(initial?.kind || 'person');
  const [participating, setParticipating] = useState(initial?.participating ?? true);
  const [confirmation, setConfirmation] = useState<EventPerson['confirmation']>(initial?.confirmation || 'pending');
  const [ownAccess, setOwnAccess] = useState(initial?.ownAccess ?? true);
  const [guardianIds, setGuardianIds] = useState(initial?.guardianIds || []);
  const [familyPersonId, setFamilyPersonId] = useState(''), [keepInFamily, setKeepInFamily] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  useEffect(() => { nameField.current?.focus(); }, []);
  const guardians = people.filter(person => person.kind === 'person' && person.id !== initial?.id);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) await onSave({ name, email, kind, participating, confirmation, ownAccess, guardianIds: kind === 'dependent' ? guardianIds : [], version,
      ...(!initial ? { familyPersonId: familyPersonId || null, keepInFamily: !familyPersonId && keepInFamily } : {}) });
  }
  return <section className="management-editor" aria-labelledby="person-form-title"><h3 id="person-form-title">{initial ? `Editar ${initial.name}` : 'Adicionar pessoa ao evento'}</h3>
    <p className="field-help">Não cria conta, senha ou permissão de organização. Contatos podem ser compartilhados entre familiares; não unimos pessoas por e-mail.</p>
    <form className="management-form" onSubmit={submit} aria-busy={busy}><fieldset disabled={busy}>
      {!initial && <><label htmlFor="person-source">De onde vem este cadastro?</label><select id="person-source" value={familyPersonId} onChange={e => { const id = e.target.value; setFamilyPersonId(id); const saved = directory.find(person => person.id === id); setName(saved?.name || ''); setEmail(saved?.email || ''); setKeepInFamily(false); }}><option value="">Novo cadastro</option>{directory.filter(saved => !people.some(person => person.familyPersonId === saved.id)).map(person => <option key={person.id} value={person.id}>{person.name} — lista da família</option>)}</select></>}
      <label htmlFor="person-name">Nome da pessoa</label><input ref={nameField} id="person-name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} />
      <label htmlFor="person-email">E-mail de contato (opcional)</label><input id="person-email" type="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} />
      <label htmlFor="person-kind">Tipo de cadastro</label><select id="person-kind" value={kind} onChange={e => { const next = e.target.value as typeof kind; setKind(next); setOwnAccess(next === 'person'); if (next === 'dependent') setParticipating(true); }}><option value="person">Pessoa sem dependência</option><option value="dependent">Dependente (criança ou adulto)</option></select>
      {kind === 'person' ? <label className="management-check"><input type="checkbox" checked={participating} onChange={e => { setParticipating(e.target.checked); if (!e.target.checked) setConfirmation('pending'); }} />Participa do amigo oculto</label> : <p className="field-help">Dependentes participam individualmente. Responsabilidade não cria restrição de sorteio.</p>}
      {!participating && <p className="field-help">Esta pessoa pode ser responsável sem participar do sorteio.</p>}
      {participating && <><label htmlFor="person-confirmation">Confirmação de participação</label><select id="person-confirmation" value={confirmation} onChange={e => setConfirmation(e.target.value as typeof confirmation)}>{Object.entries(confirmations).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select><p className="field-help">A confirmação ou recusa assistida registra o organizador que a informou.</p></>}
      {kind === 'dependent' && <fieldset className="guardian-options"><legend>Responsáveis neste evento (de 1 a 10)</legend><p className="field-help">Cada responsável poderá conhecer o resultado deste dependente quando o acesso for implementado. Não altera os acessos próprios ou de outros dependentes.</p>
        {guardians.length ? guardians.map(person => <label key={person.id} className="management-check"><input type="checkbox" checked={guardianIds.includes(person.id)} onChange={e => setGuardianIds(current => e.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))} />{person.name}</label>) : <p className="field-help">Cadastre primeiro uma pessoa sem dependência como responsável. Ela não precisa participar do sorteio.</p>}
        <label className="management-check"><input type="checkbox" checked={ownAccess} onChange={e => setOwnAccess(e.target.checked)} />Permitir também acesso próprio do dependente</label>
      </fieldset>}
      {!initial && !familyPersonId && <label className="management-check"><input type="checkbox" checked={keepInFamily} onChange={e => setKeepInFamily(e.target.checked)} />Manter na lista da família para outros eventos</label>}
      <p className="field-help">{initial || familyPersonId ? 'Alterações valem somente neste evento, sem atualizar a lista da família ou outros eventos.' : 'Sem marcar essa opção, o cadastro fica só neste evento.'} A opção de acesso é apenas preparação: ainda não gera links, resultados ou e-mails.</p>
      <div className="management-actions"><button className="button primary" disabled={kind === 'dependent' && guardianIds.length === 0}>{busy ? 'Salvando…' : initial ? 'Salvar pessoa' : 'Adicionar pessoa'}</button><button className="button secondary" type="button" onClick={onCancel}>Cancelar edição da pessoa</button></div>
    </fieldset></form>
  </section>;
}
