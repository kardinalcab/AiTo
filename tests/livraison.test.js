// Tests de la livraison de l'e-book, sans réseau : Supabase et Resend sont simulés.
// Lancer avec : npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';

process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.SUPABASE_URL = 'https://fake.supabase.test';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
process.env.RESEND_API_KEY = 're_test';
process.env.SITE_URL = 'https://livre.test';

const { default: webhook } = await import('../api/stripe-webhook.js');
const { default: telecharger } = await import('../api/telecharger.js');
const { default: relance } = await import('../api/relance.js');
const { default: annonce } = await import('../api/annonce-parcours.js');
const { verifyStripeSignature } = await import('../api/_lib/stripe.js');

let rows;
let emails;
let resendStatus;

beforeEach(() => {
  rows = [];
  emails = [];
  resendStatus = 200;
  delete process.env.STRIPE_PAYMENT_LINK_ID;
  delete process.env.EMAIL_BCC;
});

// Faux serveurs : PostgREST (table book_purchases), Storage (lien signé) et Resend.
globalThis.fetch = async (input, init = {}) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const body = ['GET', 'HEAD'].includes(request.method) ? null : await request.text();

  if (url.host === 'api.resend.com') {
    assert.equal(request.headers.get('authorization'), 'Bearer re_test');
    emails.push({ ...JSON.parse(body), idempotencyKey: request.headers.get('idempotency-key') });
    if (resendStatus !== 200) return Response.json({ message: 'boom' }, { status: resendStatus });
    return Response.json({ id: 'email_123' });
  }

  assert.equal(url.host, 'fake.supabase.test');
  assert.equal(request.headers.get('apikey'), 'sb_secret_test');

  if (url.pathname === '/rest/v1/book_purchases') {
    const filters = [...url.searchParams].filter(([key]) => !['select', 'order', 'limit', 'on_conflict'].includes(key));
    const match = (row) =>
      filters.every(([column, condition]) => {
        if (condition.startsWith('eq.')) return String(row[column]) === condition.slice(3);
        if (condition === 'is.null') return row[column] === null || row[column] === undefined;
        if (condition === 'not.is.null') return row[column] !== null && row[column] !== undefined;
        if (condition.startsWith('lt.')) return String(row[column]) < condition.slice(3);
        throw new Error(`Filtre non simulé : ${column}=${condition}`);
      });

    if (request.method === 'POST') {
      const row = JSON.parse(body);
      assert.equal(url.searchParams.get('on_conflict'), 'stripe_session_id');
      assert.match(request.headers.get('prefer'), /resolution=ignore-duplicates/);
      if (!rows.some((r) => r.stripe_session_id === row.stripe_session_id)) {
        rows.push({ id: randomUUID(), created_at: new Date().toISOString(), download_token: randomUUID(), download_count: 0, email_sent_at: null, ...row });
      }
      return new Response(null, { status: 201 });
    }
    if (request.method === 'GET') {
      const found = rows.filter(match);
      if (request.headers.get('accept')?.includes('vnd.pgrst.object')) {
        if (found.length !== 1) return Response.json({ code: 'PGRST116', message: 'no rows' }, { status: 406 });
        return Response.json(found[0]);
      }
      return Response.json(found);
    }
    if (request.method === 'PATCH') {
      rows.filter(match).forEach((row) => Object.assign(row, JSON.parse(body)));
      return new Response(null, { status: 204 });
    }
  }

  if (url.pathname === '/storage/v1/object/sign/ebooks/absorber-l-ia.pdf' && request.method === 'POST') {
    assert.equal(JSON.parse(body).expiresIn, 60);
    return Response.json({ signedURL: '/object/sign/ebooks/absorber-l-ia.pdf?token=signed' });
  }

  throw new Error(`Appel inattendu : ${request.method} ${url}`);
};

function stripeRequest(event, { secret = 'whsec_test_secret', timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const body = JSON.stringify(event);
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return new Request('https://livre.test/api/stripe-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature},v0=ignored` },
    body,
  });
}

