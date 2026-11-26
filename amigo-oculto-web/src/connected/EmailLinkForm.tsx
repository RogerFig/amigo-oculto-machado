import { useState, type FormEvent } from 'react';

export function EmailLinkForm({ reset, pending, enabled, currentName, onSubmit, onDiscard }: {
  reset: boolean; pending: boolean; enabled: boolean; currentName?: string;
  onSubmit: (password: string) => Promise<void>; onDiscard: () => void;
}) {
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); if (pending || !enabled) return;
    setError('');
    if (reset && password !== confirmation) { setError('As senhas precisam ser iguais.'); return; }
    await onSubmit(password); setPassword(''); setConfirmation('');
  }
  return <section className="card access-card"><span className="eyebrow">ACESSO INDIVIDUAL E SEGURO</span><h1>{reset ? 'Vamos escolher uma nova senha.' : 'Seu link está pronto para usar.'}</h1>
    <p>{reset ? 'Ao concluir, todas as sessões da conta serão encerradas. Depois, entre com a nova senha.' : 'Clique para confirmar o acesso. Abrir esta página não utiliza seu link.'}</p>
    {currentName && <p className="field-help">Você está como {currentName}. Este link pode pertencer a outra conta; confirme somente se você solicitou.</p>}
    {!enabled ? <p role="status">O acesso por e-mail não está habilitado neste ambiente. Entre com senha ou peça ajuda à administração.</p> : <form onSubmit={submit} aria-busy={pending}>
      {reset && <><label htmlFor="reset-password">Nova senha</label><input id="reset-password" type="password" autoComplete="new-password" required minLength={15} maxLength={128} disabled={pending} value={password} onChange={event => setPassword(event.target.value)} aria-describedby="reset-help" /><p id="reset-help" className="field-help">De 15 a 128 caracteres. Use uma frase longa que só você conheça.</p><label htmlFor="reset-confirmation">Repita a nova senha</label><input id="reset-confirmation" type="password" autoComplete="new-password" required disabled={pending} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button primary" disabled={pending}>{pending ? 'Aguarde…' : reset ? 'Salvar nova senha' : 'Entrar com este link'}</button>
    </form>}
    <button className="text-button" disabled={pending} onClick={onDiscard}>Voltar sem usar o link</button>
    <p className="access-footnote">Uso único, com validade de 15 minutos a partir do pedido. Se expirou ou já foi utilizado, volte e peça um novo. Nunca compartilhe o link.</p>
  </section>;
}
