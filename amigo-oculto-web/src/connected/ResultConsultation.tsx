import { useEffect, useRef, useState } from 'react';
import { ApiError, createApi, readResultFragment, type Api, type MyResult, type ResultInspection, type RevealedResult, type Session } from './api';

export function ResultReveal({ label, enabled, onReveal, onExpired }: { label: string; enabled: boolean; onReveal: () => Promise<RevealedResult>; onExpired?: () => void }) {
  const [acknowledged, setAcknowledged] = useState(false), [result, setResult] = useState<RevealedResult | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const running = useRef(false), title = useRef<HTMLHeadingElement>(null), alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const hide = () => { if (document.hidden) { setResult(null); setAcknowledged(false); } };
    document.addEventListener('visibilitychange', hide);
    return () => { alive.current = false; document.removeEventListener('visibilitychange', hide); };
  }, []);
  useEffect(() => { if (result) title.current?.focus(); }, [result]);
  async function reveal() {
    if (running.current || !acknowledged || !enabled) return;
    running.current = true; setBusy(true); setError(''); setResult(null);
    try { const data = await onReveal(); if (alive.current && !document.hidden) setResult(data); }
    catch (failure) { if (alive.current) { setError(failure instanceof Error ? failure.message : 'Não foi possível revelar.'); if (failure instanceof ApiError && failure.status === 401) onExpired?.(); } }
    finally { running.current = false; if (alive.current) { setBusy(false); setAcknowledged(false); } }
  }
  return <div className="result-consultation">
    {error && <p role="alert" className="error">{error}</p>}
    {result ? <div className="result-secret"><h3 ref={title} tabIndex={-1}>Resultado de {result.context.subjectName}</h3><p>Vai presentear:</p><p className="result-name">{result.giftRecipientName}</p><button className="button secondary" onClick={() => setResult(null)}>Ocultar resultado</button><p className="field-help">Ocultar não desfaz uma consulta já realizada.</p></div> : <>
      {!enabled && <p className="field-help">Aguardando a liberação do organizador.</p>}
      <label className="checkbox-field"><input type="checkbox" checked={acknowledged} disabled={!enabled || busy} onChange={e => setAcknowledged(e.target.checked)} />Estou em um lugar reservado para consultar {label}.</label>
      <button className="button primary" disabled={!enabled || busy || !acknowledged} onClick={() => { void reveal(); }}>{busy ? 'Consultando…' : 'Revelar resultado'}</button>
    </>}
  </div>;
}

export function PublicResult({ token }: { token: string | null }) {
  const [link, setLink] = useState({ token, revision: 0 });
  useEffect(() => {
    const receive = () => { const received = readResultFragment(); if (received.present) setLink(previous => ({ token: received.token, revision: previous.revision + 1 })); };
    window.addEventListener('hashchange', receive);
    return () => window.removeEventListener('hashchange', receive);
  }, []);
  return <ResultPage key={link.revision} token={link.token} />;
}