const paidEvent = (overrides = {}) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  livemode: true,
  data: {
    object: {
      id: 'cs_live_abc',
      mode: 'payment',
      payment_status: 'paid',
      payment_link: 'plink_book',
      amount_total: 1266,
      currency: 'eur',
      customer_details: { email: 'Dirigeante@Exemple.fr', name: 'Claire Martin' },
      ...overrides,
    },
  },
});

test('signature : accepte une signature valide, refuse le reste', () => {
  const body = Buffer.from('{"a":"é"}');
  const t = 1_800_000_000;
  const good = createHmac('sha256', 's').update(`${t}.`).update(body).digest('hex');
  const now = t * 1000;
  assert.deepEqual(verifyStripeSignature(body, `t=${t},v1=${good}`, 's', { now }), { ok: true });
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${'0'.repeat(64)},v1=${good}`, 's', { now }).ok, true);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${good}`, 'autre', { now }).ok, false);
  assert.equal(verifyStripeSignature(Buffer.from('{}'), `t=${t},v1=${good}`, 's', { now }).ok, false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${good}`, 's', { now: now + 301_000 }).reason, 'timestamp outside tolerance');
  assert.equal(verifyStripeSignature(body, null, 's', { now }).ok, false);
  assert.equal(verifyStripeSignature(body, 'v1=abc', 's', { now }).ok, false);
});

test('paiement : enregistre l\'acheteur et envoie l\'e-mail avec son lien personnel', async () => {
  const response = await webhook.fetch(stripeRequest(paidEvent()));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, delivered: 'sent' });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, 'dirigeante@exemple.fr');
  assert.equal(rows[0].name, 'Claire Martin');
  assert.equal(rows[0].amount_total, 1266);
  assert.ok(rows[0].email_sent_at);
  assert.equal(rows[0].email_id, 'email_123');

  assert.equal(emails.length, 1);
  const [email] = emails;
  assert.deepEqual(email.to, ['dirigeante@exemple.fr']);
  assert.equal(email.from, 'Franck Bennardi <hello@aito.ceo>');
  assert.equal(email.reply_to, 'hello@aito.ceo');
  assert.equal(email.idempotencyKey, 'ebook/cs_live_abc');
  assert.equal(email.bcc, undefined);
  assert.equal(rows[0].owner_copy_sent_at, undefined);
  const link = `https://livre.test/api/telecharger?t=${rows[0].download_token}`;
  assert.ok(email.html.includes(link));
  assert.ok(email.text.includes(link));
  assert.ok(email.html.includes('https://wa.me/33631480011'));
  assert.ok(email.text.includes('06 31 48 00 11'));
  assert.ok(email.html.includes('<a href="https://bienvenue.aito.ceo"'));
  assert.ok(email.text.includes('Ouvrir le parcours de lecture : https://bienvenue.aito.ceo'));
});

test('paiement rejoué par Stripe : un seul enregistrement, un seul e-mail', async () => {
  await webhook.fetch(stripeRequest(paidEvent()));
  const again = await webhook.fetch(stripeRequest(paidEvent()));
  assert.deepEqual(await again.json(), { received: true, delivered: 'already' });
  assert.equal(rows.length, 1);
  assert.equal(emails.length, 1);
});

test('e-mail en échec : erreur 500 pour que Stripe réessaie, puis livraison au second passage', async () => {
  resendStatus = 500;
  const failed = await webhook.fetch(stripeRequest(paidEvent()));
  assert.equal(failed.status, 500);
  assert.equal(rows[0].email_sent_at, null);

  resendStatus = 200;
  const retried = await webhook.fetch(stripeRequest(paidEvent()));
  assert.deepEqual(await retried.json(), { received: true, delivered: 'sent' });
  assert.equal(rows.length, 1);
  assert.equal(emails[0].idempotencyKey, emails[1].idempotencyKey);
});

