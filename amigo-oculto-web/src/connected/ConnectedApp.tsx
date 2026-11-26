import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessForm } from './AccessForm';
import { AdminPanel } from './AdminPanel';
import { OrganizerPanel } from './OrganizerPanel';
import { EmailLinkForm } from './EmailLinkForm';
import { MyResults } from './ResultConsultation';
import { ApiError, createApi, readAccessFragment, validateGoogleRedirect, type AccessLink, type Family, type Session, type GoogleReturn } from './api';

export function ConnectedApp({ initialAccess = { kind: null, token: null, invalid: false }, googleReturn = null }: { initialAccess?: AccessLink; googleReturn?: GoogleReturn }) {
  const [api] = useState(createApi);
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootRetry, setBootRetry] = useState(0);
  const [token, setToken] = useState(initialAccess.kind === 'invitation' ? initialAccess.token : null);
  const [mailLink, setMailLink] = useState<{ token: string; reset: boolean } | null>(initialAccess.token && ['email-login', 'password-reset'].includes(initialAccess.kind || '') ? { token: initialAccess.token, reset: initialAccess.kind === 'password-reset' } : null);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleLinked, setGoogleLinked] = useState<boolean | null>(null);
  const [googleStatusLoading, setGoogleStatusLoading] = useState(true);
  const [googleCheck, setGoogleCheck] = useState(0);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [panel, setPanel] = useState<'admin' | 'families' | 'results'>('families');
  const [families, setFamilies] = useState<Family[]>([]);
  const [familyState, setFamilyState] = useState<'loading' | 'ready' | 'error'>('loading');
  const loadingFamilies = familyState === 'loading';
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(googleReturn === 'link-required' ? 'Entre primeiro com senha ou link de e-mail e conecte o Google na sua conta. Se ainda não tem conta, use o convite recebido. Não unimos contas automaticamente por e-mail.' : googleReturn === 'rate-limited' ? 'Muitas tentativas de acesso. Aguarde alguns minutos antes de iniciar um novo fluxo Google.' : googleReturn === 'failed' ? 'Não foi possível confirmar o Google. Confira a conta escolhida; para vincular, saia e entre novamente se necessário.' : initialAccess.invalid ? initialAccess.kind === 'invitation' ? 'O link de convite está incompleto ou inválido. Peça um novo à administração.' : 'O link de acesso está incompleto ou inválido. Peça um novo.' : '');
  const [notice, setNotice] = useState(googleReturn === 'success' || googleReturn === 'linked' ? 'Retorno do Google recebido. Seu acesso e suas permissões serão verificados pelo sistema.' : '');
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const operationRunning = useRef(false);
  const global = panel === 'admin' && Boolean(session?.roles.platformAdmin);

  const expired = useCallback(() => {
    api.clear(); setSession(null); setFamilies([]); setMenuOpen(false);
    setError('Sua sessão terminou. Entre novamente para continuar.');
  }, [api]);

  useEffect(() => {
    const receiveInvitation = () => {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      if (!['convite', 'acesso', 'redefinir'].some(key => fragment.has(key))) return;
      const received = readAccessFragment();
      if (received.kind === 'invitation') { setToken(received.token); setMailLink(null); }
      else if (received.token) setMailLink({ token: received.token, reset: received.kind === 'password-reset' });
      else { setMailLink(null); setToken(null); }
      setNotice('');
      setError(received.invalid ? received.kind === 'invitation' ? 'O link de convite está incompleto ou inválido. Peça um novo à administração.' : 'O link de acesso está incompleto ou inválido. Peça um novo.' : '');
    };
    window.addEventListener('hashchange', receiveInvitation);
    return () => window.removeEventListener('hashchange', receiveInvitation);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api.options(controller.signal).then(options => { if (!controller.signal.aborted) { setEmailEnabled(options.emailLink === true && options.passwordRecovery === true); setGoogleEnabled(options.google === true); } })
      .catch(() => { if (!controller.signal.aborted) setEmailEnabled(false); })
      .finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [api]);

  useEffect(() => {
    setGoogleLinked(null); setGoogleStatusLoading(true);
    if (!session || !googleEnabled) return;
    const controller = new AbortController();
    api.googleStatus(controller.signal).then(result => { if (!controller.signal.aborted) setGoogleLinked(result.linked); })
      .catch(failure => { if (!controller.signal.aborted && failure instanceof ApiError && failure.status === 401) expired(); })
      .finally(() => { if (!controller.signal.aborted) setGoogleStatusLoading(false); });
    return () => controller.abort();
  }, [session, googleEnabled, googleCheck, api, expired]);

  useEffect(() => {
    const controller = new AbortController();
    setBooting(true);
    api.me(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setSession(result); setPanel(result.roles.platformAdmin ? 'admin' : 'families');
    }).catch(failure => {
      if (controller.signal.aborted) return;
      if (!(failure instanceof ApiError && failure.status === 401)) setError(failure instanceof Error ? failure.message : 'Não foi possível verificar seu acesso.');
    }).finally(() => { if (!controller.signal.aborted) setBooting(false); });
    return () => controller.abort();
  }, [api, bootRetry]);

  useEffect(() => {
    setFamilies([]);
    if (!session) return;
    const controller = new AbortController();
    setFamilyState('loading');
    api.families(global, controller.signal).then(result => {
      if (!controller.signal.aborted) { setFamilies(result.families); setFamilyState('ready'); }
    }).catch(failure => {
      if (controller.signal.aborted) return;
      setFamilyState('error');
      if (failure instanceof ApiError && failure.status === 401) expired();
      else setError(failure instanceof Error ? failure.message : 'Não foi possível carregar famílias.');
    });
    return () => controller.abort();
  }, [session, global, refresh, api, expired]);

  async function operation<T>(work: () => Promise<T>): Promise<{ value: T } | null> {
    if (operationRunning.current) return null;
    operationRunning.current = true;
    setPending(true); setError(''); setNotice('');
    try { return { value: await work() }; }
    catch (failure) {
      if (failure instanceof ApiError && failure.status === 401 && session) expired();
      else {
        setError(failure instanceof Error ? failure.message : 'Não foi possível concluir a operação.');
        if (session && failure instanceof ApiError && (failure.status === 0 || failure.status >= 500)) {
          setFamilies([]); setFamilyState('error'); // Reconcile with the server before another mutation.
        }
      }
      return null;
    } finally { operationRunning.current = false; setPending(false); }
  }

  async function signedIn() {
    const result = await api.me();
    setFamilies([]); setFamilyState('loading'); setMenuOpen(false);
    setSession(result); setPanel(result.roles.platformAdmin ? 'admin' : 'families');
  }

  async function startGoogle(intent: 'login' | 'link' | 'invitation') {
    await operation(async () => {
      const result = await api.startGoogle(intent, intent === 'invitation' ? token || undefined : undefined);
      window.location.assign(validateGoogleRedirect(result.url, window.location.origin, __GOOGLE_TEST__));
    });
  }

  function changePanel(next: 'admin' | 'families' | 'results') {
    if (next !== panel) { setPanel(next); setFamilies([]); setFamilyState('loading'); setError(''); setNotice(''); }
    setMenuOpen(false);
    requestAnimationFrame(() => heading.current?.focus());
  }

  return <>
    <a className="skip-link" href="#connected-main">Pular para o conteúdo</a>
    <div className="demo-banner"><strong>Desenvolvimento local · API 2.0</strong><span>Dados do banco V2 · {emailEnabled ? 'caixa de e-mail local, sem envio externo' : 'sem envio de e-mail'} · não é a demonstração</span></div>
    {mailLink ? <main id="connected-main" className="access-layout"><header className="access-brand"><span className="brand">amigo<span className="brand-dot">.</span></span><p>Seu acesso, sem complicar.</p></header>
      {error && <p role="alert" className="error connected-error">{error}</p>}
      {booting || optionsLoading ? <p role="status">Verificando o método de acesso…</p> : <EmailLinkForm reset={mailLink.reset} pending={pending} enabled={emailEnabled} currentName={session?.user.displayName} onDiscard={() => { setMailLink(null); setError(''); }} onSubmit={async password => {
        await operation(async () => {
          if (mailLink.reset) {
            await api.resetPassword(mailLink.token, password); setSession(null); setFamilies([]); setNotice('Senha atualizada. Entre novamente com a nova senha.');
          } else {
            await api.consumeEmail(mailLink.token); setSession(null); setFamilies([]); setBooting(true);
            setBootRetry(value => value + 1); setNotice('Acesso confirmado pelo link de e-mail.');
          }
          setMailLink(null);
        });
      }} />}
    </main> : !session ? <main id="connected-main" className="access-layout">
      <header className="access-brand"><span className="brand">amigo<span className="brand-dot">.</span></span><p>O melhor é estar junto.</p></header>
      {booting ? <p role="status">Verificando seu acesso…</p> : <>
        {token && <div className="privacy-banner"><strong>Você recebeu um convite de organização.</strong><p>Use a conta correspondente ao e-mail convidado, ou crie seu acesso. O convite concede permissão somente à família que o emitiu.</p></div>}
        {error && <div className="card"><p role="alert" className="error">{error}</p><button className="text-button" disabled={pending} onClick={() => { setError(''); setBootRetry(value => value + 1); }}>Verificar acesso novamente</button></div>}
        <p role="status" className={`notice${notice ? ' visible' : ''}`}>{notice}</p>
        <AccessForm invited={Boolean(token)} pending={pending} emailEnabled={emailEnabled} googleEnabled={googleEnabled} onGoogle={() => startGoogle(token ? 'invitation' : 'login')} onRequestEmail={async (email, reset) => { await operation(async () => { const result = await api.requestEmail(email, reset); setNotice(result.message); }); }} onLogin={async (email, password) => { await operation(async () => { await api.login(email, password); await signedIn(); }); }} onAccept={async (name, password) => {
          if (!token) return;
          await operation(async () => { await api.acceptNew(token, name, password); setToken(null); await signedIn(); setNotice('Convite aceito. Seu acesso foi criado.'); });
        }} />
        {token && <p className="access-footnote">O código foi retirado do endereço e fica só na memória desta página. Se recarregar antes de aceitar, reabra o link original do convite.</p>}
      </>}
    </main> : <div className="app-shell">
      <aside className="sidebar" onKeyDown={event => { if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menu.current?.focus(); } }}>
        <div className="sidebar-heading"><a className="brand" href="#connected-main" aria-label="Amigo, ir ao conteúdo">amigo<span className="brand-dot">.</span></a><button ref={menu} className="button secondary menu-toggle" aria-expanded={menuOpen} aria-controls="connected-navigation" onClick={() => setMenuOpen(value => !value)}>{menuOpen ? 'Fechar menu' : 'Menu'}</button></div>
        <p className="brand-caption">Sua conta. Suas permissões.</p><div className="workspace-label">SUA CONTA</div>
        <nav id="connected-navigation" className="context-navigation" data-open={menuOpen} aria-label="Áreas autorizadas">
          {session.roles.platformAdmin && <button aria-current={global ? 'page' : undefined} disabled={pending} onClick={() => changePanel('admin')}>Administração geral</button>}
          <button aria-current={panel === 'families' ? 'page' : undefined} disabled={pending} onClick={() => changePanel('families')}>Minhas famílias</button>
          <button aria-current={panel === 'results' ? 'page' : undefined} disabled={pending} onClick={() => changePanel('results')}>Meus resultados</button>
        </nav>
        <div className="sidebar-note"><p>Sem troca de identidade.<br /><strong>Cada papel no seu contexto.</strong></p></div>
        <div className="profile"><div><strong>{session.user.displayName}</strong><small>Conta autenticada na API V2</small></div></div>
      </aside>
      <main id="connected-main" className="main-content">
        <header className="topbar"><span>{panel === 'results' ? 'Minha conta / Meus resultados' : global ? 'Plataforma / Administração geral' : 'Minha conta / Famílias autorizadas'}</span><button className="button secondary" disabled={pending} onClick={() => { void operation(async () => { await api.logout(); setSession(null); setFamilies([]); setNotice(''); }); }}>Sair</button></header>
        <div className="page-intro"><span className="eyebrow">FEITO PARA APROXIMAR</span><h1 tabIndex={-1} ref={heading}>{panel === 'results' ? 'Seu amigo oculto, só para você.' : global ? 'Um lugar para cuidar da plataforma.' : 'Vamos cuidar dos próximos encontros.'}</h1><p>{panel === 'results' ? 'Consulte com privacidade os acessos que você vinculou à sua conta.' : global ? 'Crie famílias e convide quem vai organizar cada uma delas.' : 'Aqui aparecem somente as famílias que você pode organizar.'}</p></div>
        {error && <p role="alert" className="error connected-error">{error}</p>}
        <p role="status" className={`notice${notice ? ' visible' : ''}`}>{notice}</p>
        {googleEnabled && <section className="card"><h2>Acesso Google da minha conta</h2><p className="field-help">Conta atual: {session.user.displayName}. Conectar exige acesso recente (até cinco minutos) e confirmação da conta Google. Se necessário, saia e entre novamente. Isso não cria famílias nem altera papéis.</p>
          {googleLinked === true ? <p className="field-help">Google conectado à sua conta.</p> : googleLinked === false ? <button className="button secondary" disabled={pending} onClick={() => { void startGoogle('link'); }}>Conectar Google à minha conta</button> : <><p className="field-help">{googleStatusLoading ? 'Verificando conexão Google…' : 'Não foi possível confirmar a conexão com Google.'}</p><button className="text-button" disabled={pending || googleStatusLoading} onClick={() => setGoogleCheck(value => value + 1)}>Verificar conexão Google</button></>}
        </section>}
        {token && <section className="card"><h2>Aceitar convite com esta conta</h2><p className="field-help">Você está como {session.user.displayName}. O e-mail desta conta precisa corresponder ao destinatário do convite.</p><button className="button primary" disabled={pending} onClick={() => { void operation(async () => { await api.acceptExisting(token); setToken(null); setPanel('families'); setRefresh(value => value + 1); setNotice('Convite aceito. Família adicionada ao seu espaço de organização.'); }); }}>Aceitar convite</button><button className="text-button" disabled={pending} onClick={() => setToken(null)}>Descartar deste dispositivo</button></section>}
        {panel !== 'results' && <div className="data-refresh"><button className="text-button" disabled={pending || loadingFamilies} onClick={() => { setError(''); setRefresh(value => value + 1); }}>Atualizar famílias</button>{loadingFamilies && <span role="status">Carregando famílias…</span>}</div>}
        {panel === 'results' ? <MyResults api={api} onExpired={expired} /> : global ? <AdminPanel families={families} listState={familyState} busy={pending || loadingFamilies} onCreate={async name => {
          const result = await operation(() => api.createFamily(name));
          if (!result) return false;
          setFamilies(current => [...current, result.value.family].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
          setNotice('Família criada. Agora você pode convidar um organizador.'); return true;
        }} onInvite={async (family, email) => {
          const result = await operation(() => api.invite(family.id, email));
          if (!result) return null;
          const url = new URL('/', window.location.origin);
          url.hash = new URLSearchParams({ convite: result.value.invitation.token }).toString();
          return { url: url.toString(), expiresAt: result.value.invitation.expiresAt };
        }} /> : <OrganizerPanel key={refresh} families={families} listState={familyState} api={api} onExpired={expired} onBusy={setPending} />}
        <footer>Amigo <span aria-hidden="true">✳</span> Versão 2.0 em desenvolvimento · sem dados da versão estável</footer>
      </main>
    </div>}
  </>;
}
