import { useEffect, useRef, useState, type FormEvent } from 'react';
import { initialPeople, kindLabels, type Person, type View } from './demo';
import { FamilyIdentity } from './FamilyIdentity';

function Gift({ className = '' }: { className?: string }) {
  return <svg className={className} width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d="M4 10h16v10H4zM3 6h18v4H3zM12 6v14M12 6H8a2 2 0 1 1 2-2l2 2Zm0 0h4a2 2 0 1 0-2-2l-2 2Z" />
  </svg>;
}

function PersonForm({ people, onAdd, onClose }: {
  people: Person[]; onAdd: (person: Person) => void; onClose: () => void;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Person['kind']>('member');
  const [guardians, setGuardians] = useState<string[]>([]);
  const [ownResult, setOwnResult] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { nameInput.current?.focus(); }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('Informe como a pessoa se chama.');
    if (kind === 'dependent' && guardians.length === 0) return setError('Selecione pelo menos um responsável.');
    onAdd({ id: crypto.randomUUID(), name: name.trim(), kind, confirmed: false,
      guardians: kind === 'dependent' ? guardians : [], receivesOwnResult: kind !== 'dependent' || ownResult });
  }

  return <section className="card form-card" aria-labelledby="person-form-title">
    <div className="section-heading"><h3 id="person-form-title">Vamos incluir alguém?</h3><button className="text-button" onClick={onClose}>Cancelar</button></div>
    <p>Não precisa ter conta, e-mail ou celular. Você pode ajudar essa pessoa depois.</p>
    <form onSubmit={submit}>
      <label htmlFor="person-name">Nome da pessoa</label>
      <input ref={nameInput} id="person-name" value={name} maxLength={120} autoComplete="off" required
        aria-describedby={error ? 'person-error' : undefined} onChange={event => { setName(event.target.value); setError(''); }} />
      <label htmlFor="person-kind">Como vai participar?</label>
      <select id="person-kind" aria-describedby="person-kind-help" value={kind} onChange={event => { setKind(event.target.value as Person['kind']); setError(''); }}>
        <option value="member">Manter na lista da família</option><option value="guest">Convidar só para este evento</option><option value="dependent">Com ajuda de um responsável</option>
      </select>
      <p id="person-kind-help" className="field-help">{kind === 'dependent' ? 'O responsável pode acompanhar o resultado. Ser dependente não muda as regras do sorteio.' : 'Todos participam do sorteio da mesma forma. A diferença é apenas manter a pessoa na lista da família ou convidá-la só para este evento; isso não dá poderes de organização.'}</p>
      {kind === 'dependent' && <>
        <fieldset><legend>Quem pode acompanhar o resultado?</legend><p>Você pode escolher mais de um responsável.</p>
          {people.filter(person => person.kind !== 'dependent').map(person => <label className="check-label" key={person.id}>
            <input type="checkbox" checked={guardians.includes(person.id)} onChange={event => setGuardians(current => event.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))} />{person.name}
          </label>)}
        </fieldset>
        <label className="check-label"><input type="checkbox" checked={ownResult} onChange={event => setOwnResult(event.target.checked)} />A pessoa também pode acessar o próprio resultado</label>
      </>}
      {error && <p id="person-error" role="alert" className="error">{error}</p>}
      <button className="button primary" type="submit">Adicionar à demonstração</button>
    </form>
  </section>;
}