test('requêtes refusées ou ignorées', async () => {
  const badSignature = await webhook.fetch(stripeRequest(paidEvent(), { secret: 'whsec_autre' }));
  assert.equal(badSignature.status, 400);

  const tooOld = await webhook.fetch(stripeRequest(paidEvent(), { timestamp: Math.floor(Date.now() / 1000) - 3600 }));
  assert.equal(tooOld.status, 400);

  const get = await webhook.fetch(new Request('https://livre.test/api/stripe-webhook'));
  assert.equal(get.status, 405);

  const otherEvent = await webhook.fetch(stripeRequest({ id: 'evt_2', type: 'payment_intent.succeeded', data: { object: {} } }));
  assert.deepEqual(await otherEvent.json(), { received: true, ignored: 'event_type' });

  const unpaid = await webhook.fetch(stripeRequest(paidEvent({ payment_status: 'unpaid' })));
  assert.deepEqual(await unpaid.json(), { received: true, ignored: 'not_paid' });

  process.env.STRIPE_PAYMENT_LINK_ID = 'plink_autre';
  const otherProduct = await webhook.fetch(stripeRequest(paidEvent()));
  assert.deepEqual(await otherProduct.json(), { received: true, ignored: 'other_product' });

  assert.equal(rows.length, 0);
  assert.equal(emails.length, 0);
});

test('paiement différé : livré à la confirmation, code promo à 100 % livré aussi', async () => {
  const asyncPaid = { ...paidEvent(), type: 'checkout.session.async_payment_succeeded' };
  assert.deepEqual(await (await webhook.fetch(stripeRequest(asyncPaid))).json(), { received: true, delivered: 'sent' });

  const free = paidEvent({ id: 'cs_live_free', payment_status: 'no_payment_required', amount_total: 0 });
  assert.deepEqual(await (await webhook.fetch(stripeRequest(free))).json(), { received: true, delivered: 'sent' });
  assert.equal(rows.length, 2);
});

test('téléchargement : la page ne compte pas, le bouton redirige vers un lien signé', async () => {
  await webhook.fetch(stripeRequest(paidEvent()));
  const token = rows[0].download_token;
  const url = `https://livre.test/api/telecharger?t=${token}`;

  const pageResponse = await telecharger.fetch(new Request(url));
  assert.equal(pageResponse.status, 200);
  assert.equal(pageResponse.headers.get('cache-control'), 'no-store');
  const html = await pageResponse.text();
  assert.ok(html.includes(`<form method="post" action="/api/telecharger?t=${token}">`));
  assert.equal(rows[0].download_count, 0);

  const download = await telecharger.fetch(new Request(url, { method: 'POST' }));
  assert.equal(download.status, 303);
  const location = new URL(download.headers.get('location'));
  assert.equal(location.origin + location.pathname, 'https://fake.supabase.test/storage/v1/object/sign/ebooks/absorber-l-ia.pdf');
  assert.equal(location.searchParams.get('token'), 'signed');
  assert.equal(location.searchParams.get('download'), 'Absorber-l-IA-Franck-Bennardi.pdf');
  assert.equal(rows[0].download_count, 1);
  assert.ok(rows[0].last_download_at);
});

test('téléchargement : jeton invalide, inconnu, ou limite atteinte', async () => {
  const malformed = await telecharger.fetch(new Request('https://livre.test/api/telecharger?t=abc'));
  assert.equal(malformed.status, 404);
  const missing = await telecharger.fetch(new Request('https://livre.test/api/telecharger'));
  assert.equal(missing.status, 404);
  const unknown = await telecharger.fetch(new Request(`https://livre.test/api/telecharger?t=${randomUUID()}`));
  assert.equal(unknown.status, 404);

  await webhook.fetch(stripeRequest(paidEvent()));
  rows[0].download_count = 10;
  const url = `https://livre.test/api/telecharger?t=${rows[0].download_token}`;
  assert.equal((await telecharger.fetch(new Request(url))).status, 403);
  assert.equal((await telecharger.fetch(new Request(url, { method: 'POST' }))).status, 403);
  assert.equal(rows[0].download_count, 10);

  const put = await telecharger.fetch(new Request(url, { method: 'PUT' }));
  assert.equal(put.status, 405);
});

