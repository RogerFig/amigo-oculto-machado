import { useEffect, useRef, useState } from 'react';
import { ApiError, type Api, type DrawPreview, type EventDetail, type FamilyPerson, type RestrictionChange } from './api';
import { EventForm, eventStates } from './EventForm';
import { PersonForm, confirmations } from './PersonForm';
import { RestrictionPanel, RestrictionValidation } from './RestrictionPanel';
import { DrawPanel } from './DrawPanel';
import { ResultsPanel } from './ResultsPanel';

export function EventWorkspace({ familyId, eventId, api, onExpired, onBusy, onChanged }: { familyId: string; eventId: string; api: Api; onExpired: () => void; onBusy: (value: boolean) => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<EventDetail | null>(null), [directory, setDirectory] = useState<FamilyPerson[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [retry, setRetry] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false), [editor, setEditor] = useState<string | null>(null), [removing, setRemoving] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const running = useRef(false), alive = useRef(true), actionButton = useRef<HTMLButtonElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setDetail(null); setDirectory([]); setError(''); setBlocked(false); setEditor(null); setSettingsOpen(false); setRemoving(null); setRulesOpen(false); setDrawOpen(false);
    Promise.all([api.event(familyId, eventId, controller.signal), api.directory(familyId, controller.signal)]).then(([data, saved]) => {
      if (!controller.signal.aborted) { setDetail(data); setDirectory(saved.people); }
    }).catch(failure => {
      if (!controller.signal.aborted) {
        if (failure instanceof ApiError && failure.status === 401) onExpired();
        else setError(failure instanceof Error ? failure.message : 'Não foi possível carregar o evento.');
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, familyId, eventId, retry, onExpired]);
  async function operation(work: () => Promise<unknown>, message: string, options: { keepDrawOpen?: boolean; afterReload?: (data: EventDetail) => Promise<void> } = {}) {
    if (running.current || blocked || !detail) return false;
    running.current = true; setBusy(true); onBusy(true); setError(''); setNotice('');
    let committed = false;
    try {
      await work(); committed = true;
      const [data, saved] = await Promise.all([api.event(familyId, eventId), api.directory(familyId)]);
      if (options.afterReload) await options.afterReload(data);
      if (alive.current) { setDetail(data); setDirectory(saved.people); setNotice(message); setEditor(null); setSettingsOpen(false); setRemoving(null); setRulesOpen(false); setDrawOpen(Boolean(options.keepDrawOpen)); onChanged(); if (!options.keepDrawOpen) requestAnimationFrame(() => { if (actionButton.current?.isConnected) actionButton.current.focus(); else title.current?.focus(); }); }
      return true;
    } catch (failure) {
      if (!alive.current) return false;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else {
        setError((committed ? 'Operação salva, mas não foi possível atualizar a tela. ' : '') + (failure instanceof Error ? failure.message : 'Não foi possível concluir.'));
        if (committed || !(failure instanceof ApiError) || [0, 403, 404, 409].includes(failure.status) || failure.status >= 500) {
          setBlocked(true); setEditor(null); setRemoving(null); setSettingsOpen(false); setRulesOpen(false); setDrawOpen(false);
          if (failure instanceof ApiError && [403, 404].includes(failure.status)) { setDetail(null); setDirectory([]); }
        }
      }
      return false;
    } finally { running.current = false; onBusy(false); if (alive.current) setBusy(false); }
  }
  async function closeRegistration(version: number): Promise<DrawPreview | null> {
    const current = detail?.event;
    if (!current || !['draft', 'registration_open'].includes(current.state)) return null;
    let preview: DrawPreview | null = null;
    // Reuse the existing versioned settings endpoint. Send only known fields,
    // preserving the snapshot and refusing concurrent updates on the server.
    const success = await operation(() => api.updateEvent(familyId, eventId, {
      name: current.name, timezone: current.timezone, exchangeAt: current.exchangeAt, confirmationDeadline: current.confirmationDeadline,
      currency: current.currency, giftMin: current.giftMin, giftMax: current.giftMax, instructions: current.instructions,
      state: 'registration_closed', version,
    }), 'Inscrições encerradas. Revisão atualizada; nenhum sorteio foi realizado.', {
      keepDrawOpen: true,
      afterReload: async data => { preview = await api.previewDraw(familyId, eventId, data.event.version); },
    });
    return success ? preview : null;
  }
  async function readPreview<T>(work: () => Promise<T>): Promise<T | null> {
    if (running.current || blocked || !detail) return null;
    running.current = true; setBusy(true); onBusy(true); setError(''); setNotice('');
    try { const preview = await work(); return alive.current ? preview : null; }
    catch (failure) {
      if (!alive.current) return null;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else {
        setError(failure instanceof Error ? failure.message : 'Não foi possível preparar a revisão.');
        if (!(failure instanceof ApiError) || [0, 403, 404, 409].includes(failure.status) || failure.status >= 500) {
          setBlocked(true); setRulesOpen(false); setDrawOpen(false);
          if (failure instanceof ApiError && [403, 404].includes(failure.status)) { setDetail(null); setDirectory([]); }
        }
      }
      return null;
    } finally { running.current = false; onBusy(false); if (alive.current) setBusy(false); }
  }
  function closeEditor() { setEditor(null); setSettingsOpen(false); setRemoving(null); setRulesOpen(false); setDrawOpen(false); actionButton.current?.focus(); }
  const event = detail?.event;
  const editable = event && ['draft', 'registration_open', 'registration_closed'].includes(event.state);
  const disabled = busy || blocked || loading;
  const visible = detail?.people.filter(person => person.name.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))) || [];
  return <section className="event-workspace" aria-label="Gerenciamento do evento">
    {error && <p role="alert" className="error connected-error">{error}</p>}
    <p role="status" className={`notice${notice ? ' visible' : ''}`}>{notice}</p>
    {loading ? <p role="status">Carregando evento e pessoas…</p> : <>
      <button className="text-button" disabled={busy} onClick={() => { setNotice(''); setRetry(value => value + 1); }}>Atualizar evento e pessoas</button>
      {event && detail && <><div className="management-summary"><h3 tabIndex={-1} ref={title}>{event.name}</h3><span className="status-pill">{eventStates[event.state] || 'Estado desconhecido'}</span>
        <p>Troca: {event.exchangeAt ? event.exchangeAt.replace('T', ' às ') : 'a definir'} · Confirmação até: {event.confirmationDeadline ? event.confirmationDeadline.replace('T', ' às ') : 'sem prazo definido'} · {event.timezone}</p>
        <p>Presentes: {event.giftMin || 'sem mínimo'} a {event.giftMax || 'sem máximo'} {event.currency}</p>
        {event.instructions && <p className="event-instructions">{event.instructions}</p>}
        {editable && <button className="button secondary" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || rulesOpen || drawOpen} onClick={e => { actionButton.current = e.currentTarget; setSettingsOpen(true); }}>Editar configurações do evento</button>}
      </div>
      {!event.rosterEditable && <p className="privacy-banner">Alterações nas pessoas estão bloqueadas por prazo ou situação do evento. {editable ? 'Revise o prazo e as inscrições nas configurações para retomá-las.' : 'Este evento não permite edição nesta etapa.'}</p>}
      {settingsOpen && <EventForm key={event.version} initial={event} busy={busy} disabled={blocked || loading} onCancel={closeEditor} onSave={(settings, state) => operation(() => api.updateEvent(familyId, eventId, { ...settings, state, version: event.version }), 'Configurações do evento salvas.')} />}
      {!rulesOpen && <>{blocked ? <p className="field-help">Verificação desatualizada. Atualize o evento e as pessoas antes de confiar nas regras exibidas.</p> : <RestrictionValidation assessment={detail.validation} />}<button className="button secondary" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || drawOpen} onClick={e => { actionButton.current = e.currentTarget; setRulesOpen(true); }}>Gerenciar restrições</button></>}
      {rulesOpen && <RestrictionPanel key={event.version} detail={detail} busy={busy} disabled={blocked || loading} onClose={closeEditor} onPreview={(input: RestrictionChange) => readPreview(() => api.previewRestrictions(familyId, eventId, input))} onSave={(input, acknowledged) => operation(() => api.applyRestrictions(familyId, eventId, input, acknowledged), 'Restrições salvas somente neste evento. Nenhum sorteio foi realizado.')} />}
      {detail.drawing ? <><section className="privacy-banner" aria-label="Situação do sorteio"><h4>Sorteio realizado · {detail.drawing.resultsReleased ? 'resultados liberados' : 'resultados não liberados'}</h4><p>{detail.drawing.participantCount} participantes · realizado em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(detail.drawing.createdAt))} (horário deste dispositivo).</p><p>Os pares permanecem privados e não aparecem na administração. Não há refazer ou resetar nesta etapa.</p></section><ResultsPanel api={api} familyId={familyId} eventId={eventId} disabled={blocked || busy || rulesOpen} onExpired={onExpired} onBusy={value => { setBusy(value); onBusy(value); }} onReleased={async () => { const data = await api.event(familyId, eventId); if (alive.current) { setDetail(data); onChanged(); } }} /></>
        : editable && !drawOpen ? <div className="management-actions"><button className="button primary" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || rulesOpen} onClick={e => { actionButton.current = e.currentTarget; setDrawOpen(true); }}>Preparar sorteio real</button></div>
          : !editable && !detail.drawing ? <p className="field-help">Não há registro de sorteio disponível para este estado do evento. Nenhum resultado será mostrado.</p> : null}
      {drawOpen && <DrawPanel eventName={event.name} eventVersion={event.version} registrationState={event.state} busy={busy} disabled={blocked || loading} onClose={closeEditor} onCloseRegistration={closeRegistration} onPreview={() => readPreview(() => api.previewDraw(familyId, eventId, event.version))} onExecute={(version, requestId, confirmation) => operation(() => api.executeDraw(familyId, eventId, version, requestId, confirmation), 'Sorteio concluído. Resultados continuam bloqueados e nenhum e-mail foi enviado.')} />}
      <div className="section-heading"><h3>Pessoas deste evento</h3>{event.rosterEditable && <button className="button primary" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || rulesOpen || drawOpen} onClick={e => { actionButton.current = e.currentTarget; setEditor('new'); }}>Adicionar pessoa ao evento</button>}</div>
      <p className="field-help">{detail.people.filter(person => person.participating && person.confirmation === 'confirmed').length} confirmadas · {detail.people.filter(person => person.participating && person.confirmation === 'pending').length} pendentes · {detail.people.filter(person => person.participating && person.confirmation === 'declined').length} recusadas · {detail.people.filter(person => !person.participating).length} somente responsáveis. Limite local: 500 cadastros.</p>
      {editor && <PersonForm key={`${editor}-${event.version}`} initial={detail.people.find(person => person.id === editor)} people={detail.people} directory={directory} version={event.version} busy={disabled} onCancel={closeEditor} onSave={input => operation(() => api.savePerson(familyId, eventId, editor === 'new' ? null : editor, input), 'Pessoa salva neste evento.')} />}
      {detail.people.length > 0 && <><label htmlFor="event-search">Buscar pessoas neste evento</label><input id="event-search" type="search" value={search} onChange={e => setSearch(e.target.value)} /></>}
      {detail.people.length === 0 ? <p className="empty-state">Ninguém cadastrado neste evento. Comece pelas pessoas e responsáveis, depois adicione os dependentes.</p> : visible.length === 0 ? <p className="empty-state">Nenhuma pessoa encontrada nesta busca.</p> : <ul className="management-people">{visible.map(person => <li key={person.id}>
        <div><strong>{person.name}</strong><p>{person.kind === 'dependent' ? 'Dependente' : 'Pessoa sem dependência'} · {person.familyPersonId ? 'Na lista da família' : 'Só neste evento'}</p><p>{person.participating ? confirmations[person.confirmation] : 'Somente responsável, não participa do sorteio'}</p>
          {person.email && <p>{person.email}</p>}{person.kind === 'dependent' && <><p>Responsáveis: {person.guardianIds.map(id => detail.people.find(item => item.id === id)?.name || 'indisponível').sort((a, b) => a.localeCompare(b, 'pt-BR')).join(', ')}</p><p>Acesso próprio do dependente: {person.ownAccess ? 'permitido quando disponível' : 'não solicitado'}</p></>}
        </div>
        {event.rosterEditable && <div className="management-actions"><button className="button secondary" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || rulesOpen || drawOpen} onClick={e => { actionButton.current = e.currentTarget; setEditor(person.id); }}>Editar<span className="visually-hidden"> {person.name}</span></button><button className="text-button" disabled={disabled || Boolean(editor) || settingsOpen || Boolean(removing) || rulesOpen || drawOpen} onClick={e => { actionButton.current = e.currentTarget; setRemoving(person.id); }}>Remover<span className="visually-hidden"> {person.name}</span></button></div>}
        {removing === person.id && <div className="removal-confirmation"><p>Remover {person.name} somente deste evento? O cadastro salvo na família será preservado.</p><div className="management-actions"><button autoFocus className="button secondary" disabled={disabled} onClick={() => { void operation(() => api.removePerson(familyId, eventId, person.id, event.version), 'Pessoa removida somente deste evento.'); }}>Confirmar remoção</button><button className="text-button" disabled={busy} onClick={closeEditor}>Manter pessoa</button></div></div>}
      </li>)}</ul>}
      <p className="access-footnote">Cadastros, responsáveis, sorteio e acessos são exclusivos deste evento. Links de resultados são privados e compartilhados manualmente; sugestões e notificações automáticas ainda não estão disponíveis.</p>
      </>}
    </>}
  </section>;
}
