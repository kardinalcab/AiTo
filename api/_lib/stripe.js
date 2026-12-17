import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Vérifie l'en-tête Stripe-Signature d'un webhook.
 * Format : t=<secondes unix>,v1=<hex>[,v1=<hex>...]
 * Signature : HMAC-SHA256 de "<t>.<corps brut>" avec le secret de l'endpoint (whsec_...).
 *
 * @param {Buffer} rawBody corps brut de la requête, tel que reçu
 * @param {string|null} header valeur de l'en-tête Stripe-Signature
 * @param {string} secret secret de signature de l'endpoint
 * @returns {{ok: true} | {ok: false, reason: string}}
 */
export function verifyStripeSignature(rawBody, header, secret, { toleranceSeconds = 300, now = Date.now() } = {}) {
  if (!header) return { ok: false, reason: 'missing signature header' };

  let timestamp;
  const signatures = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') timestamp = value;
    else if (key === 'v1') signatures.push(value);
  }
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return { ok: false, reason: 'malformed signature header' };
  }

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.`, 'utf8')
    .update(rawBody)
    .digest();

  const matches = signatures.some((signature) => {
    if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
    return timingSafeEqual(Buffer.from(signature, 'hex'), expected);
  });
  if (!matches) return { ok: false, reason: 'signature mismatch' };

  if (Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) {
    return { ok: false, reason: 'timestamp outside tolerance' };
  }
  return { ok: true };
}
