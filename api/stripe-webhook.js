// Webhook Stripe : à chaque paiement du livre, enregistre l'acheteur dans Supabase
// et lui envoie l'e-mail de remerciement avec son lien de téléchargement personnel.
//
// Endpoint à déclarer dans Stripe : https://www.le-livre-absorber-ia.aito.ceo/api/stripe-webhook
// Événements : checkout.session.completed, checkout.session.async_payment_succeeded

import { config, supabaseAdmin } from './_lib/config.js';
import { verifyStripeSignature } from './_lib/stripe.js';
import { sendDeliveryEmail } from './_lib/email.js';

const HANDLED_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
const PAID_STATUSES = new Set(['paid', 'no_payment_required']);

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
    }

    if (!config.stripeWebhookSecret || !config.supabaseSecretKey || !config.resendApiKey) {
      console.error('Livraison e-book : variables d\'environnement manquantes (STRIPE_WEBHOOK_SECRET, SUPABASE_SECRET_KEY, RESEND_API_KEY).');
      return json({ error: 'not_configured' }, 500);
    }

    const rawBody = Buffer.from(await request.arrayBuffer());
    const check = verifyStripeSignature(rawBody, request.headers.get('stripe-signature'), config.stripeWebhookSecret);
    if (!check.ok) {
      console.warn(`Webhook Stripe refusé : ${check.reason}`);
      return json({ error: 'invalid_signature' }, 400);
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return json({ error: 'invalid_json' }, 400);
    }

    if (!HANDLED_EVENTS.has(event?.type)) return json({ received: true, ignored: 'event_type' });

    const session = event.data?.object ?? {};
    if (!session.id) return json({ received: true, ignored: 'no_session' });
    if (session.mode && session.mode !== 'payment') return json({ received: true, ignored: 'mode' });
    // Moyens de paiement différés : on attend checkout.session.async_payment_succeeded.
    if (!PAID_STATUSES.has(session.payment_status)) return json({ received: true, ignored: 'not_paid' });
    if (config.stripePaymentLinkId && session.payment_link !== config.stripePaymentLinkId) {
      return json({ received: true, ignored: 'other_product' });
    }

    const email = (session.customer_details?.email || session.customer_email || '').trim().toLowerCase();
    if (!email) {
      console.error(`Paiement ${session.id} sans adresse e-mail : livraison impossible.`);
      return json({ received: true, ignored: 'no_email' });
    }

    const db = supabaseAdmin();

    // Un enregistrement par paiement : si Stripe rejoue l'événement, la ligne existante est conservée.
    const { error: insertError } = await db.from('book_purchases').upsert(
      {
        stripe_session_id: session.id,
        stripe_event_id: event.id ?? null,
        livemode: event.livemode !== false,
        email,
        name: session.customer_details?.name ?? null,
        amount_total: Number.isInteger(session.amount_total) ? session.amount_total : null,
        currency: session.currency ?? null,
      },
      { onConflict: 'stripe_session_id', ignoreDuplicates: true },
    );
    if (insertError) {
      console.error(`Enregistrement de l'achat ${session.id} impossible : ${insertError.message}`);
      return json({ error: 'database' }, 500);
    }

    const { data: purchase, error: selectError } = await db
      .from('book_purchases')
      .select('id, email, download_token, email_sent_at')
      .eq('stripe_session_id', session.id)
      .single();
    if (selectError || !purchase) {
      console.error(`Lecture de l'achat ${session.id} impossible : ${selectError?.message}`);
      return json({ error: 'database' }, 500);
    }

    if (purchase.email_sent_at) return json({ received: true, delivered: 'already' });

    const sent = await sendDeliveryEmail({ to: purchase.email, token: purchase.download_token, sessionId: session.id });
    if (!sent.ok) {
      // Réponse en erreur : Stripe rejouera l'événement et l'envoi sera retenté.
      console.error(`Envoi de l'e-mail pour ${session.id} en échec (${sent.status}) : ${sent.detail}`);
      return json({ error: 'email' }, 500);
    }

    const sentAt = new Date().toISOString();
    const { error: updateError } = await db
      .from('book_purchases')
      .update({ email_sent_at: sentAt, email_id: sent.id, ...(sent.copied ? { owner_copy_sent_at: sentAt } : {}) })
      .eq('id', purchase.id);
    if (updateError) console.error(`Achat ${session.id} livré, mais non marqué comme envoyé : ${updateError.message}`);

    return json({ received: true, delivered: 'sent' });
  },
};
