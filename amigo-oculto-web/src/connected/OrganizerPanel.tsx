import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Api, type Event, type Family } from './api';
import { FamilyMark } from './AdminPanel';
import { EventForm, eventStates } from './EventForm';
import { EventWorkspace } from './EventWorkspace';

function FamilyWorkspace({ family, api, onExpired, onBusy }: { family: Family; api: Api; onExpired: () => void; onBusy: (value: boolean) => void }) {
  const [events, setEvents] = useState<Event[] | null>(null), [selected, setSelected] = useState('');
  const [error, setError] = useState(''), [listError, setListError] = useState(''), [blocked, setBlocked] = useState(false), [retry, setRetry] = useState(0), [creating, setCreating] = useState(false), [busy, setBusy] = useState(false);
  const running = useRef(false), createButton = useRef<HTMLButtonElement>(null);
  const changeBusy = useCallback((value: boolean) => { setBusy(value); onBusy(value); }, [onBusy]);
  const changed = useCallback(() => setRetry(value => value + 1), []);
  useEffect(() => {
    const controller = new AbortController(); setListError('');
    api.events(family.id, controller.signal).then(result => { if (!controller.signal.aborted) { setEvents(result.events); setBlocked(false); } }).catch(failure => {
      if (controller.signal.aborted) return;
      setEvents(null);
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setListError(failure instanceof Error ? failure.message : 'Não foi possível carregar eventos.');
    });
    return () => controller.abort();
  }, [family.id, retry, api, onExpired]);
  return <div className="organizer-events"><div className="family-heading"><FamilyMark name={family.name} /><h3>Eventos de {family.name}</h3></div>
    {error && <p role="alert" className="error">{error}</p>}
    {(listError || blocked) && <><p className="field-help" role={listError ? 'alert' : undefined}>{listError || 'Confira a lista atualizada antes de repetir a criação.'}</p><button className="button secondary" disabled={busy} onClick={() => setRetry(value => value + 1)}>Tentar carregar eventos novamente</button></>}
    {events && !listError && <div className="management-actions"><button ref={createButton} className="button primary" disabled={busy || creating || blocked} onClick={() => { setCreating(true); setSelected(''); setError(''); }}>Novo evento</button></div>}
      {creating && <EventForm busy={busy} disabled={blocked || Boolean(listError) || !events} onCancel={() => { setCreating(false); createButton.current?.focus(); }} onSave={async settings => {
        if (running.current || blocked || !events) return false;
        running.current = true; changeBusy(true); setError('');
        try { const result = await api.createEvent(family.id, settings); setCreating(false); setSelected(result.event.id); changed(); return true; }
        catch (failure) { if (failure instanceof ApiError && failure.status === 401) onExpired(); else { setError(failure instanceof Error ? failure.message : 'Não foi possível criar o evento.'); if (!(failure instanceof ApiError) || failure.status === 0 || failure.status >= 500) setBlocked(true); if (failure instanceof ApiError && [403, 404].includes(failure.status)) { setEvents(null); setCreating(false); setSelected(''); setListError(failure.message); } } return false; }
        finally { running.current = false; changeBusy(false); }
      }} />}
    {!events && !listError ? <p role="status">Carregando eventos…</p> : events && !listError && <>
      {events.length === 0 ? <p className="empty-state">Ainda não há eventos nesta família.</p> : <><label htmlFor="organizer-event">Qual evento vamos gerenciar?</label><select id="organizer-event" disabled={busy || creating} value={selected} onChange={e => setSelected(e.target.value)}><option value="">Escolha um evento</option>{events.map(event => <option key={event.id} value={event.id}>{event.name} — {eventStates[event.state] || 'Estado desconhecido'}</option>)}</select></>}
      {selected && !creating && <EventWorkspace key={selected} familyId={family.id} eventId={selected} api={api} onExpired={onExpired} onBusy={changeBusy} onChanged={changed} />}
    </>}
  </div>;
}
export function OrganizerPanel({ families, listState, api, onExpired, onBusy }: { families: Family[]; listState: 'loading' | 'ready' | 'error'; api: Api; onExpired: () => void; onBusy: (value: boolean) => void }) {
  const [selected, setSelected] = useState(''), [busy, setBusy] = useState(false);
  const changeBusy = useCallback((value: boolean) => { setBusy(value); onBusy(value); }, [onBusy]);
  const family = families.find(item => item.id === selected);
  return <section className="card"><h2>Minhas famílias</h2><p className="field-help">Somente famílias em que você recebeu permissão de organização. Criar novas famílias é uma tarefa da administração geral.</p>
    {listState !== 'ready' ? <p className="empty-state">{listState === 'loading' ? 'Consultando famílias…' : 'A lista de famílias está indisponível. Use Atualizar famílias para tentar novamente.'}</p> : families.length === 0 ? <p className="empty-state">Você ainda não organiza nenhuma família. Se recebeu um convite, abra o link e aceite com a conta correspondente.</p> : <>
      <label className="search-label" htmlFor="organizer-family">Qual família vamos organizar?</label><select id="organizer-family" disabled={busy} value={family ? selected : ''} onChange={event => setSelected(event.target.value)}><option value="">Escolha uma família</option>{families.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      {family && <FamilyWorkspace key={family.id} family={family} api={api} onExpired={onExpired} onBusy={changeBusy} />}
    </>}
  </section>;
}
