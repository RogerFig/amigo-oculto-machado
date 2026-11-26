export type Session = { user: { id: string; displayName: string }; roles: { platformAdmin: boolean }; csrfToken: string };
export type Family = { id: string; name: string; status: 'active' | 'suspended'; hasImage: boolean };
export type Event = { id: string; name: string; state: string };
export type EventSettings = { name: string; timezone: string; exchangeAt: string; confirmationDeadline: string; currency: string; giftMin: string; giftMax: string; instructions: string };
export type ManagedEvent = Event & EventSettings & { version: number; rosterEditable: boolean };
export type EventPerson = { id: string; familyPersonId: string | null; name: string; email: string; kind: 'person' | 'dependent'; participating: boolean; confirmation: 'pending' | 'confirmed' | 'declined'; ownAccess: boolean; guardianIds: string[] };
export type FamilyPerson = { id: string; name: string; email: string | null };
export type PersonInput = Omit<EventPerson, 'id' | 'familyPersonId'> & { version: number; familyPersonId?: string | null; keepInFamily?: boolean };
export type Restriction = { giverId: string; recipientId: string };
export type RestrictionAssessment = { status: 'possible' | 'impossible' | 'insufficient_participants'; confirmedCount: number; pendingCount: number; declinedCount: number; ruleCount: number; inactiveRuleCount: number };
export type RestrictionChange = { version: number; action: 'add' | 'remove'; template: 'custom'; giverId: string; recipientId: string; reciprocal: boolean } | { version: number; action: 'add'; template: 'couple' | 'household'; memberIds: string[] };
export type RestrictionPreview = { version: number; additions: Restriction[]; removals: Restriction[]; unchanged: number; validation: RestrictionAssessment };
export type Drawing = { id: string; sourceVersion: number; participantCount: number; ruleCount: number; declinedCount: number; createdAt: string; resultsReleased: boolean };
export type DrawPreview = { version: number; eventId: string; eventName: string; ready: boolean; blockers: string[]; validation: RestrictionAssessment; confirmed: { id: string; name: string }[]; pending: { id: string; name: string }[]; declined: { id: string; name: string }[]; nonParticipants: { id: string; name: string }[] };
export type EventDetail = { event: ManagedEvent; people: EventPerson[]; restrictions: Restriction[]; validation: RestrictionAssessment; drawing: Drawing | null };
export type AuthOptions = { emailLink: boolean; passwordRecovery: boolean; mailDelivery: string; google: boolean };
export type GoogleReturn = 'success' | 'linked' | 'link-required' | 'rate-limited' | 'failed' | null;
export type AccessLink = { kind: 'invitation' | 'email-login' | 'password-reset' | null; token: string | null; invalid: boolean };
export type ResultContext = { familyName: string; eventName: string; subjectName: string; accessRecipientName: string; kind: 'self' | 'guardian'; released: boolean };
export type RevealedResult = { context: ResultContext; giftRecipientName: string };
export type ResultInspection = { context: ResultContext; expiresAt: string | null; hasAccount: boolean };
export type ResultRecipient = { recipientId: string; recipientName: string; kind: 'self' | 'guardian'; grant: { id: string; generation: number; revoked: boolean; expiresAt: string | null; hasAccount: boolean; viewed: boolean; viewedByLink: boolean; viewedBySession: boolean } | null };
export type ResultAccesses = { drawId: string; version: number; released: boolean; releasedAt: string | null; participants: { id: string; name: string; recipients: ResultRecipient[] }[] };
export type ResultGrantInput = { version: number; drawId: string; participantId: string; recipientId: string; kind: 'self' | 'guardian'; expectedGeneration: number | null; confirmation: string };
export type MyResult = Omit<ResultContext, 'released'> & { id: string; released: boolean; viewed: boolean };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function createApi() {
  let csrf: string | null = null;
  async function request<T>(path: string, body?: object, signal?: AbortSignal, publicBearer = false): Promise<T> {
    let response: Response;
    try {
      const timeout = AbortSignal.timeout(20_000);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      response = await fetch(path, { method: body ? 'POST' : 'GET', credentials: publicBearer ? 'omit' : 'same-origin', cache: 'no-store', signal: requestSignal,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(body && csrf && !publicBearer ? { 'X-CSRF-Token': csrf } : {}) },
        body: body ? JSON.stringify(body) : undefined });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(0, body ? 'Não foi possível confirmar a operação. Atualize os dados antes de tentar novamente.' : 'Não foi possível conectar. Confira sua conexão e tente novamente.');
    }
    if (response.status === 204) return undefined as T;
    let data: unknown;
    try { data = await response.json(); } catch { throw new ApiError(response.status, 'O serviço está indisponível. Tente novamente em instantes.'); }
    if (!response.ok) {
      const message = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string' ? data.message : 'Não foi possível concluir a operação.';
      throw new ApiError(response.status, message);
    }
    return data as T;
  }
  return {
    clear: () => { csrf = null; },
    options: (signal?: AbortSignal) => request<AuthOptions>('/auth/options', undefined, signal),
    startGoogle: (intent: 'login' | 'link' | 'invitation', invitationToken?: string) => request<{ url: string }>('/auth/google/start', { intent, ...(invitationToken ? { invitationToken } : {}) }),
    googleStatus: (signal?: AbortSignal) => request<{ linked: boolean }>('/api/v2/me/google', undefined, signal),
    requestEmail: (email: string, reset: boolean) => request<{ message: string }>(reset ? '/auth/password-recovery' : '/auth/email-link', { email }),
    async consumeEmail(token: string) { const result = await request<{ csrfToken: string }>('/auth/email-link/consume', { token }); csrf = result.csrfToken; },
    async resetPassword(token: string, password: string) { await request<void>('/auth/password-recovery/complete', { token, password }); csrf = null; },
    async me(signal?: AbortSignal) {
      const session = await request<Session>('/api/v2/me', undefined, signal);
      if (!session?.user || typeof session.user.id !== 'string' || typeof session.user.displayName !== 'string'
        || typeof session.roles?.platformAdmin !== 'boolean' || !/^[a-f0-9]{64}$/.test(session.csrfToken)) {
        throw new ApiError(502, 'Não foi possível verificar seu acesso. Atualize a página para tentar novamente.');
      }
      csrf = session.csrfToken; return session;
    },
    async login(email: string, password: string) { const result = await request<{ csrfToken: string }>('/auth/login', { email, password }); csrf = result.csrfToken; },
    async acceptNew(token: string, displayName: string, password: string) {
      const result = await request<{ csrfToken: string }>('/auth/accept-invitation', { token, displayName, password }); csrf = result.csrfToken;
    },
    acceptExisting: (token: string) => request<void>('/api/v2/invitations/accept', { token }),
    async logout() { await request<void>('/api/v2/logout', {}); csrf = null; },
    families: (global: boolean, signal?: AbortSignal) => request<{ families: Family[] }>(global ? '/api/v2/admin/families' : '/api/v2/my/families', undefined, signal),
    createFamily: (name: string) => request<{ family: Family }>('/api/v2/admin/families', { name }),
    invite: (familyId: string, email: string) => request<{ invitation: { token: string; expiresAt: string; delivery: string } }>(`/api/v2/admin/families/${encodeURIComponent(familyId)}/organizer-invitations`, { email }),
    events: (familyId: string, signal?: AbortSignal) => request<{ events: Event[] }>(`/api/v2/families/${encodeURIComponent(familyId)}/events`, undefined, signal),
    directory: (familyId: string, signal?: AbortSignal) => request<{ people: FamilyPerson[] }>(`/api/v2/families/${encodeURIComponent(familyId)}/people`, undefined, signal),
    event: (familyId: string, eventId: string, signal?: AbortSignal) => request<EventDetail>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}`, undefined, signal),
    createEvent: (familyId: string, settings: EventSettings) => request<{ event: { id: string } }>(`/api/v2/families/${encodeURIComponent(familyId)}/events`, settings),
    updateEvent: (familyId: string, eventId: string, settings: EventSettings & { state: string; version: number }) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}`, settings),
    savePerson: (familyId: string, eventId: string, personId: string | null, input: PersonInput) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/people${personId ? `/${encodeURIComponent(personId)}` : ''}`, input),
    removePerson: (familyId: string, eventId: string, personId: string, version: number) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/people/${encodeURIComponent(personId)}/remove`, { version }),
    previewRestrictions: (familyId: string, eventId: string, input: RestrictionChange) => request<RestrictionPreview>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/restrictions/preview`, input),
    applyRestrictions: (familyId: string, eventId: string, input: RestrictionChange, acknowledgeImpossible: boolean) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/restrictions/apply`, { ...input, acknowledgeImpossible }),
    previewDraw: (familyId: string, eventId: string, version: number) => request<DrawPreview>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/draw/preview`, { version }),
    executeDraw: (familyId: string, eventId: string, version: number, requestId: string, confirmation: string) => request<{ drawing: Drawing }>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/draw`, { version, requestId, confirmation }),
    resultAccesses: (familyId: string, eventId: string, signal?: AbortSignal) => request<ResultAccesses>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/results/accesses`, undefined, signal),
    releaseResults: (familyId: string, eventId: string, version: number, drawId: string, confirmation: string) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/results/release`, { version, drawId, confirmation }),
    issueResult: (familyId: string, eventId: string, input: ResultGrantInput) => request<{ token: string; expiresAt: string }>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/results/accesses`, input),
    revokeResult: (familyId: string, eventId: string, drawId: string, version: number, recipient: ResultRecipient) => request<void>(`/api/v2/families/${encodeURIComponent(familyId)}/events/${encodeURIComponent(eventId)}/results/accesses/${encodeURIComponent(recipient.grant!.id)}/revoke`, { drawId, version, generation: recipient.grant!.generation, confirmation: 'REVOGAR' }),
    inspectResult: (token: string, signal?: AbortSignal) => request<ResultInspection>('/api/v2/public/results/inspect', { token }, signal, true),
    revealResult: (token: string) => request<RevealedResult>('/api/v2/public/results/reveal', { token, confirmation: 'REVELAR' }, undefined, true),
    claimResult: (token: string) => request<void>('/api/v2/my/results/claim', { token, confirmation: 'VINCULAR' }),
    myResults: (signal?: AbortSignal) => request<{ accesses: MyResult[]; limit: number }>('/api/v2/my/results', undefined, signal),
    revealMine: (id: string) => request<RevealedResult>(`/api/v2/my/results/${encodeURIComponent(id)}/reveal`, { confirmation: 'REVELAR' }),
  };
}

export type Api = ReturnType<typeof createApi>;

export function readResultFragment(): { token: string | null; present: boolean } {
  const url = new URL(window.location.href), fragment = new URLSearchParams(url.hash.slice(1));
  const present = url.pathname === '/resultado' || fragment.has('resultado');
  if (!present) return { token: null, present: false };
  url.hash = ''; url.search = ''; window.history.replaceState(null, '', url.toString());
  const values = fragment.getAll('resultado');
  const token = values.length === 1 && [...fragment.keys()].every(key => key === 'resultado') && /^[a-f0-9]{64}$/.test(values[0]) ? values[0] : null;
  return { token, present: true };
}

export function validateGoogleRedirect(value: string, origin: string, allowFixture = false): string {
  const url = new URL(value);
  if (url.username || url.password || !((url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth')
    || (allowFixture && url.origin === origin && url.pathname === '/auth/google/test-provider'))) throw new Error('Não foi possível iniciar o acesso Google com segurança.');
  return url.toString();
}

export function readGoogleReturn(): GoogleReturn {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!params.has('google') || ['convite', 'acesso', 'redefinir'].some(key => params.has(key))) return null;
  const values = params.getAll('google');
  const clean = new URL(window.location.href); clean.hash = ''; window.history.replaceState(null, '', clean.toString());
  return values.length === 1 && ['success', 'linked', 'link-required', 'rate-limited'].includes(values[0]) ? values[0] as GoogleReturn : 'failed';
}

export function readInvitationFragment(): string | null {
  const link = readAccessFragment();
  return link.kind === 'invitation' ? link.token : null;
}

export function readAccessFragment(): AccessLink {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const keys = ['convite', 'acesso', 'redefinir'].filter(key => fragment.has(key));
  if (keys.length) {
    const clean = new URL(window.location.href); clean.hash = '';
    window.history.replaceState(null, '', clean.toString());
  }
  if (!keys.length) return { kind: null, token: null, invalid: false };
  const kind = keys.length === 1 ? ({ convite: 'invitation', acesso: 'email-login', redefinir: 'password-reset' } as const)[keys[0] as 'convite' | 'acesso' | 'redefinir'] : null;
  const token = kind && fragment.getAll(keys[0]).length === 1 ? fragment.get(keys[0]) : null;
  const valid = Boolean(token && /^[a-f0-9]{64}$/.test(token));
  return { kind, token: valid ? token : null, invalid: !valid };
}
