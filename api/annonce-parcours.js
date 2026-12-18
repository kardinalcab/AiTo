// Envoi ponctuel : annonce le parcours de lecture (bienvenue.aito.ceo) aux acheteurs livrés
// avant que son lien ne figure dans l'e-mail de livraison.
//
// GET /api/annonce-parcours            → { eligible }            (compte seulement, rien ne part)
// GET /api/annonce-parcours?envoyer=1  → { eligible, sent, failed }
//
// Chaque acheteur reçoit l'annonce une seule fois : la clé d'idempotence de Resend écarte un
// second envoi pendant 24 heures. Cet endpoint est retiré du site une fois l'annonce partie.

import { config, supabaseAdmin } from './_lib/config.js';
import { sendWithResend } from './_lib/email.js';

/** Les achats livrés après cette date ont déjà le lien du parcours dans leur e-mail de livraison. */
const LINK_ADDED_AT = '2026-12-18T13:00:00.000Z';
const BATCH_SIZE = 20;

export const ANNOUNCEMENT_SUBJECT = 'Votre parcours de lecture pour « Absorber l\'IA »';

const POINTS = [
  'une courte introduction à chaque partie et à chaque chapitre',
  'un exemple de Gap Map et d\'indice d\'absorption, avec leur notation',
  'un premier geste à faire dans votre entreprise, que vous la dirigiez ou que vous en soyez le DRH',
];

export function buildAnnouncement() {
  const text = [
    'Bonjour,',
    '',
    'Vous avez acheté « Absorber l\'IA » ces derniers jours, et je vous en remercie.',
    '',
    'Depuis votre achat, j\'ai mis en ligne un parcours de lecture pour vous accompagner chapitre après chapitre :',
    config.welcomeUrl,
    '',
    'Vous y trouverez :',
    ...POINTS.map((line) => `- ${line}`),
    '',
    `Je reste joignable pendant votre lecture, sur WhatsApp au ${config.whatsappNumber}.`,
    '',
    'Bonne lecture,',
    '',
    'Franck Bennardi',
    'Auteur d\'« Absorber l\'IA », inventeur de la méthode AiTo',
    '',
    `AiTo · Nice, France · www.aito.ceo · ${config.contactEmail}`,
  ].join('\n');

  const p = 'margin:0 0 18px;font-family:Georgia,\'Times New Roman\',serif;font-size:17px;line-height:1.55;color:#131530;';
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ANNOUNCEMENT_SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:#EFEEF4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Une introduction à chaque chapitre, la Gap Map et un premier geste à faire dans votre entreprise.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFEEF4;">
<tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#F9F8FC;border:1px solid #D6D5E0;">
<tr><td style="background:#131530;padding:20px 28px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;letter-spacing:.02em;color:#EFEEF4;">AiTo <span style="font-size:11px;font-weight:normal;letter-spacing:.14em;text-transform:uppercase;color:#9D98DE;">&nbsp;·&nbsp; Absorber l'IA</span></td></tr>
<tr><td style="padding:30px 28px 10px;">
<p style="${p}">Bonjour,</p>
<p style="${p}">Vous avez acheté «&nbsp;Absorber l'IA&nbsp;» ces derniers jours, et je vous en remercie.</p>
<p style="${p}margin-bottom:12px;">Depuis votre achat, j'ai mis en ligne un parcours de lecture pour vous accompagner chapitre après chapitre.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td style="background:#E6A63A;border-radius:3px;">
<a href="${config.welcomeUrl}" style="display:inline-block;padding:15px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#131530;text-decoration:none;">Ouvrir le parcours de lecture</a>
</td></tr></table>
<p style="${p}margin-bottom:8px;">Vous y trouverez&nbsp;:</p>
<ul style="margin:0 0 20px;padding:0 0 0 22px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.55;color:#131530;">
${POINTS.map((line) => `<li style="margin:0 0 8px;">${line}</li>`).join('\n')}
</ul>
<p style="${p}">Je reste joignable pendant votre lecture, sur WhatsApp au <a href="${config.whatsappUrl}" style="color:#4A40AE;font-weight:bold;white-space:nowrap;">${config.whatsappNumber}</a>.</p>
<p style="${p}">Bonne lecture,</p>
<p style="${p}margin-bottom:4px;"><strong>Franck Bennardi</strong></p>
<p style="margin:0 0 26px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#4B4D6B;">Auteur d'«&nbsp;Absorber l'IA&nbsp;», inventeur de la méthode AiTo</p>
</td></tr>
<tr><td style="border-top:1px solid #D6D5E0;padding:16px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#4B4D6B;">
AiTo · Nice, France · <a href="https://www.aito.ceo" style="color:#4B4D6B;">www.aito.ceo</a> · <a href="mailto:${config.contactEmail}" style="color:#4B4D6B;">${config.contactEmail}</a><br>
Vous recevez cet e-mail à la suite de votre achat du livre «&nbsp;Absorber l'IA&nbsp;».
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject: ANNOUNCEMENT_SUBJECT, html, text };
}

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request) {
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET' } });
    }
    if (!config.supabaseSecretKey || !config.resendApiKey) {
      console.error('Annonce du parcours : variables d\'environnement manquantes (SUPABASE_SECRET_KEY, RESEND_API_KEY).');
      return json({ error: 'not_configured' }, 500);
    }

    const { data: buyers, error } = await supabaseAdmin()
      .from('book_purchases')
      .select('email, stripe_session_id')
      .not('email_sent_at', 'is', null)
      .lt('email_sent_at', LINK_ADDED_AT)
      .order('created_at')
      .limit(BATCH_SIZE);
    if (error) {
      console.error(`Annonce du parcours : lecture des achats impossible : ${error.message}`);
      return json({ error: 'database' }, 500);
    }

    if (new URL(request.url).searchParams.get('envoyer') !== '1') {
      return json({ eligible: buyers.length });
    }

    const { subject, html, text } = buildAnnouncement();
    const bcc = config.emailBcc;
    let sent = 0;
    let failed = 0;
    for (const buyer of buyers) {
      const result = await sendWithResend(
        { to: [buyer.email], ...(bcc ? { bcc: [bcc] } : {}), subject, html, text },
        `parcours/${buyer.stripe_session_id}`,
      );
      if (result.ok) {
        sent += 1;
      } else {
        failed += 1;
        console.error(`Annonce du parcours : envoi pour ${buyer.stripe_session_id} en échec (${result.status}) : ${result.detail}`);
      }
    }
    return json({ eligible: buyers.length, sent, failed }, failed > 0 ? 502 : 200);
  },
};