test('relance : envoie les e-mails en attente, une seule fois, sans toucher aux achats récents', async () => {
  resendStatus = 401;
  await webhook.fetch(stripeRequest(paidEvent()));
  await webhook.fetch(stripeRequest(paidEvent({ id: 'cs_live_def', customer_details: { email: 'b@exemple.fr' } })));
  await webhook.fetch(stripeRequest(paidEvent({ id: 'cs_live_new', customer_details: { email: 'c@exemple.fr' } })));
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.email_sent_at === null));
  const old = new Date(Date.now() - 3_600_000).toISOString();
  rows[0].created_at = old;
  rows[1].created_at = old;
  emails = [];

  // Clé toujours invalide : rien n'est marqué comme envoyé, la réponse signale l'échec.
  const stillFailing = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.equal(stillFailing.status, 502);
  assert.deepEqual(await stillFailing.json(), { pending: 2, sent: 0, failed: 2, copies: 0 });
  assert.ok(rows.every((row) => row.email_sent_at === null));

  // Clé corrigée : les deux achats anciens sont servis, l'achat tout récent est laissé au webhook.
  resendStatus = 200;
  emails = [];
  const fixed = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.equal(fixed.status, 200);
  assert.deepEqual(await fixed.json(), { pending: 2, sent: 2, failed: 0, copies: 0 });
  assert.deepEqual(emails.map((email) => email.to[0]), ['dirigeante@exemple.fr', 'b@exemple.fr']);
  assert.deepEqual(emails.map((email) => email.idempotencyKey), ['ebook/cs_live_abc', 'ebook/cs_live_def']);
  assert.ok(emails[0].html.includes(rows[0].download_token));
  assert.ok(rows[0].email_sent_at && rows[1].email_sent_at);
  assert.equal(rows[2].email_sent_at, null);

  // Second appel : plus rien à envoyer.
  emails = [];
  const again = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.deepEqual(await again.json(), { pending: 0, sent: 0, failed: 0, copies: 0 });
  assert.equal(emails.length, 0);

  // Stripe rejoue ensuite un paiement déjà servi par la relance : pas de second e-mail.
  const replay = await webhook.fetch(stripeRequest(paidEvent()));
  assert.deepEqual(await replay.json(), { received: true, delivered: 'already' });
  assert.equal(emails.length, 0);

  assert.equal((await relance.fetch(new Request('https://livre.test/api/relance', { method: 'DELETE' }))).status, 405);
});

test('copie cachée : chaque nouvel e-mail part aussi à l\'éditeur', async () => {
  process.env.EMAIL_BCC = 'hello@aito.ceo';
  const response = await webhook.fetch(stripeRequest(paidEvent()));
  assert.deepEqual(await response.json(), { received: true, delivered: 'sent' });
  assert.equal(emails.length, 1);
  assert.deepEqual(emails[0].to, ['dirigeante@exemple.fr']);
  assert.deepEqual(emails[0].bcc, ['hello@aito.ceo']);
  assert.equal(rows[0].owner_copy_sent_at, rows[0].email_sent_at);

  // Rien à rattraper ensuite.
  emails = [];
  const nothing = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.deepEqual(await nothing.json(), { pending: 0, sent: 0, failed: 0, copies: 0 });
  assert.equal(emails.length, 0);
});

