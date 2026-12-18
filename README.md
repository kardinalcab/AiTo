# Le livre « Absorber l'IA »

Landing page du livre et livraison automatique de l'e-book après paiement.
Déployé sur Vercel (projet `le-livre-absorber-ia`) sous www.le-livre-absorber-ia.aito.ceo.
Cette branche est indépendante de `main`, qui sert www.aito.ceo.

## Organisation

- `public/` : la landing page (seul dossier servi tel quel par Vercel)
- `api/stripe-webhook.js` : reçoit les paiements Stripe, enregistre l'acheteur, envoie l'e-mail
- `api/telecharger.js` : lien de téléchargement personnel de l'acheteur
- `api/relance.js` : rattrapage des e-mails qui ne sont pas partis
- `api/_lib/` : configuration, vérification de la signature Stripe, e-mail
- `tests/` : tests sans réseau (`npm test`)

## Parcours d'un achat

1. L'acheteur paie via le lien de paiement Stripe.
2. Stripe appelle `/api/stripe-webhook` (événement `checkout.session.completed`).
3. L'achat est enregistré dans la table Supabase `book_purchases`, avec un jeton de téléchargement.
4. L'acheteur reçoit l'e-mail de remerciement, avec son lien personnel `/api/telecharger?t=<jeton>`.
   L'e-mail renvoie aussi vers le parcours de lecture, https://bienvenue.aito.ceo (branche `bienvenue`).
5. Le lien ouvre une page avec un bouton. Chaque clic génère un lien signé de 60 secondes vers le PDF,
   stocké dans le bucket privé `ebooks`. Un exemplaire peut être téléchargé 10 fois.

## Mise en service

Dans Supabase (projet « AiTo Project ») :

- déposer le PDF dans le bucket privé `ebooks`, sous le nom `absorber-l-ia.pdf`

Dans Resend :

- vérifier le domaine `aito.ceo` (enregistrements DNS à ajouter chez OVH), puis créer une clé d'API

Dans Stripe (Développeurs, Webhooks) :

- ajouter l'endpoint `https://www.le-livre-absorber-ia.aito.ceo/api/stripe-webhook`
- événements : `checkout.session.completed` et `checkout.session.async_payment_succeeded`

Dans Vercel (projet `le-livre-absorber-ia`, variables d'environnement, Production) :

| Variable | Valeur |
| --- | --- |
| `STRIPE_WEBHOOK_SECRET` | secret de signature de l'endpoint Stripe (`whsec_...`) |
| `SUPABASE_SECRET_KEY` | clé secrète du projet Supabase (`sb_secret_...` ou `service_role`) |
| `RESEND_API_KEY` | clé d'API Resend (`re_...`) |
| `STRIPE_PAYMENT_LINK_ID` | facultatif : identifiant `plink_...` du lien de paiement du livre, pour ignorer les autres ventes du compte Stripe |

Copie de chaque e-mail client : la variable `EMAIL_BCC` (aujourd'hui `hello@aito.ceo`) reçoit en copie cachée
chaque e-mail de livraison. La copie contient le lien personnel du client : cliquer sur son bouton consomme
un de ses téléchargements.

Variables facultatives, avec leurs valeurs par défaut : `EMAIL_FROM` (`Franck Bennardi <hello@aito.ceo>`),
`EMAIL_REPLY_TO` (`hello@aito.ceo`), `EBOOK_PATH` (`absorber-l-ia.pdf`), `SITE_URL`, `SUPABASE_URL`.

Un redéploiement est nécessaire après toute modification des variables.

## Suivi

- Acheteurs : table `book_purchases` dans Supabase (e-mail, date, envoi de l'e-mail, nombre de téléchargements)
- Renvoyer un exemplaire : le lien de l'acheteur est `/api/telecharger?t=` suivi de son `download_token`
- Si un e-mail n'est pas parti, Stripe rejoue l'événement automatiquement ; il peut aussi être renvoyé depuis le tableau de bord Stripe
- Rattrapage : ouvrir `/api/relance` envoie l'e-mail à tous les achats enregistrés qui ne l'ont pas encore reçu (`email_sent_at` vide), une seule fois chacun, puis adresse à `EMAIL_BCC` la copie des e-mails déjà envoyés dont elle n'a pas de copie ; la réponse donne le nombre d'envois réussis, échoués et de copies
- Les journaux d'erreur sont dans Vercel (conservés une heure avec l'offre Hobby)
