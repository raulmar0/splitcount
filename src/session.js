export const SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000;
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// A selector is useless without the matching HttpOnly cookie. Pin each tab
// to its own session so switching accounts cannot redirect an in-flight edit.
export function authorization(credential) {
  return typeof credential === 'string'
    ? { header: `Bearer ${credential}`, credentials: 'omit' }
    : { header: `Session ${credential.sessionId}`, credentials: 'include' };
}