test('copies d\'historique : les e-mails déjà envoyés sont copiés à l\'éditeur seul, une fois', async () => {
  // Deux e-mails partis avant la mise en place de la copie cachée.
  await webhook.fetch(stripeRequest(paidEvent()));
  await webhook.fetch(stripeRequest(paidEvent({ id: 'cs_live_def', customer_details: { email: 'b@exemple.fr' } })));
  rows[0].email_sent_at = '2026-12-18T11:11:13.887Z';
  emails = [];

  // Sans adresse de copie, la relance n'envoie rien.
  assert.deepEqual(await (await relance.fetch(new Request('https://livre.test/api/relance'))).json(), {
    pending: 0, sent: 0, failed: 0, copies: 0,
  });
  assert.equal(emails.length, 0);

  process.env.EMAIL_BCC = 'hello@aito.ceo';
  const response = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.deepEqual(await response.json(), { pending: 0, sent: 0, failed: 0, copies: 2 });
  assert.equal(emails.length, 2);
  for (const email of emails) {
    assert.deepEqual(email.to, ['hello@aito.ceo']);
    assert.equal(email.bcc, undefined);
  }
  assert.equal(emails[0].subject, 'Copie (dirigeante@exemple.fr) : Merci pour votre achat : voici « Absorber l\'IA »');
  assert.equal(emails[0].idempotencyKey, 'ebook-copy/cs_live_abc');
  assert.ok(emails[0].text.startsWith('Copie pour votre historique : e-mail envoyé à dirigeante@exemple.fr le 18/12/2026 12:11.'));
  assert.ok(emails[0].html.includes('e-mail envoyé à dirigeante@exemple.fr le 18/12/2026 12:11'));
  assert.ok(emails[0].html.includes(rows[0].download_token));
  assert.ok(emails[1].html.includes(rows[1].download_token));
  assert.ok(rows.every((row) => row.owner_copy_sent_at));

  // Second appel : aucune copie en double, aucun e-mail aux clients.
  emails = [];
  const again = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.deepEqual(await again.json(), { pending: 0, sent: 0, failed: 0, copies: 0 });
  assert.equal(emails.length, 0);
});

test('copies d\'historique : un échec d\'envoi ne marque rien et sera retenté', async () => {
  await webhook.fetch(stripeRequest(paidEvent()));
  process.env.EMAIL_BCC = 'hello@aito.ceo';
  resendStatus = 500;
  const failedResponse = await relance.fetch(new Request('https://livre.test/api/relance'));
  assert.equal(failedResponse.status, 502);
  assert.deepEqual(await failedResponse.json(), { pending: 0, sent: 0, failed: 1, copies: 0 });
  assert.equal(rows[0].owner_copy_sent_at, undefined);

  resendStatus = 200;
  assert.deepEqual(await (await relance.fetch(new Request('https://livre.test/api/relance'))).json(), {
    pending: 0, sent: 0, failed: 0, copies: 1,
  });
});

test('annonce du parcours : seuls les acheteurs livrés avant l\'ajout du lien la reçoivent, une fois', async () => {
  process.env.EMAIL_BCC = 'hello@aito.ceo';
  const row = (id, email, sentAt) => ({ id, created_at: '2026-12-17T10:00:00.000Z', stripe_session_id: id, email, email_sent_at: sentAt });
  rows.push(
    row('cs_live_1', 'a@exemple.fr', '2026-12-17T16:30:00.000Z'),
    row('cs_live_2', 'b@exemple.fr', '2026-12-18T11:11:14.879Z'),
    row('cs_live_3', 'c@exemple.fr', '2026-12-18T15:00:00.000Z'), // livré après l'ajout du lien
    row('cs_live_4', 'd@exemple.fr', null), // jamais livré
  );

  // Sans le paramètre d'envoi : un simple décompte.
  const count = await annonce.fetch(new Request('https://livre.test/api/annonce-parcours'));
  assert.deepEqual(await count.json(), { eligible: 2 });
  assert.equal(emails.length, 0);

  const sent = await annonce.fetch(new Request('https://livre.test/api/annonce-parcours?envoyer=1'));
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { eligible: 2, sent: 2, failed: 0 });
  assert.deepEqual(emails.map((email) => email.to), [['a@exemple.fr'], ['b@exemple.fr']]);
  assert.deepEqual(emails.map((email) => email.idempotencyKey), ['parcours/cs_live_1', 'parcours/cs_live_2']);
  for (const email of emails) {
    assert.deepEqual(email.bcc, ['hello@aito.ceo']);
    assert.equal(email.from, 'Franck Bennardi <hello@aito.ceo>');
    assert.equal(email.subject, 'Votre parcours de lecture pour « Absorber l\'IA »');
    assert.ok(email.html.includes('<a href="https://bienvenue.aito.ceo"'));
    assert.ok(email.text.includes('https://bienvenue.aito.ceo'));
    assert.ok(!email.html.includes('/api/telecharger'));
  }

  assert.equal((await annonce.fetch(new Request('https://livre.test/api/annonce-parcours', { method: 'POST' }))).status, 405);
});
