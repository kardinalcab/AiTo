// Rattrapage :
// 1. envoie l'e-mail de livraison aux achats enregistrés qui ne l'ont pas reçu
//    (clé d'envoi invalide, panne du service d'e-mail au moment du paiement, etc.) ;
// 2. si EMAIL_BCC est renseignée, adresse à l'éditeur la copie des e-mails déjà envoyés
//    dont il n'a pas encore reçu de copie (rien n'est renvoyé aux acheteurs).
//
// GET /api/relance → { pending, sent, failed, copies }
//
// Sans authentification, car sans effet indésirable : seuls les acheteurs enregistrés par le
// webhook Stripe et jamais servis sont concernés, chacun ne reçoit l'e-mail qu'une fois, et les
// copies ne partent qu'à l'adresse de l'éditeur. La réponse ne contient que des compteurs ;
// le détail des erreurs va dans les journaux.

import { config, supabaseAdmin } from './_lib/config.js';
import { sendDeliveryEmail, sendOwnerCopy } from './_lib/email.js';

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

    // 1. E-mails de livraison jamais partis.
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
      const sentAt = new Date().toISOString();
      const { error: updateError } = await db
        .from('book_purchases')
        .update({ email_sent_at: sentAt, email_id: result.id, ...(result.copied ? { owner_copy_sent_at: sentAt } : {}) })
        .eq('id', purchase.id);
      if (updateError) {
        console.error(`Relance : ${purchase.stripe_session_id} livré, mais non marqué comme envoyé : ${updateError.message}`);
      }
    }

    // 2. Copies manquantes pour l'éditeur.
    let copies = 0;
    if (config.emailBcc) {
      const { data: uncopied, error: copyError } = await db
        .from('book_purchases')
        .select('id, email, download_token, stripe_session_id, email_sent_at')
        .not('email_sent_at', 'is', null)
        .is('owner_copy_sent_at', null)
        .order('created_at')
        .limit(BATCH_SIZE);
      if (copyError) {
        console.error(`Relance : lecture des copies à envoyer impossible : ${copyError.message}`);
        return json({ error: 'database' }, 500);
      }
      for (const purchase of uncopied) {
        const result = await sendOwnerCopy({
          customerEmail: purchase.email,
          sentAt: purchase.email_sent_at,
          token: purchase.download_token,
          sessionId: purchase.stripe_session_id,
        });
        if (!result.ok) {
          failed += 1;
          console.error(`Relance : copie pour ${purchase.stripe_session_id} en échec (${result.status}) : ${result.detail}`);
          continue;
        }
        copies += 1;
        const { error: updateError } = await db
          .from('book_purchases')
          .update({ owner_copy_sent_at: new Date().toISOString() })
          .eq('id', purchase.id);
        if (updateError) {
          console.error(`Relance : copie de ${purchase.stripe_session_id} envoyée, mais non marquée : ${updateError.message}`);
        }
      }
    }

    return json({ pending: pending.length, sent, failed, copies }, failed > 0 ? 502 : 200);
  },
};
