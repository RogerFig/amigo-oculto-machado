// Vite's default proxy logger includes request URLs and error stacks. OAuth
// callback query strings contain authorization codes; never log them.
export function redactAuthProxyError(error: { message: string; stack?: string }, request: { url?: string }, response: unknown) {
  request.url = request.url?.split('?')[0];
  if (response && typeof response === 'object' && 'req' in response && response.req && typeof response.req === 'object') {
    const incoming = response.req as { url?: string };
    incoming.url = incoming.url?.split('?')[0];
  }
  error.message = 'API de autenticação indisponível.';
  error.stack = error.message;
}
