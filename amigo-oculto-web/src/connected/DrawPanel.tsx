import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DrawPreview } from './api';

export function DrawPanel({ eventName, eventVersion, registrationState, busy, disabled, onPreview, onCloseRegistration, onExecute, onClose }: { eventName: string; eventVersion: number; registrationState: string; busy: boolean; disabled: boolean; onPreview: () => Promise<DrawPreview | null>; onCloseRegistration: (version: number) => Promise<DrawPreview | null>; onExecute: (version: number, requestId: string, confirmation: string) => Promise<boolean>; onClose: () => void }) {
  const [preview, setPreview] = useState<DrawPreview | null>(null), [acknowledged, setAcknowledged] = useState(false), [confirmation, setConfirmation] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [closing, setClosing] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null), confirmClose = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null), review = useRef<HTMLHeadingElement>(null), running = useRef(false);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => { if (preview) review.current?.focus(); }, [preview]);
  useEffect(() => { if (closing) confirmClose.current?.focus(); }, [closing]);
  async function closeRegistration() {
    if (running.current || busy || disabled || !closing) return;
    const version = preview?.version ?? eventVersion;
    running.current = true; setPreview(null); setAcknowledged(false); setConfirmation('');
    try { setPreview(await onCloseRegistration(version)); setClosing(false); }
    finally { running.current = false; }
  }
  async function prepare() {
    if (running.current || busy || disabled) return;
    running.current = true; setPreview(null); setAcknowledged(false); setConfirmation('');
    try { setPreview(await onPreview()); } finally { running.current = false; }
  }
  async function execute(event: FormEvent) {
    event.preventDefault();
    if (!preview?.ready || !acknowledged || confirmation !== 'SORTEAR' || running.current || busy || disabled) return;
    running.current = true;
    try { await onExecute(preview.version, requestId, confirmation); } finally { running.current = false; }
  }
  return <section className="management-editor draw-editor" aria-labelledby="draw-panel-title"><div className="section-heading"><h3 id="draw-panel-title" tabIndex={-1} ref={title}>Preparar sorteio de {eventName}</h3><button className="text-button" disabled={busy} onClick={onClose}>Voltar ao evento</button></div>
    <p className="field-help">Primeiro confira participantes e exclusões. Esta revisão não gera pares. O sorteio real só ocorre após sua confirmação explícita.</p>
    {registrationState !== 'registration_closed' && <section className="privacy-banner" aria-label="Encerramento das inscrições"><h4>Encerre as inscrições aqui</h4><p>Não precisa voltar às configurações. Encerrar bloqueia alterações nas pessoas, mas não realiza o sorteio nem confirma participações pendentes.</p>
      {!closing ? <button ref={closeButton} className="button secondary" disabled={busy || disabled} onClick={() => setClosing(true)}>Encerrar inscrições</button> : <div role="group" aria-label="Confirmar encerramento das inscrições"><p>Encerrar inscrições de {eventName}? Pendentes continuarão pendentes e impedirão o sorteio. Para editar pessoas depois, será necessário reabrir as inscrições e revisar o prazo.</p><div className="management-actions"><button ref={confirmClose} className="button primary" disabled={busy || disabled} onClick={() => { void closeRegistration(); }}>Confirmar encerramento</button><button className="button secondary" disabled={busy} onClick={() => { setClosing(false); requestAnimationFrame(() => closeButton.current?.focus()); }}>Cancelar encerramento</button></div></div>}
    </section>}
    <button className="button secondary" disabled={busy || disabled || closing} onClick={() => { void prepare(); }}>{busy && !preview ? 'Verificando…' : 'Revisar sorteio'}</button>
    {preview && <><h4 ref={review} tabIndex={-1}>Confira quem entra no sorteio</h4><p className="field-help">Evento: {preview.eventName} · revisão {preview.version} · {preview.validation.ruleCount} regras salvas. Apenas confirmados entram; recusas e responsáveis fora do sorteio são excluídos.</p>
      <div className="draw-roster" tabIndex={0} role="region" aria-label="Participações revisadas para sorteio">
        {([['Confirmados que entram', preview.confirmed], ['Pendentes que precisam de decisão', preview.pending], ['Recusados que ficam de fora', preview.declined], ['Pessoas fora do sorteio', preview.nonParticipants]] as const).map(([label, people]) => <div key={label}><h5>{label} ({people.length})</h5>{people.length ? <ul>{people.map(person => <li key={person.id}>{person.name}</li>)}</ul> : <p>Nenhuma pessoa nesta situação.</p>}</div>)}
      </div>
      {!preview.ready ? <div className="restriction-validation restriction-warning"><h4>Há pendências antes de sortear</h4><ul>{preview.blockers.map(message => <li key={message}>{message}</li>)}</ul><p className="field-help">Volte ao evento para resolver e faça uma nova revisão. Pendentes nunca são incluídos nem excluídos silenciosamente.</p></div> : <>
        <div className="privacy-banner"><strong>Este é um sorteio real, sem mostrar os pares.</strong><p>Ao confirmar, participantes e restrições ficam bloqueados. Resultados continuam privados e não liberados; nenhum e-mail será enviado.</p><p>A liberação e os acessos individuais são ações separadas, após o sorteio. Não há refazer ou resetar sorteio. Para outro teste, crie outro evento.</p></div>
        <form className="management-form" onSubmit={execute} aria-busy={busy}><fieldset disabled={busy || disabled}>
          <label className="management-check"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />Conferi participantes, exclusões e restrições; entendo que não poderei editar ou refazer este sorteio nesta etapa.</label>
          <label htmlFor="draw-confirmation">Digite SORTEAR para confirmar</label><input id="draw-confirmation" value={confirmation} autoComplete="off" spellCheck={false} maxLength={7} onChange={event => setConfirmation(event.target.value)} />
          <div className="management-actions"><button className="button primary" disabled={!acknowledged || confirmation !== 'SORTEAR'}>{busy ? 'Realizando sorteio…' : 'Realizar sorteio real'}</button></div>
        </fieldset></form>
      </>}
    </>}
  </section>;
}
