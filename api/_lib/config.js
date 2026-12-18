import { createClient } from '@supabase/supabase-js';

const env = (name) => (process.env[name] ?? '').trim();

export const config = {
  get siteUrl() {
    return (env('SITE_URL') || 'https://www.le-livre-absorber-ia.aito.ceo').replace(/\/+$/, '');
  },
  get supabaseUrl() {
    return env('SUPABASE_URL') || 'https://sdstqjurtrffdcmrgdtk.supabase.co';
  },
  get supabaseSecretKey() {
    return env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY');
  },
  get stripeWebhookSecret() {
    return env('STRIPE_WEBHOOK_SECRET');
  },
  /** Optionnel : identifiant plink_... du lien de paiement du livre. S'il est renseigné, les autres ventes Stripe sont ignorées. */
  get stripePaymentLinkId() {
    return env('STRIPE_PAYMENT_LINK_ID');
  },
  get resendApiKey() {
    return env('RESEND_API_KEY');
  },
  get emailFrom() {
    return env('EMAIL_FROM') || 'Franck Bennardi <hello@aito.ceo>';
  },
  get emailReplyTo() {
    return env('EMAIL_REPLY_TO') || 'hello@aito.ceo';
  },
  /** Optionnel : adresse qui reçoit une copie cachée de chaque e-mail de livraison (historique clients). */
  get emailBcc() {
    return env('EMAIL_BCC');
  },
  bucket: 'ebooks',
  get ebookPath() {
    return env('EBOOK_PATH') || 'absorber-l-ia.pdf';
  },
  downloadFilename: 'Absorber-l-IA-Franck-Bennardi.pdf',
  /** Nombre de téléchargements autorisés par achat. */
  maxDownloads: 10,
  /** Durée de vie, en secondes, du lien signé vers le PDF généré à chaque clic. */
  signedUrlTtl: 60,
  whatsappNumber: '06 31 48 00 11',
  whatsappUrl: 'https://wa.me/33631480011',
  contactEmail: 'hello@aito.ceo',
  /** Parcours de lecture en ligne proposé aux acheteurs (branche `bienvenue` du dépôt). */
  welcomeUrl: 'https://bienvenue.aito.ceo',
};

/** Client Supabase côté serveur (clé secrète : contourne la RLS, ne jamais l'exposer au navigateur). */
export function supabaseAdmin() {
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (...args) => globalThis.fetch(...args) },
  });
}
