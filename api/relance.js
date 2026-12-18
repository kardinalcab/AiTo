// Rattrapage : envoie l'e-mail de livraison aux achats enregistrés qui ne l'ont pas reçu
// (clé d'envoi invalide, panne du service d'e-mail au moment du paiement, etc.).
//
// GET /api/relance → { pending, sent, failed }
//
// Sans authentification, car sans effet indésirable : seuls les acheteurs enregistrés par le
// webhook Stripe et jamais servis sont concernés, et chacun ne reçoit l'e-mail qu'une fois.
// La réponse ne contient que des compteurs ; le détail des erreurs va dans les journaux.

import { config, supabaseAdmin } from './_lib/config.js';
import { sendDeliveryEmail } from './_lib/email.js';

/** Laisse au webhook le temps de terminer l'envoi d'un achat tout juste enregistré. */
const MIN_AGE_MS = 2 * 60 * 1000;
const BATCH_SIZE = 20;

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, POST' } });
    }
    if (!config.supabaseSecretKey || !config.resendApiKey) {
      console.error('Relance e-book : variables d\'environnement manquantes (SUPABASE_SECRET_KEY, RESEND_API_KEY).');
      return json({ error: 'not_configured' }, 500);
    }

    const db = supabaseAdmin();
    const { data: pending, error } = await db
      .from('book_purchases')
      .select('id, email, download_token, stripe_session_id')
      .is('email_sent_at', null)
      .lt('created_at', new Date(Date.now() - MIN_AGE_MS).toISOString())
      .order('created_at')
      .limit(BATCH_SIZE);
    if (error) {
      console.error(`Relance : lecture des achats impossible : ${error.message}`);
      return json({ error: 'database' }, 500);
    }

    let sent = 0;
    let failed = 0;
    for (const purchase of pending) {
      const result = await sendDeliveryEmail({
        to: purchase.email,
        token: purchase.download_token,
        sessionId: purchase.stripe_session_id,
      });
      if (!result.ok) {
        failed += 1;
        console.error(`Relance : envoi pour ${purchase.stripe_session_id} en échec (${result.status}) : ${result.detail}`);
        continue;
      }
      sent += 1;
      const { error: updateError } = await db
        .from('book_purchases')
        .update({ email_sent_at: new Date().toISOString(), email_id: result.id })
        .eq('id', purchase.id);
      if (updateError) {
        console.error(`Relance : ${purchase.stripe_session_id} livré, mais non marqué comme envoyé : ${updateError.message}`);
      }
    }

    return json({ pending: pending.length, sent, failed }, failed > 0 ? 502 : 200);
  },
};
