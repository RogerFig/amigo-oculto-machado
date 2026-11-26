import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Family } from './api';

export function FamilyMark({ name }: { name: string }) {
  return <span className="family-image family-placeholder" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('pt-BR')}</span>;
}

export function AdminPanel({ families, listState, busy, onCreate, onInvite }: {
  families: Family[]; listState: 'loading' | 'ready' | 'error'; busy: boolean; onCreate: (name: string) => Promise<boolean>;
  onInvite: (family: Family, email: string) => Promise<{ url: string; expiresAt: string } | null>;
}) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState<Family | null>(null);
  const [email, setEmail] = useState('');
  const [invitation, setInvitation] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const linkField = useRef<HTMLTextAreaElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const inviteButton = useRef<HTMLButtonElement | null>(null);
  const disabled = busy || listState !== 'ready';
  useEffect(() => { if (target) emailField.current?.focus(); }, [target]);
  async function create(event: FormEvent) { event.preventDefault(); if (!disabled && await onCreate(name)) setName(''); }
  async function invite(event: FormEvent) { event.preventDefault(); if (!target || disabled) return; setInvitation(null); setCopyNotice(''); setInvitation(await onInvite(target, email)); }
  async function copy() {
    try { await navigator.clipboard.writeText(invitation!.url); setCopyNotice('Link copiado. Confira o destinatário antes de compartilhar.'); }
    catch { linkField.current?.focus(); linkField.current?.select(); setCopyNotice('Selecione e copie o link manualmente.'); }
  }

  return <>
    <div className="privacy-banner"><strong>Cuidar da plataforma, sem abrir os segredos.</strong><p>Criar uma família não torna você organizador dela. Os resultados continuam privados.</p></div>
    <section className="card"><h2>Criar família</h2><p className="field-help">Essa ação está disponível somente para o administrador geral.</p>
      <form onSubmit={create} aria-busy={busy}><label htmlFor="family-name">Nome da família</label><input id="family-name" required maxLength={120} value={name} disabled={disabled} onChange={event => setName(event.target.value)} /><button className="button primary" disabled={disabled}>{busy ? 'Aguarde…' : 'Criar família'}</button></form>
    </section>
    <section className="card" aria-labelledby="families-title"><h2 id="families-title">Famílias na plataforma</h2><p className="field-help">Até 100 famílias por consulta nesta etapa. Imagens persistentes serão integradas depois; por enquanto, mostramos iniciais.</p>
      {listState !== 'ready' ? <p className="empty-state">{listState === 'loading' ? 'Consultando famílias…' : 'A lista de famílias está indisponível. Use Atualizar famílias para tentar novamente.'}</p> : families.length === 0 ? <p className="empty-state">Nenhuma família cadastrada. Comece criando a primeira acima.</p> : <ul className="family-list">{families.map(family => <li key={family.id}>
        <div className="family-list-identity"><FamilyMark name={family.name} /><div><strong>{family.name}</strong><p>{family.status === 'active' ? 'Ativa' : 'Suspensa'}</p></div></div>
        {family.status === 'active' && <button className="button secondary" disabled={busy} onClick={event => { inviteButton.current = event.currentTarget; setTarget(family); setEmail(''); setInvitation(null); setCopyNotice(''); }}>Convidar organizador<span className="visually-hidden"> para {family.name}</span></button>}
      </li>)}</ul>}
    </section>
    {target && <section key={target.id} className="card invitation-editor" aria-labelledby="invite-title"><div className="section-heading"><h2 id="invite-title">Convidar organizador para {target.name}</h2><button className="text-button" disabled={busy} onClick={() => { setTarget(null); setInvitation(null); inviteButton.current?.focus(); }}>Fechar convite</button></div>
      <p className="field-help">O convite concede organização somente nesta família. Não concede administração geral.</p>
      <form onSubmit={invite} aria-busy={busy}><label htmlFor="invite-email">E-mail do organizador</label><input ref={emailField} id="invite-email" type="email" autoComplete="email" required maxLength={254} value={email} disabled={disabled} onChange={event => setEmail(event.target.value)} /><button className="button primary" disabled={disabled}>{busy ? 'Aguarde…' : 'Gerar convite'}</button></form>
      {invitation && <div className="generated-invitation"><strong>Convite gerado — nenhum e-mail foi enviado.</strong><p>Compartilhe somente com a pessoa convidada. Gerar outro para o mesmo e-mail e família invalida o anterior ainda não usado.</p><p>Válido até {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(invitation.expiresAt))} (horário deste dispositivo).</p><label htmlFor="invitation-link">Link privado do convite</label><textarea ref={linkField} id="invitation-link" readOnly value={invitation.url} rows={3} spellCheck={false} /><button className="button secondary" onClick={copy}>Copiar convite</button><p role="status">{copyNotice}</p></div>}
    </section>}
  </>;
}
