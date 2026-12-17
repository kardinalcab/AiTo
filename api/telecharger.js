// Lien de téléchargement personnel de l'e-book.
//
// GET  /api/telecharger?t=<jeton>  → page avec le bouton de téléchargement (ne compte pas)
// POST /api/telecharger?t=<jeton>  → compte le téléchargement et redirige vers un lien signé de 60 s
//
// Le téléchargement passe par un POST pour que les antivirus de messagerie, qui ouvrent
// les liens des e-mails, ne consomment pas les téléchargements de l'acheteur.

import { config, supabaseAdmin } from './_lib/config.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

function page({ title, body, status = 200 }) {
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title} · Absorber l'IA</title>
<style>
*,*::before,*::after{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#EFEEF4;color:#131530;font-family:"Source Serif 4",Georgia,"Times New Roman",serif;font-size:1.125rem;line-height:1.55}
header{background:#131530;color:#EFEEF4;padding:18px 20px;font-family:Archivo,Arial,sans-serif;font-weight:700;font-size:1.25rem}
header span{font-size:.7rem;font-weight:400;letter-spacing:.14em;text-transform:uppercase;color:#9D98DE}
main{flex:1;width:100%;max-width:620px;margin:0 auto;padding:44px 20px}
h1{margin:0 0 18px;font-family:Archivo,"Arial Narrow",Arial,sans-serif;font-weight:900;font-size:2rem;line-height:1.05;text-wrap:balance}
p{margin:0 0 18px}
.btn{display:inline-block;margin:6px 0 22px;padding:.95em 1.5em;border:0;border-radius:3px;background:#E6A63A;color:#131530;font-family:Archivo,Arial,sans-serif;font-weight:700;font-size:1rem;text-decoration:none;cursor:pointer}
.btn:hover{box-shadow:0 6px 0 rgba(19,21,48,.25);transform:translateY(-2px)}
.btn:focus-visible{outline:3px solid #4A40AE;outline-offset:3px}
.small{font-family:Arial,Helvetica,sans-serif;font-size:.85rem;color:#4B4D6B}
a{color:#4A40AE}
footer{padding:18px 20px;border-top:1px solid rgba(19,21,48,.16);font-family:Arial,Helvetica,sans-serif;font-size:.8rem;color:#4B4D6B;text-align:center}
footer a{color:inherit}
</style>
</head>
<body>
<header>AiTo <span>&nbsp;·&nbsp; Absorber l'IA</span></header>
<main>
${body}
</main>
<footer>AiTo · Nice, France · <a href="https://www.aito.ceo">www.aito.ceo</a> · <a href="mailto:${config.contactEmail}">${config.contactEmail}</a></footer>
</body>
</html>`;
  return new Response(html, { status, headers: HEADERS });
}

const contactLine = `Écrivez-moi sur WhatsApp au <a href="${config.whatsappUrl}">${config.whatsappNumber}</a> ou à <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>, je vous renvoie votre exemplaire.`;

const invalidLink = () =>
  page({
    status: 404,
    title: 'Lien introuvable',
    body: `<h1>Ce lien de téléchargement n'est pas valide.</h1>
<p>Vérifiez que vous avez ouvert le lien complet reçu par e-mail après votre achat.</p>
<p>${contactLine}</p>`,
  });

const unavailable = () =>
  page({
    status: 503,
    title: 'Téléchargement indisponible',
    body: `<h1>Le téléchargement est momentanément indisponible.</h1>
<p>Réessayez dans quelques minutes.</p>
<p>${contactLine}</p>`,
  });

export default {
  async fetch(request) {
    const method = request.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD, POST' } });
    }

    const token = new URL(request.url).searchParams.get('t') ?? '';
    if (!UUID.test(token)) return invalidLink();

    if (!config.supabaseSecretKey) {
      console.error('Téléchargement e-book : SUPABASE_SECRET_KEY manquante.');
      return unavailable();
    }

    const db = supabaseAdmin();
    const { data: purchase, error } = await db
      .from('book_purchases')
      .select('id, download_count')
      .eq('download_token', token.toLowerCase())
      .maybeSingle();
    if (error) {
      console.error(`Lecture de l'achat impossible : ${error.message}`);
      return unavailable();
    }
    if (!purchase) return invalidLink();

    if (purchase.download_count >= config.maxDownloads) {
      return page({
        status: 403,
        title: 'Limite atteinte',
        body: `<h1>Ce lien a atteint sa limite de téléchargements.</h1>
<p>Chaque exemplaire peut être téléchargé ${config.maxDownloads} fois.</p>
<p>${contactLine}</p>`,
      });
    }

    if (method !== 'POST') {
      return page({
        title: 'Votre exemplaire',
        body: `<h1>Votre exemplaire d'«&nbsp;Absorber l'IA&nbsp;» est prêt.</h1>
<p>Merci pour votre achat. Le livre est au format PDF, lisible sur ordinateur, tablette et téléphone.</p>
<form method="post" action="/api/telecharger?t=${token.toLowerCase()}">
<button class="btn" type="submit">Télécharger le PDF</button>
</form>
<p>Pendant votre lecture, vous pouvez m'écrire directement sur WhatsApp au <a href="${config.whatsappUrl}">${config.whatsappNumber}</a>&nbsp;: je vous réponds personnellement.</p>
<p>Franck Bennardi</p>
<p class="small">Ce lien vous est personnel. Conservez l'e-mail reçu après votre achat pour retrouver votre exemplaire.</p>`,
      });
    }

    const { data: signed, error: signError } = await db.storage
      .from(config.bucket)
      .createSignedUrl(config.ebookPath, config.signedUrlTtl, { download: config.downloadFilename });
    if (signError || !signed?.signedUrl) {
      console.error(`Lien signé impossible pour ${config.bucket}/${config.ebookPath} : ${signError?.message}`);
      return unavailable();
    }

    const { error: updateError } = await db
      .from('book_purchases')
      .update({ download_count: purchase.download_count + 1, last_download_at: new Date().toISOString() })
      .eq('id', purchase.id);
    if (updateError) console.error(`Compteur de téléchargements non mis à jour : ${updateError.message}`);

    return new Response(null, {
      status: 303,
      headers: { Location: signed.signedUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  },
};
