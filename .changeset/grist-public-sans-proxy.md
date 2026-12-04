---
'dsfr-data': patch
---

Guide des skills (proxy CORS) : un document Grist **public** de `grist.numerique.gouv.fr` se lit en direct depuis un site tiers, sans `proxy-url` — l'instance répond `access-control-allow-origin: *` à la requête comme à la preflight (vérifié le 2026-12-04, endpoint `records`). Le guide affirmait encore que Grist gouv ne supportait pas le CORS navigateur. Le proxy reste nécessaire pour un document **à clé** : Grist n'autorise pas l'en-tête `Authorization` en preflight. Grist SaaS (`docs.getgrist.com`) n'a pas été remesuré. Aucun changement de comportement de la bibliothèque.
