import { config } from './config.js';

export const EMAIL_SUBJECT = 'Merci pour votre achat : voici « Absorber l\'IA »';

const CONTENTS = [
  'la méthode AiTo, pour faire entrer l\'IA dans vos métiers et votre relation client, pas seulement dans votre IT',
  'la Gap Map, qui mesure l\'absorption de l\'IA sur quatre dimensions : Finance, Business, Opérations, People',
  'le work chart, qui remplace l\'organigramme en silos par des cercles de compétences humain-IA',
  'le nouveau rôle du DRH dans une entreprise prête pour l\'IA',
];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function downloadUrl(token) {
  return `${config.siteUrl}/api/telecharger?t=${encodeURIComponent(token)}`;
}

/**
 * @param {string} token jeton de téléchargement de l'acheteur
 * @param {{note?: string}} [options] note affichée en tête (copies d'historique adressées à l'éditeur)
 */
export function buildEmail(token, { note = '' } = {}) {
  const link = downloadUrl(token);

  const text = [
    ...(note ? [note, ''] : []),
    'Bonjour,',
    '',
    'Merci d\'avoir acheté « Absorber l\'IA ». Votre confiance me touche, et j\'espère que ce livre vous sera utile dès les premières pages.',
    '',
    'Télécharger le livre (PDF) :',
    link,
    'Ce lien vous est personnel. Conservez cet e-mail pour retrouver votre exemplaire.',
    '',
    'Vous y trouverez :',
    ...CONTENTS.map((line) => `- ${line}`),
    '',
    'Pour vous guider pendant la lecture, j\'ai préparé un parcours en ligne : une introduction à chaque chapitre, un exemple de Gap Map et un premier geste à faire dans votre entreprise, que vous la dirigiez ou que vous en soyez le DRH.',
    `Ouvrir le parcours de lecture : ${config.welcomeUrl}`,
    '',
    `Je reste à vos côtés pendant la lecture. Vous pouvez m'écrire directement sur WhatsApp au ${config.whatsappNumber} (${config.whatsappUrl}). Une question, un doute, un cas concret dans votre entreprise : je vous réponds personnellement.`,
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
<title>${EMAIL_SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:#EFEEF4;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Votre exemplaire est prêt à télécharger, et je reste joignable pendant votre lecture.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFEEF4;">
<tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#F9F8FC;border:1px solid #D6D5E0;">
<tr><td style="background:#131530;padding:20px 28px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;letter-spacing:.02em;color:#EFEEF4;">AiTo <span style="font-size:11px;font-weight:normal;letter-spacing:.14em;text-transform:uppercase;color:#9D98DE;">&nbsp;·&nbsp; Absorber l'IA</span></td></tr>
<tr><td style="padding:30px 28px 10px;">
${note ? `<p style="margin:0 0 22px;padding:10px 12px;background:#EFEEF4;border-left:3px solid #4A40AE;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#4B4D6B;">${escapeHtml(note)}</p>\n` : ''}<p style="${p}">Bonjour,</p>
<p style="${p}">Merci d'avoir acheté «&nbsp;Absorber l'IA&nbsp;». Votre confiance me touche, et j'espère que ce livre vous sera utile dès les premières pages.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 10px;"><tr><td style="background:#E6A63A;border-radius:3px;">
<a href="${link}" style="display:inline-block;padding:15px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#131530;text-decoration:none;">Télécharger le livre (PDF)</a>
</td></tr></table>
<p style="margin:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#4B4D6B;">Ce lien vous est personnel. Conservez cet e-mail pour retrouver votre exemplaire.</p>
<p style="${p}margin-bottom:8px;">Vous y trouverez&nbsp;:</p>
<ul style="margin:0 0 20px;padding:0 0 0 22px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.55;color:#131530;">
${CONTENTS.map((line) => `<li style="margin:0 0 8px;">${line.replace(' : ', '&nbsp;: ')}</li>`).join('\n')}
</ul>
<p style="${p}margin-bottom:12px;">Pour vous guider pendant la lecture, j'ai préparé un parcours en ligne&nbsp;: une introduction à chaque chapitre, un exemple de Gap Map et un premier geste à faire dans votre entreprise, que vous la dirigiez ou que vous en soyez le DRH.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td style="border:2px solid #131530;border-radius:3px;">
<a href="${config.welcomeUrl}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#131530;text-decoration:none;">Ouvrir le parcours de lecture</a>
</td></tr></table>
<p style="${p}">Je reste à vos côtés pendant la lecture. Vous pouvez m'écrire directement sur WhatsApp au <a href="${config.whatsappUrl}" style="color:#4A40AE;font-weight:bold;white-space:nowrap;">${config.whatsappNumber}</a>. Une question, un doute, un cas concret dans votre entreprise&nbsp;: je vous réponds personnellement.</p>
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

  return { subject: EMAIL_SUBJECT, html, text };
}

export async function sendWithResend(payload, idempotencyKey) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ from: config.emailFrom, reply_to: config.emailReplyTo, ...payload }),
  });
  const body = await response.text();
  if (!response.ok) return { ok: false, status: response.status, detail: body.slice(0, 500) };
  let id = null;
  try {
    id = JSON.parse(body).id ?? null;
  } catch {
    // Réponse sans JSON : l'envoi est accepté, l'identifiant reste vide.
  }
  return { ok: true, id };
}

/**
 * Envoie l'e-mail de livraison à l'acheteur via Resend, avec l'éditeur en copie cachée si EMAIL_BCC est renseignée.
 * La clé d'idempotence évite un double envoi si Stripe rejoue le même paiement.
 * @returns {Promise<{ok: true, id: string|null, copied: boolean} | {ok: false, status: number, detail: string}>}
 */
export async function sendDeliveryEmail({ to, token, sessionId }) {
  const { subject, html, text } = buildEmail(token);
  const bcc = config.emailBcc;
  const result = await sendWithResend({ to: [to], ...(bcc ? { bcc: [bcc] } : {}), subject, html, text }, `ebook/${sessionId}`);
  return result.ok ? { ...result, copied: Boolean(bcc) } : result;
}

/**
 * Adresse à l'éditeur seul la copie d'un e-mail de livraison déjà envoyé (rien n'est renvoyé à l'acheteur).
 * @returns {Promise<{ok: true, id: string|null} | {ok: false, status: number, detail: string}>}
 */
export async function sendOwnerCopy({ customerEmail, sentAt, token, sessionId }) {
  const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(sentAt));
  const note = `Copie pour votre historique : e-mail envoyé à ${customerEmail} le ${when}. Le bouton ci-dessous est le lien personnel de ce client.`;
  const { subject, html, text } = buildEmail(token, { note });
  return sendWithResend(
    { to: [config.emailBcc], subject: `Copie (${customerEmail}) : ${subject}`, html, text },
    `ebook-copy/${sessionId}`,
  );
}
