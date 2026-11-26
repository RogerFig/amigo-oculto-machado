import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EventSettings, ManagedEvent } from './api';

export const eventStates: Record<string, string> = { draft: 'Rascunho', registration_open: 'Inscrições abertas', registration_closed: 'Inscrições encerradas', drawn: 'Sorteado, ainda não liberado', released: 'Resultados liberados', closed: 'Encerrado', cancelled: 'Cancelado' };
const empty: EventSettings = { name: '', timezone: 'America/Sao_Paulo', exchangeAt: '', confirmationDeadline: '', currency: 'BRL', giftMin: '', giftMax: '', instructions: '' };

export function EventForm({ initial, busy, disabled = false, onSave, onCancel }: { initial?: ManagedEvent; busy: boolean; disabled?: boolean; onSave: (settings: EventSettings, state: string) => Promise<boolean>; onCancel: () => void }) {
  const [settings, setSettings] = useState<EventSettings>(initial ? Object.fromEntries(Object.keys(empty).map(key => [key, initial[key as keyof EventSettings]])) as EventSettings : empty);
  const [state, setState] = useState(initial?.state || 'draft');
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => { name.current?.focus(); }, []);
  const field = (key: keyof EventSettings, value: string) => setSettings(current => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy && !disabled) await onSave({ ...settings, giftMin: settings.giftMin.replace(',', '.'), giftMax: settings.giftMax.replace(',', '.') }, state);
  }
  return <section className="management-editor" aria-labelledby="event-form-title"><h3 id="event-form-title">{initial ? 'Configurações do evento' : 'Novo evento'}</h3>
    <p className="field-help">Datas e horários são do fuso escolhido abaixo, não necessariamente do seu dispositivo. Os campos opcionais podem ficar em branco.</p>
    <form className="management-form" onSubmit={submit} aria-busy={busy}><fieldset disabled={busy || disabled}>
      <label htmlFor="event-name">Nome do evento</label><input ref={name} id="event-name" required maxLength={120} value={settings.name} onChange={e => field('name', e.target.value)} />
      <label htmlFor="event-timezone">Fuso horário do evento</label><input id="event-timezone" required maxLength={64} list="event-timezones" value={settings.timezone} onChange={e => field('timezone', e.target.value)} /><datalist id="event-timezones"><option value="America/Sao_Paulo" /><option value="America/Manaus" /><option value="America/Recife" /><option value="Europe/Lisbon" /></datalist>
      <div className="management-columns"><div><label htmlFor="event-exchange">Data e horário da troca (opcional)</label><input id="event-exchange" type="datetime-local" min="2000-01-01T00:00" max="2099-12-31T23:59" value={settings.exchangeAt} onChange={e => field('exchangeAt', e.target.value)} /></div>
        <div><label htmlFor="event-deadline">Prazo de confirmação (opcional)</label><input id="event-deadline" type="datetime-local" min="2000-01-01T00:00" max="2099-12-31T23:59" value={settings.confirmationDeadline} onChange={e => field('confirmationDeadline', e.target.value)} /></div></div>
      <p className="field-help">Após o prazo, alterações nas pessoas ficam bloqueadas. Para retomá-las, prorrogue o prazo e mantenha as inscrições abertas. Pessoas pendentes não estão confirmadas para o sorteio.</p>
      <label htmlFor="event-currency">Moeda dos presentes</label><select id="event-currency" value={settings.currency} onChange={e => field('currency', e.target.value)}><option value="BRL">Real (BRL)</option><option value="USD">Dólar (USD)</option><option value="EUR">Euro (EUR)</option></select>
      <div className="management-columns"><div><label htmlFor="event-min">Valor mínimo (opcional)</label><input id="event-min" inputMode="decimal" maxLength={11} pattern="[0-9]{1,8}([.,][0-9]{1,2})?" value={settings.giftMin} onChange={e => field('giftMin', e.target.value)} /></div><div><label htmlFor="event-max">Valor máximo (opcional)</label><input id="event-max" inputMode="decimal" maxLength={11} pattern="[0-9]{1,8}([.,][0-9]{1,2})?" value={settings.giftMax} onChange={e => field('giftMax', e.target.value)} /></div></div>
      <label htmlFor="event-instructions">Instruções do encontro (opcional)</label><textarea id="event-instructions" rows={4} maxLength={4000} value={settings.instructions} onChange={e => field('instructions', e.target.value)} />
      {initial && <><label htmlFor="event-state">Situação das inscrições</label><select id="event-state" value={state} onChange={e => setState(e.target.value)}>{['draft', 'registration_open', 'registration_closed'].filter(value => value !== 'draft' || initial.state === 'draft').map(value => <option key={value} value={value}>{eventStates[value]}</option>)}</select><p className="field-help">Encerrar bloqueia alterações nas pessoas. Reabrir não confirma ninguém automaticamente. Não há sorteio nesta etapa.</p></>}
      <div className="management-actions"><button className="button primary">{busy ? 'Salvando…' : initial ? 'Salvar evento' : 'Criar evento'}</button><button type="button" className="button secondary" onClick={onCancel}>Cancelar edição do evento</button></div>
    </fieldset></form>
  </section>;
}
