import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EventDetail, Restriction, RestrictionAssessment, RestrictionChange, RestrictionPreview } from './api';

export function RestrictionValidation({ assessment, preview = false }: { assessment: RestrictionAssessment; preview?: boolean }) {
  return <div className={`restriction-validation ${assessment.status === 'impossible' ? 'restriction-warning' : ''}`}>
    <h4>{preview ? 'Verificação da configuração proposta' : 'Verificação das regras salvas'}</h4>
    <p>{assessment.status === 'possible' ? 'As regras permitem uma atribuição completa entre os participantes confirmados.' : assessment.status === 'impossible' ? 'As regras impedem uma atribuição completa entre os participantes confirmados. Revise as restrições ou as confirmações.' : 'São necessários pelo menos dois participantes confirmados para verificar a viabilidade.'}</p>
    <p>{assessment.confirmedCount} confirmados · {assessment.pendingCount} pendentes · {assessment.declinedCount} recusados · {assessment.ruleCount} regras direcionais, das quais {assessment.inactiveRuleCount} não envolvem dois confirmados neste momento.</p>
    <p className="field-help">Esta verificação não realiza sorteio nem mostra pares. Considera somente confirmados na revisão consultada; mudanças de pessoas, confirmações ou regras exigem nova verificação. Não significa que resultados estejam disponíveis.</p>
  </div>;
}

