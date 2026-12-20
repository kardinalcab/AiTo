# AiTo · Transforming Organisations

Site one page de présentation de la méthode AiTo et de l'AiTo Gap Map.

- `index.html` : le site complet, en un seul fichier (styles et photo inclus).
- `diagnostic/index.html` : le diagnostic AI Absorption, servi sous www.aito.ceo/diagnostic.
  Vingt indicateurs, notés comme dans le livre (1 vert, 0,5 orange, 0 rouge), un indice sur 20.
  L'accès demande des coordonnées : prénom, nom, e-mail et mobile obligatoires ; entreprise,
  effectif et secteur facultatifs. Elles sont déposées dans la table Supabase `diagnostic_contacts`.
  Chaque carte terminée est déposée dans `diagnostic_reponses`, reliée au contact par `contact_id`.
  Les deux tables sont en écriture seule pour le public. Les liens `#i=` (invitation du DRH) et
  `#r=` (carte) transportent les réponses d'une personne à l'autre.
- `diagnostic/og.png` : l'image d'aperçu affichée quand le lien est partagé.
- Contact : hello@aito.ceo