export function App() {
  const [view, setView] = useState<View>('organizer');
  const [people, setPeople] = useState<Person[]>(initialPeople);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [releaseConfirmation, setReleaseConfirmation] = useState(false);
  const [released, setReleased] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [resultOwner, setResultOwner] = useState('ana');
  const [notice, setNotice] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [familyImage, setFamilyImage] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmed = people.filter(person => person.confirmed).length;
  const matchingPeople = people.filter(person => person.name.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')));

  function switchView(next: View) {
    setView(next); setNotice(''); setAdding(false); setReleaseConfirmation(false); setMenuOpen(false);
    requestAnimationFrame(() => heading.current?.focus());
  }

  function closeForm() { setAdding(false); requestAnimationFrame(() => addButton.current?.focus()); }

  const titles: Record<View, string> = { organizer: 'Um encontro começa com carinho.', participant: 'Seu próximo presente começa aqui.', platform: 'Um lugar para cuidar da plataforma.' };

  return <>
    <a className="skip-link" href="#main-content">Pular para o conteúdo</a>
    <div className="demo-banner"><strong>Protótipo 2.0</strong><span>Dados fictícios · alterações só nesta tela · nenhum e-mail enviado</span></div>
    <div className="app-shell">
      <aside className="sidebar" onKeyDown={event => {
        if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus(); }
      }}>
        <div className="sidebar-heading"><a className="brand" href="#main-content" aria-label="Amigo, ir ao conteúdo"><span className="brand-mark"><Gift /></span>amigo<span className="brand-dot">.</span></a>
          <button ref={menuButton} className="menu-toggle button secondary" aria-expanded={menuOpen} aria-controls="context-navigation" onClick={() => setMenuOpen(current => !current)}><span aria-hidden="true">{menuOpen ? '×' : '☰'}</span>{menuOpen ? 'Fechar menu' : 'Menu'}</button>
        </div>
        <p className="brand-caption">O melhor é estar junto.</p>
        <div className="workspace-label">EXPLORAR O PROTÓTIPO</div>
        <nav id="context-navigation" className="context-navigation" data-open={menuOpen} aria-label="Contextos de demonstração">
          <button aria-current={view === 'organizer' ? 'page' : undefined} onClick={() => switchView('organizer')}><span aria-hidden="true">⌂</span> Organizar a família</button>
          <button aria-current={view === 'participant' ? 'page' : undefined} onClick={() => switchView('participant')}><Gift /> Meu resultado</button>
          <button aria-current={view === 'platform' ? 'page' : undefined} onClick={() => switchView('platform')}><span aria-hidden="true">▦</span> Administração geral</button>
        </nav>
        <div className="sidebar-note"><span className="tiny-star" aria-hidden="true">✳</span><p>Menos complicação.<br /><strong>Mais conexão.</strong></p></div>
        <div className="profile"><span className="avatar">AO</span><div><strong>Ana Oliveira</strong><small>Perfil fictício de demonstração</small></div></div>
      </aside>

      <main id="main-content" className="main-content">
        <header className="topbar"><span>{view === 'platform' ? 'Plataforma / Visão geral' : 'Família Oliveira / Natal 2026'}</span><span className="tag">{view === 'platform' ? 'Administrador geral' : view === 'organizer' ? 'Organizadora' : 'Participante e responsável'}</span></header>
        <div className="page-intro"><span className="eyebrow">{view === 'platform' ? 'BASTIDORES DO AMIGO' : 'FEITO PARA A SUA FAMÍLIA'}</span><h1 ref={heading} tabIndex={-1}>{titles[view]}</h1><p>{view === 'organizer' ? 'Organize os detalhes. A gente ajuda a manter a surpresa.' : view === 'participant' ? 'Tudo o que você precisa, sem estragar a surpresa.' : 'Famílias, convites e operação. Os resultados continuam privados.'}</p></div>
        <p role="status" className={`notice${notice ? ' visible' : ''}`}>{notice}</p>
        {view !== 'platform' && <FamilyIdentity image={familyImage} onImageChange={setFamilyImage} editable={view === 'organizer'} />}

        {view === 'organizer' && <>
          <section className="event-hero" aria-labelledby="event-title"><div><span className="eyebrow">NOSSO PRÓXIMO ENCONTRO</span><h2 id="event-title">Natal em família <span>2026</span></h2><p>24 de dezembro, às 20h · Horário de Brasília</p><div className="hero-tags"><span>Presentes de R$ 50 a R$ 100</span><span>Na casa da vovó</span></div><p className="event-instructions">Traga um prato para compartilhar e o presente bem escondido.</p></div><div className="hero-art" aria-hidden="true"><Gift /><span>feito de<br /><em>boas surpresas.</em></span></div></section>
          <div className="stats-grid"><article className="stat"><span>Na nossa lista</span><strong>{people.length}<small> pessoas</small></strong></article><article className="stat"><span>Presença confirmada</span><strong>{confirmed}<small> de {people.length}</small></strong></article><article className="stat"><span>Respostas até</span><strong>10 dez<small> às 23h59</small></strong></article></div>
          <section className="card next-step"><div><span className="eyebrow">CADA COISA NO SEU TEMPO</span><h2>{released ? 'Resultados liberados na demonstração' : 'Primeiro confirmar, depois surpreender.'}</h2><p>{released ? 'Na versão final, cada pessoa acessará somente o resultado autorizado.' : 'O sorteio real usará apenas participações confirmadas. Calcular e liberar serão ações separadas.'}</p></div><span className="status-pill">{released ? 'Demonstração liberada' : 'Aguardando confirmações'}</span></section>
          <section className="card people-section" aria-labelledby="people-title">
            <div className="section-heading"><div><h2 id="people-title">Quem vai estar junto</h2><p>Com conta ou sem conta, tem lugar para todo mundo.</p></div><button ref={addButton} className="button primary" aria-expanded={adding} onClick={() => setAdding(true)}>+ Adicionar pessoa</button></div>
            <label className="search-label" htmlFor="search">Buscar participante</label><input className="search" id="search" type="search" placeholder="Buscar pelo nome…" value={query} onChange={event => setQuery(event.target.value)} />
            <ul className="people-list">{matchingPeople.map(person => <li key={person.id}><span className="avatar" aria-hidden="true">{person.name.split(' ').map(word => word[0]).slice(0, 2).join('')}</span><div className="person-description"><strong>{person.name}</strong><span>{kindLabels[person.kind]}{person.guardians.length > 0 && ` · ${person.guardians.length} responsáveis`}</span></div><span className={`status-pill ${person.confirmed ? 'confirmed' : 'pending'}`}>{person.confirmed ? 'Confirmado' : 'A confirmar'}</span></li>)}</ul>
            {matchingPeople.length === 0 && <p className="empty-state">Ninguém com esse nome por aqui. Tente outra busca.</p>}
          </section>
          {adding && <PersonForm people={people} onClose={closeForm} onAdd={person => { setPeople(current => [...current, person]); setQuery(''); setNotice(`${person.name} foi adicionado à demonstração. Nada foi salvo no servidor.`); closeForm(); }} />}
          <section className="prototype-controls card"><h2>Experimentar a liberação</h2><p>Controle exclusivo do protótipo: não executa sorteio e não valida restrições. Os resultados de exemplo já estão definidos e são fictícios.</p>
            {!released && !releaseConfirmation && <button className="button secondary" onClick={() => setReleaseConfirmation(true)}>Simular liberação dos resultados</button>}
            {releaseConfirmation && !released && <div className="confirmation"><p>Quer tornar os resultados fictícios acessíveis no painel de participante?</p><button className="button primary" onClick={() => { setReleased(true); setReleaseConfirmation(false); setNotice('Liberação simulada. Experimente o painel Meu resultado. Nenhum e-mail foi enviado.'); }}>Confirmar liberação simulada</button><button className="text-button" onClick={() => setReleaseConfirmation(false)}>Cancelar liberação</button></div>}
            {released && <button className="button secondary" onClick={() => { setReleased(false); setRevealed({}); setNotice('Demonstração voltou ao estado não liberado.'); }}>Reiniciar demonstração de acesso</button>}
          </section>
        </>}

        {view === 'participant' && <>
          <section className="card participant-switch"><label htmlFor="result-owner">De quem você está cuidando?</label><select id="result-owner" value={resultOwner} onChange={event => setResultOwner(event.target.value)}><option value="ana">Meu resultado — Ana</option><option value="bia">Resultado de Bia — dependente</option></select><p>Ana e Marcos são responsáveis por Bia neste exemplo. Na versão final, esses acessos serão validados no servidor.</p></section>
          <section className="result-card" aria-labelledby="result-title"><span className="eyebrow">NATAL EM FAMÍLIA · 2026</span><Gift className="result-gift" /><h2 id="result-title">{!released ? 'A surpresa está sendo preparada.' : !revealed[resultOwner] ? 'Pronto para descobrir?' : resultOwner === 'ana' ? 'Você tirou Marcos!' : 'Bia tirou Helena!'}</h2>
            {!released ? <p>O resultado aparece aqui depois que a organização liberar. Não é preciso pedir um novo link.</p> : !revealed[resultOwner] ? <><p>Confira se ninguém está olhando sua tela antes de revelar.</p><button className="button primary" onClick={() => { setRevealed(current => ({ ...current, [resultOwner]: true })); setNotice('Visualização registrada apenas nesta demonstração.'); }}>Revelar {resultOwner === 'ana' ? 'meu resultado' : 'resultado de Bia'}</button></> : <><p>Um presente com a cara de quem vai receber.</p><div className="wish-list"><h3>Sugestões de presentes</h3><ul>{resultOwner === 'ana' ? <><li>Um livro de receitas para experimentar em família</li><li>Uma caneca de cerâmica</li></> : <><li>Um caderno de desenho</li><li>Lápis de cor</li></>}</ul></div><p className="privacy-note">Visualização de exemplo registrada. O organizador não vê o nome sorteado neste painel.</p></>}
          </section>
          <div className="soft-note"><strong>Participar também pode ser simples.</strong><p>Quem não tiver conta poderá abrir um link individual seguro. Essa credencial será implementada em uma próxima etapa; não há links reais neste protótipo.</p></div>
        </>}

        {view === 'platform' && <>
          <div className="privacy-banner"><strong>Administrar não é conhecer os segredos.</strong><p>O papel global não concede acesso aos resultados, links individuais ou listas privadas.</p></div>
          <div className="stats-grid"><article className="stat"><span>Famílias de exemplo</span><strong>2</strong></article><article className="stat"><span>Convites pendentes</span><strong>1</strong></article><article className="stat"><span>Envios reais</span><strong>0</strong></article></div>
          <section className="card"><div className="section-heading"><div><h2>Famílias na plataforma</h2><p>Visão operacional com o mínimo de dados necessário.</p></div></div><ul className="family-list"><li><div className="family-list-identity">{familyImage ? <img className="family-image" src={familyImage} alt="Imagem da Família Oliveira" /> : <span className="family-image family-placeholder" aria-hidden="true">FO</span>}<div><strong>Família Oliveira</strong><p>Organizadora: Ana Oliveira · Exemplo fictício</p></div></div><span className="status-pill confirmed">Ativa</span></li><li><div className="family-list-identity"><span className="family-image family-placeholder" aria-hidden="true">FM</span><div><strong>Família Martins</strong><p>Organizador: convite fictício pendente</p></div></div><span className="status-pill pending">Aguardando aceite</span></li></ul></section>
          <div className="admin-grid"><section className="card"><span className="eyebrow">COMUNICAÇÕES</span><h2>E-mail sem mistério</h2><p>Nenhum envio realizado. Provedor e remetente ainda serão configurados; a integração automática com WhatsApp não faz parte do produto.</p></section><section className="card"><span className="eyebrow">RASTREABILIDADE</span><h2>Ações com contexto</h2><p>A auditoria real registrará quem agiu, em qual família e quando. Este protótipo não altera contas, papéis ou configurações.</p></section></div>
        </>}
        <footer>Amigo <span aria-hidden="true">✳</span> Feito para aproximar, não complicar. <span>Prévia de experiência · v2.0</span></footer>
      </main>
    </div>
  </>;
}
