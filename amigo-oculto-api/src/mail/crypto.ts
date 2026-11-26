// Compatibility exports: preserve the existing v1 envelope format and AAD.
export { sealEnvelope as encryptMail, openEnvelope as decryptMail } from '../security/envelope.js';
