import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, type Api, type ResultAccesses, type ResultRecipient } from './api';

export function ResultsPanel({ api, familyId, eventId, disabled = false, onExpired, onBusy, onReleased }: { api: Api; familyId: string; eventId: string; disabled?: boolean; onExpired: () => void; onBusy: (value: boolean) => void; onReleased: () => Promise<void> }) {
  const [data, setData] = useState<ResultAccesses | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [retry, setRetry] = useState(0);
  const [confirmation, setConfirmation] = useState(''), [releaseReview, setReleaseReview] = useState(false);
  const [choice, setChoice] = useState<{ subjectId: string; subjectName: string; recipient: ResultRecipient; revoke: boolean } | null>(null);
  const [link, setLink] = useState<{ url: string; label: string } | null>(null);
  const running = useRef(false), alive = useRef(true), title = useRef<HTMLHeadingElement>(null), linkField = useRef<HTMLInputElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController(); setData(null); setLoading(true); setError(''); setBlocked(false); setChoice(null); setReleaseReview(false); setConfirmation(''); setLink(null);
    api.resultAccesses(familyId, eventId, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(failure => { if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'Não foi possível consultar os acessos.'); if (failure instanceof ApiError && failure.status === 401) onExpired(); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, familyId, eventId, onExpired, retry]);
  useEffect(() => { if (choice || releaseReview) title.current?.focus(); }, [choice, releaseReview]);
  useEffect(() => { if (link) { linkField.current?.focus(); linkField.current?.select(); } }, [link]);
  async function operation(work: () => Promise<void>) {
    if (running.current || blocked || disabled || !data) return;
    running.current = true; setBusy(true); onBusy(true); setError(''); setNotice(''); setLink(null);
    try { await work(); if (alive.current) { setData(await api.resultAccesses(familyId, eventId)); setChoice(null); } }
    catch (failure) {
      if (alive.current) {
        setError(failure instanceof Error ? failure.message : 'Não foi possível confirmar.'); setChoice(null); setReleaseReview(false); setBlocked(true);
        if (failure instanceof ApiError && failure.status === 401) onExpired();
      }
    } finally { running.current = false; onBusy(false); if (alive.current) setBusy(false); }
  }
  function release(e: FormEvent) {
    e.preventDefault(); if (!data || confirmation !== 'LIBERAR') return;
    void operation(async () => { await api.releaseResults(familyId, eventId, data.version, data.drawId, confirmation); setReleaseReview(false); setConfirmation(''); setNotice('Resultados liberados. Nenhum link ou mensagem foi enviado automaticamente.'); await onReleased(); });
  }
  return <section className="card results-panel" aria-label="Liberação e acessos individuais"><h3>Liberação e acessos individuais</h3>
    <p>A administração nunca mostra os pares. Links são credenciais privadas; compartilhe manualmente apenas com a pessoa indicada. Autorizar acesso não revela o resultado.</p>
    {error && <p role="alert" className="error">{error}</p>}<p role="status">{notice}</p>
    <button className="text-button" disabled={busy || loading} onClick={() => setRetry(value => value + 1)}>Atualizar acessos e liberação</button>
    {loading ? <p role="status">Consultando permissões, sem revelar resultados…</p> : data && <>
      <p><strong>{data.released ? 'Resultados liberados para acessos autorizados.' : 'Resultados bloqueados, mesmo para quem já recebeu um link.'}</strong></p>
      {!data.released && !releaseReview && <button className="button primary" disabled={busy || blocked || Boolean(choice)} onClick={() => { setLink(null); setReleaseReview(true); }}>Preparar liberação</button>}
      {releaseReview && <form className="privacy-banner" onSubmit={release}><h4 ref={title} tabIndex={-1}>Confirmar liberação dos resultados</h4><p>Após liberar, cada acesso autorizado poderá revelar somente seu resultado. Isso não refaz o sorteio, não envia mensagens e não pode ser desfeito nesta etapa.</p><label htmlFor="release-confirmation">Digite LIBERAR para confirmar</label><input id="release-confirmation" value={confirmation} autoComplete="off" disabled={busy || blocked} onChange={e => setConfirmation(e.target.value)} /><div className="management-actions"><button className="button primary" disabled={busy || blocked || confirmation !== 'LIBERAR'}>Liberar resultados</button><button type="button" className="button secondary" disabled={busy} onClick={() => { setReleaseReview(false); setConfirmation(''); }}>Cancelar liberação</button></div></form>}
      {link && <div className="privacy-banner"><h4>Link privado gerado uma única vez</h4><p>{link.label}. Copie agora: ele não pode ser recuperado pela administração. Não abra para conferir o resultado de outra pessoa.</p><label htmlFor="private-result-link">Link privado para compartilhar</label><input id="private-result-link" ref={linkField} readOnly value={link.url} /><div className="management-actions"><button className="button secondary" onClick={() => { void navigator.clipboard.writeText(link.url).then(() => setNotice('Link copiado. Compartilhe somente com o destinatário indicado.'), () => setNotice('Não foi possível copiar automaticamente. Selecione e copie o campo do link.')); }}>Copiar link privado</button><button className="text-button" onClick={() => setLink(null)}>Descartar link desta tela</button></div></div>}
      {choice && <div className="privacy-banner"><h4 ref={title} tabIndex={-1}>{choice.revoke ? 'Revogar acesso individual' : choice.recipient.grant ? 'Substituir link e autorização' : 'Autorizar acesso individual'}</h4><p>Resultado de <strong>{choice.subjectName}</strong> · acesso para <strong>{choice.recipient.recipientName}</strong> ({choice.recipient.kind === 'guardian' ? 'responsável' : 'próprio'}).</p><p>{choice.revoke ? 'Revoga este link e o vínculo com conta. Não afeta outros acessos ao mesmo resultado e não apaga o que já foi visto.' : choice.recipient.grant ? 'O link anterior deixará de funcionar e o vínculo com conta será removido. O novo link expira em 30 dias; a pessoa deverá vinculá-lo novamente se desejar.' : 'Quem possuir este link poderá consultar este resultado após a liberação e vinculá-lo explicitamente a uma conta. Expira em 30 dias. Nenhum outro resultado será incluído.'}</p><div className="management-actions"><button className="button primary" disabled={busy || blocked} onClick={() => { void operation(async () => {
        if (choice.revoke) { await api.revokeResult(familyId, eventId, data.drawId, data.version, choice.recipient); setNotice('Acesso revogado, incluindo o vínculo com conta.'); }
        else { const issued = await api.issueResult(familyId, eventId, { version: data.version, drawId: data.drawId, participantId: choice.subjectId, recipientId: choice.recipient.recipientId, kind: choice.recipient.kind, expectedGeneration: choice.recipient.grant?.generation ?? null, confirmation: 'AUTORIZAR' }); const url = new URL('/resultado', window.location.origin); url.hash = new URLSearchParams({ resultado: issued.token }).toString(); if (alive.current) setLink({ url: url.toString(), label: `Resultado de ${choice.subjectName} para ${choice.recipient.recipientName}` }); }
      }); }}>{choice.revoke ? 'Confirmar revogação' : 'Confirmar autorização e gerar link'}</button><button className="button secondary" disabled={busy} onClick={() => setChoice(null)}>Cancelar autorização</button></div></div>}
      <ul className="management-people">{data.participants.map(person => <li key={person.id} className="result-access-person"><h4>{person.name}</h4>{!person.recipients.length && <p>Nenhum destinatário elegível neste cadastro. Não é permitido criar acesso implícito.</p>}{person.recipients.map(recipient => <div className="result-access-recipient" key={recipient.recipientId}><strong>{recipient.kind === 'self' ? 'Acesso próprio' : `Responsável: ${recipient.recipientName}`}</strong><p>{!recipient.grant ? 'Ainda não autorizado' : recipient.grant.revoked ? 'Acesso revogado' : `Autorizado · link ${recipient.grant.expiresAt && new Date(recipient.grant.expiresAt) > new Date() ? 'válido até ' + new Date(recipient.grant.expiresAt).toLocaleString('pt-BR') : 'expirado'} · ${recipient.grant.hasAccount ? 'com vínculo a conta' : 'sem vínculo a conta'}`}</p>{recipient.grant?.viewed && <p>Já houve revelação neste acesso. {recipient.grant.viewedByLink && 'Uso por link não comprova a identidade de quem abriu.'}</p>}<div className="management-actions"><button className="button secondary" disabled={busy || blocked || Boolean(choice) || releaseReview} onClick={() => { setLink(null); setChoice({ subjectId: person.id, subjectName: person.name, recipient, revoke: false }); }}>{recipient.grant ? 'Gerar novo link' : 'Autorizar acesso'}<span className="visually-hidden"> de {person.name} para {recipient.recipientName}</span></button>{recipient.grant && !recipient.grant.revoked && <button className="text-button" disabled={busy || blocked || Boolean(choice) || releaseReview} onClick={() => { setLink(null); setChoice({ subjectId: person.id, subjectName: person.name, recipient, revoke: true }); }}>Revogar acesso<span className="visually-hidden"> de {person.name} para {recipient.recipientName}</span></button>}</div></div>)}</li>)}</ul>
    </>}
  </section>;
}
