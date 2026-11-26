import { useState, type FormEvent } from 'react';

export function AccessForm({ invited, pending, emailEnabled, googleEnabled, onGoogle, onLogin, onAccept, onRequestEmail }: {
  invited: boolean; pending: boolean; emailEnabled: boolean; googleEnabled: boolean;
  onGoogle: () => Promise<void>;
  onLogin: (email: string, password: string) => Promise<void>;
  onAccept: (name: string, password: string) => Promise<void>;
  onRequestEmail: (email: string, reset: boolean) => Promise<void>;
}) {
  const [newAccount, setNewAccount] = useState(false);
  const [email, setEmail] = useState(''), [name, setName] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [method, setMethod] = useState<'password' | 'email' | 'reset'>('password');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError('');
    if (newAccount && password !== confirmation) { setError('As senhas precisam ser iguais.'); return; }
    if (newAccount) await onAccept(name, password);
    else if (method === 'password') await onLogin(email, password);
    else await onRequestEmail(email, method === 'reset');
    setPassword(''); setConfirmation('');
  }

  return <section className="card access-card" aria-labelledby="access-title">
    <span className="eyebrow">SÓ PARA QUEM FOI CONVIDADO</span>
    <h1 id="access-title">{newAccount ? 'Bem-vindo à sua família.' : 'Bom ter você por aqui.'}</h1>
    <p>{newAccount ? 'Crie seu acesso para aceitar o convite. A conta será vinculada ao e-mail que recebeu o convite.' : 'Entre para cuidar dos encontros e das boas surpresas.'}</p>
    {googleEnabled && <div className="access-options"><button className="button secondary" disabled={pending} onClick={() => { void onGoogle(); }}>{invited ? 'Aceitar convite com Google' : 'Entrar com Google'}</button><p className="field-help">{invited ? 'Use o Google do e-mail que recebeu o convite. Contas existentes precisam estar vinculadas explicitamente.' : 'Para uma conta já criada com senha ou e-mail, entre primeiro e conecte o Google na sua área.'}</p></div>}
    {invited && <div className="access-options" aria-label="Tipo de acesso">
      <button className={`button ${!newAccount ? 'primary' : 'secondary'}`} aria-pressed={!newAccount} disabled={pending} onClick={() => { setNewAccount(false); setMethod('password'); setError(''); setPassword(''); setConfirmation(''); }}>Já tenho conta</button>
      <button className={`button ${newAccount ? 'primary' : 'secondary'}`} aria-pressed={newAccount} disabled={pending} onClick={() => { setNewAccount(true); setError(''); setPassword(''); setConfirmation(''); }}>Criar conta com convite</button>
    </div>}
    {!newAccount && emailEnabled && <div className="access-options" aria-label="Método de acesso"><button className="button secondary" aria-pressed={method === 'password'} disabled={pending} onClick={() => { setMethod('password'); setError(''); }}>Usar senha</button><button className="button secondary" aria-pressed={method === 'email'} disabled={pending} onClick={() => { setMethod('email'); setPassword(''); setError(''); }}>Usar link de e-mail</button><button className="text-button" disabled={pending} onClick={() => { setMethod('reset'); setPassword(''); setError(''); }}>Esqueci minha senha</button></div>}
    <form onSubmit={submit} aria-busy={pending}>
      {newAccount ? <><label htmlFor="access-name">Seu nome</label><input id="access-name" autoComplete="name" value={name} maxLength={120} required disabled={pending} onChange={event => setName(event.target.value)} /></> : <><label htmlFor="access-email">E-mail</label><input id="access-email" type="email" autoComplete="username" value={email} required maxLength={254} disabled={pending} onChange={event => setEmail(event.target.value)} /></>}
      {(newAccount || method === 'password') && <><label htmlFor="access-password">Senha</label><input id="access-password" type="password" autoComplete={newAccount ? 'new-password' : 'current-password'} minLength={newAccount ? 15 : undefined} maxLength={128} required disabled={pending} value={password} onChange={event => setPassword(event.target.value)} aria-describedby={newAccount ? 'password-help' : undefined} /></>}
      {!newAccount && method !== 'password' && <p className="field-help">{method === 'reset' ? 'Vamos preparar um link para escolher uma nova senha.' : 'Você poderá entrar sem digitar uma senha.'} Só contas já convidadas e ativas podem receber acesso. Em desenvolvimento, a mensagem fica na caixa local, sem envio externo.</p>}
      {newAccount && <><p className="field-help" id="password-help">De 15 a 128 caracteres. Uma frase longa é mais fácil de lembrar.</p><label htmlFor="access-confirmation">Repita sua senha</label><input id="access-confirmation" type="password" autoComplete="new-password" value={confirmation} required disabled={pending} onChange={event => setConfirmation(event.target.value)} /></>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button primary" type="submit" disabled={pending}>{pending ? 'Aguarde…' : newAccount ? 'Criar acesso e aceitar convite' : method === 'password' ? 'Entrar com senha' : method === 'email' ? 'Preparar link de acesso' : 'Preparar recuperação'}</button>
    </form>
    <p className="access-footnote">{!googleEnabled && 'Google não está habilitado neste ambiente. '}Não há cadastro aberto.{!emailEnabled && ' Acesso por e-mail não está habilitado neste ambiente.'}{invited && ' Se entrar por e-mail em outra página, reabra depois o convite original para confirmar o aceite.'}</p>
  </section>;
}