function ResultPage({ token }: { token: string | null }) {
  const [api] = useState(createApi), [inspection, setInspection] = useState<ResultInspection | null>(null);
  const [error, setError] = useState(''), [retry, setRetry] = useState(0), [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [consent, setConsent] = useState(false);
  const running = useRef(false);
  useEffect(() => {
    if (!token) { setLoading(false); return; }
    const controller = new AbortController(); setLoading(true); setInspection(null); setSession(null); setConsent(false); setError('');
    api.inspectResult(token, controller.signal).then(data => { if (!controller.signal.aborted) setInspection(data); })
      .catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Link indisponível.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, token, retry]);
  async function operation(work: () => Promise<void>) {
    if (running.current) return; running.current = true; setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível confirmar.'); setSession(null); setConsent(false); }
    finally { running.current = false; setBusy(false); setPassword(''); }
  }
  return <main className="access-layout" id="result-main"><header className="access-brand"><span className="brand">amigo<span className="brand-dot">.</span></span><h1>Seu resultado privado</h1></header>
    <section className="card">
      <p className="field-help">Este link é uma credencial: qualquer pessoa com ele poderá consultar o resultado autorizado após a liberação. Não o publique nem encaminhe para outras pessoas.</p>
      {error && <p role="alert" className="error">{error}</p>}<p role="status">{notice}</p>
      {!token ? <p role="alert">Link ausente ou inválido. Reabra o link privado completo recebido do organizador.</p> : <>
        <button className="text-button" disabled={loading || busy} onClick={() => setRetry(value => value + 1)}>Atualizar acesso ao resultado</button>
        {loading ? <p role="status">Verificando acesso, sem revelar…</p> : inspection && <>
          <h2>{inspection.context.eventName}</h2><p>{inspection.context.familyName}</p>
          <p>Resultado de <strong>{inspection.context.subjectName}</strong></p>
          <p>{inspection.context.kind === 'guardian' ? `Acesso autorizado ao responsável ${inspection.context.accessRecipientName}. Não inclui outros resultados.` : 'Acesso próprio, somente a este resultado.'}</p>
          <ResultReveal key={retry} enabled={inspection.context.released} label={`o resultado de ${inspection.context.subjectName}`} onReveal={() => api.revealResult(token)} />
          <p className="field-help">O link expira em {inspection.expiresAt ? new Date(inspection.expiresAt).toLocaleString('pt-BR') : 'data indisponível'}. Abrir esta página não registra uma revelação.</p>
          <details><summary>Guardar este acesso na minha conta (opcional)</summary>
            <p>Não é necessário ter conta para consultar pelo link. Para guardar em “Meus resultados”, entre em uma conta já existente e confirme o vínculo. Não associamos por e-mail, nome ou papel de organizador. O link continua válido até expirar, ser substituído ou revogado.</p>
            {inspection.hasAccount && <p>Este acesso já possui vínculo com uma conta. Outra conta não poderá substituí-lo.</p>}
            {!session ? <form onSubmit={e => { e.preventDefault(); void operation(async () => { await api.login(email, password); setSession(await api.me()); }); }}>
              <label htmlFor="result-email">E-mail da conta existente</label><input id="result-email" type="email" autoComplete="username" required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} />
              <label htmlFor="result-password">Senha da conta existente</label><input id="result-password" type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} />
              <button className="button secondary" disabled={busy}>Entrar para vincular</button>
              <p><a href="/" target="_blank" rel="noreferrer">Usar outro método de login em outra aba</a></p>
              <button type="button" className="text-button" disabled={busy} onClick={() => { void operation(async () => { setSession(await api.me()); }); }}>Verificar conta já conectada</button>
            </form> : <><p>Conta escolhida: <strong>{session.user.displayName}</strong>. Exige login nos últimos cinco minutos.</p>
              <label className="checkbox-field"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />Confirmo que este acesso me foi destinado e quero vinculá-lo à conta {session.user.displayName}.</label>
              <button className="button secondary" disabled={busy || !consent} onClick={() => { void operation(async () => { await api.claimResult(token); setConsent(false); setNotice('Acesso vinculado. Disponível em Meus resultados enquanto não for revogado ou substituído.'); }); }}>Vincular acesso à minha conta</button>
            </>}
          </details>
        </>}
      </>}
    </section><p className="access-footnote">O código foi removido do endereço e fica só na memória. Se recarregar, reabra o link original. Ao sair desta aba, o resultado é ocultado.</p><a href="/">Ir para minha conta</a>
  </main>;
}

export function MyResults({ api, onExpired }: { api: Api; onExpired: () => void }) {
  const [rows, setRows] = useState<MyResult[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setRows([]); setError(''); setLoading(true);
    api.myResults(controller.signal).then(data => { if (!controller.signal.aborted) setRows(data.accesses); })
      .catch(failure => { if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'Não foi possível carregar.'); if (failure instanceof ApiError && failure.status === 401) onExpired(); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, onExpired, retry]);
  return <section aria-label="Meus resultados"><h2>Meus resultados</h2><p>Somente acessos vinculados explicitamente a esta conta. Ser administrador, organizador ou responsável cadastrado não concede consulta automaticamente.</p>
    <button className="text-button" disabled={loading} onClick={() => setRetry(value => value + 1)}>Atualizar meus resultados</button>
    {error && <p role="alert" className="error">{error}</p>}{loading ? <p role="status">Carregando acessos…</p> : rows.length === 0 ? <p className="empty-state">Nenhum acesso vinculado. Abra seu link privado e escolha guardar o acesso nesta conta.</p> : rows.map(row => <article className="card" key={`${row.id}-${retry}`}><h3>{row.eventName} · {row.subjectName}</h3><p>{row.familyName} · {row.kind === 'guardian' ? `Responsável autorizado: ${row.accessRecipientName}` : 'Acesso próprio'}</p><ResultReveal label={`o resultado de ${row.subjectName}`} enabled={row.released} onReveal={() => api.revealMine(row.id)} onExpired={onExpired} /></article>)}
  </section>;
}
