import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ConnectedApp } from './connected/ConnectedApp';
import { readAccessFragment, readGoogleReturn, readResultFragment } from './connected/api';
import { PublicResult } from './connected/ResultConsultation';
import './styles.css';

const connected = __CONNECTED__;
const result = connected ? readResultFragment() : null;
const googleReturn = connected && !result?.present ? readGoogleReturn() : null;
const access = connected && !result?.present ? readAccessFragment() : undefined;
createRoot(document.getElementById('root')!).render(
  <StrictMode>{connected ? result?.present ? <PublicResult token={result.token} /> : <ConnectedApp initialAccess={access} googleReturn={googleReturn} /> : <App />}</StrictMode>,
);