export function RestrictionPanel({ detail, busy, disabled, onPreview, onSave, onClose }: { detail: EventDetail; busy: boolean; disabled: boolean; onPreview: (input: RestrictionChange) => Promise<RestrictionPreview | null>; onSave: (input: RestrictionChange, acknowledged: boolean) => Promise<boolean>; onClose: () => void }) {
  const [action, setAction] = useState<'add' | 'remove'>('add'), [template, setTemplate] = useState<'custom' | 'couple' | 'household'>('custom');
  const [giver, setGiver] = useState(''), [recipient, setRecipient] = useState(''), [reciprocal, setReciprocal] = useState(false), [members, setMembers] = useState<string[]>([]);
  const [review, setReview] = useState<{ input: RestrictionChange; preview: RestrictionPreview } | null>(null), [acknowledged, setAcknowledged] = useState(false), [error, setError] = useState('');
  const [search, setSearch] = useState(''), [memberSearch, setMemberSearch] = useState('');
  const title = useRef<HTMLHeadingElement>(null), reviewTitle = useRef<HTMLHeadingElement>(null), formTitle = useRef<HTMLHeadingElement>(null), running = useRef(false);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => { if (review) reviewTitle.current?.focus(); }, [review]);
  const participants = detail.people.filter(person => person.participating);
  const names = new Map(detail.people.map(person => [person.id, person.name]));
  const label = (rule: Restriction) => `${names.get(rule.giverId) || 'Pessoa indisponível'} não pode tirar ${names.get(rule.recipientId) || 'pessoa indisponível'}`;
  const editable = ['draft', 'registration_open', 'registration_closed'].includes(detail.event.state);
  const filtered = detail.restrictions.filter(rule => label(rule).toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).sort((a, b) => label(a).localeCompare(label(b), 'pt-BR'));
  function resetReview() { setReview(null); setAcknowledged(false); setError(''); }
  async function preview(event: FormEvent) {
    event.preventDefault();
    if (running.current || disabled || busy) return;
    setError('');
    if (template !== 'custom' && (members.length < 2 || (template === 'couple' && members.length !== 2))) { setError('Selecione duas pessoas para casal ou de duas a vinte para mesma casa.'); return; }
    if (template === 'custom' && giver === recipient) { setError('Ninguém pode tirar a si mesmo; essa proteção já é automática.'); return; }
    const input: RestrictionChange = template === 'custom' ? { version: detail.event.version, action, template, giverId: giver, recipientId: recipient, reciprocal }
      : { version: detail.event.version, action: 'add', template, memberIds: [...members] };
    running.current = true;
    try { const result = await onPreview(input); if (result) { setReview({ input, preview: result }); setAcknowledged(false); } }
    finally { running.current = false; }
  }
  return <section className="management-editor restriction-panel" aria-labelledby="restrictions-title">
    <div className="section-heading"><h3 id="restrictions-title" ref={title} tabIndex={-1}>Restrições de sorteio</h3><button type="button" className="text-button" disabled={busy} onClick={onClose}>Fechar restrições</button></div>
    <p className="field-help">Cada regra diz quem não pode tirar quem. Ninguém tira a si mesmo, mesmo sem uma regra cadastrada. Dependência, casal ou endereço não criam regras automaticamente.</p>
    <RestrictionValidation assessment={detail.validation} />
    <h4>Regras salvas</h4>
    {detail.restrictions.length > 0 && <><label htmlFor="restriction-search">Buscar pessoa nas regras salvas</label><input id="restriction-search" type="search" value={search} onChange={event => setSearch(event.target.value)} /><p className="field-help">Mostrando {Math.min(filtered.length, 100)} de {filtered.length} regras encontradas. Use a busca para localizar outras pessoas.</p></>}
    {detail.restrictions.length === 0 ? <p className="empty-state">Nenhuma restrição adicional neste evento.</p> : <ul className="restriction-list">{filtered.slice(0, 100).map(rule => <li key={`${rule.giverId}:${rule.recipientId}`}><span>{label(rule)}</span>{editable && <button className="text-button" aria-label={`Revisar remoção: ${label(rule)}`} disabled={busy || disabled || Boolean(review)} onClick={() => { resetReview(); setAction('remove'); setTemplate('custom'); setGiver(rule.giverId); setRecipient(rule.recipientId); setReciprocal(false); requestAnimationFrame(() => formTitle.current?.focus()); }}>Revisar remoção</button>}</li>)}</ul>}
    {!editable ? <p className="field-help">Este evento não permite alterar restrições após o sorteio ou encerramento.</p> : <>
      <h4 tabIndex={-1} ref={formTitle}>Preparar alteração</h4>
      <p className="field-help">Regras podem ser preparadas também para participantes pendentes ou recusados, mas só afetam a verificação se ambos estiverem confirmados. Pessoas somente responsáveis não participam desta seleção.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="management-form" hidden={Boolean(review)} onSubmit={preview}><fieldset disabled={busy || disabled || Boolean(review)}>
        <label htmlFor="restriction-action">O que deseja fazer?</label><select id="restriction-action" value={action} onChange={event => { resetReview(); const next = event.target.value as typeof action; setAction(next); if (next === 'remove') setTemplate('custom'); }}><option value="add">Adicionar regras</option><option value="remove">Remover regras</option></select>
        {action === 'add' && <><label htmlFor="restriction-template">Como preparar as regras?</label><select id="restriction-template" value={template} onChange={event => { resetReview(); setTemplate(event.target.value as typeof template); setMembers([]); setMemberSearch(''); }}><option value="custom">Regra personalizada</option><option value="couple">Modelo de casal</option><option value="household">Modelo de mesma casa</option></select></>}
        {template === 'custom' ? <><label htmlFor="restriction-giver">Quem não pode tirar?</label><select id="restriction-giver" required value={giver} onChange={event => setGiver(event.target.value)}><option value="">Escolha a pessoa</option>{participants.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
          <label htmlFor="restriction-recipient">Quem essa pessoa não pode tirar?</label><select id="restriction-recipient" required value={recipient} onChange={event => setRecipient(event.target.value)}><option value="">Escolha a pessoa</option>{participants.filter(person => person.id !== giver).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
          <label className="management-check"><input type="checkbox" checked={reciprocal} onChange={event => setReciprocal(event.target.checked)} />{action === 'add' ? 'Aplicar também no sentido inverso' : 'Remover também a regra inversa'}</label></> : <fieldset className="guardian-options"><legend>{template === 'couple' ? 'Selecione as duas pessoas do casal' : 'Selecione de duas a vinte pessoas da mesma casa'}</legend>
          <p className="field-help">O modelo impede cada pessoa selecionada de tirar as demais selecionadas, nos dois sentidos. Apenas gera uma proposta para revisão; não grava relacionamento ou endereço.</p>
          <label htmlFor="restriction-member-search">Buscar participantes para o modelo</label><input id="restriction-member-search" type="search" value={memberSearch} onChange={event => setMemberSearch(event.target.value)} /><p className="field-help">{members.length} selecionadas. Seleções continuam marcadas ao buscar.</p>
          <div className="restriction-members" tabIndex={0} role="region" aria-label="Participantes para o modelo">{participants.filter(person => person.name.toLocaleLowerCase('pt-BR').includes(memberSearch.toLocaleLowerCase('pt-BR'))).map(person => <label className="management-check" key={person.id}><input type="checkbox" checked={members.includes(person.id)} disabled={!members.includes(person.id) && members.length >= (template === 'couple' ? 2 : 20)} onChange={event => setMembers(current => event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))} />{person.name}</label>)}</div>
        </fieldset>}
        <div className="management-actions"><button className="button secondary" disabled={participants.length < 2}>Revisar alteração</button></div>
      </fieldset></form>
      {review && <div className="restriction-review" aria-labelledby="restriction-review-title"><h4 id="restriction-review-title" tabIndex={-1} ref={reviewTitle}>Revise antes de salvar</h4>
        <p>{review.preview.additions.length} regras a adicionar · {review.preview.removals.length} a remover · {review.preview.unchanged} sem alteração. Revisão {review.preview.version} do evento.</p>
        <div className="restriction-proposed" role="region" aria-label="Regras propostas" tabIndex={0}><ul>{review.preview.additions.map(rule => <li key={`add-${rule.giverId}:${rule.recipientId}`}>Adicionar: {label(rule)}</li>)}{review.preview.removals.map(rule => <li key={`remove-${rule.giverId}:${rule.recipientId}`}>Remover: {label(rule)}</li>)}</ul></div>
        <RestrictionValidation assessment={review.preview.validation} preview />
        {review.preview.validation.status === 'impossible' && <label className="management-check"><input type="checkbox" checked={acknowledged} disabled={busy || disabled} onChange={event => setAcknowledged(event.target.checked)} />Entendo que esta configuração impede o sorteio entre os confirmados e precisará de revisão.</label>}
        <div className="management-actions"><button type="button" className="button primary" disabled={busy || disabled || !(review.preview.additions.length + review.preview.removals.length) || (review.preview.validation.status === 'impossible' && !acknowledged)} onClick={() => { void onSave(review.input, acknowledged); }}>Salvar regras revisadas</button><button type="button" className="button secondary" disabled={busy} onClick={() => { resetReview(); requestAnimationFrame(() => formTitle.current?.focus()); }}>Voltar à edição das regras</button></div>
        {!(review.preview.additions.length + review.preview.removals.length) && <p className="field-help">Nenhuma alteração necessária; as regras já estão na situação solicitada.</p>}
      </div>}
    </>}
  </section>;
}
