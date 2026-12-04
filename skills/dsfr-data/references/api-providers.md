# Providers API

> Fournisseurs de données supportes et leurs capacites
>
> Déclencheurs : provider, fournisseur, opendatasoft, tabular, data.gouv, grist, insee, melodi, api-type, source de données, quel api, quelle source

## Providers API supportes

dsfr-data détecté automatiquement le provider a partir de l'URL de l'API.
Chaque provider a des capacites differentes pour la pagination, l'agrégation et les facettes.

### Matrice des capacites
| Capacite | OpenDataSoft | Tabular (data.gouv.fr) | Grist | INSEE (Melodi) | Generique |
|----------|:---:|:---:|:---:|:---:|:---:|
| Fetch serveur | oui | oui | oui | oui | non (dsfr-data-source) |
| Pagination auto | oui (offset, 10 pages) | oui (page, 125 pages, max 200/page) | oui (offset, 100/page) | oui (page, 1000/page, 100k max) | non |
| Chargement en une requete | oui (`fetch-mode="export"`) | oui (`fetch-mode="export"`, export Parquet, sans clause deleguee) | oui (natif) | non | non |
| Facettes serveur | oui | non | oui (SQL) | non | non |
| Recherche serveur | oui (full-text) | non | non | non | non |
| Group-by serveur | oui | oui (column__groupby) | oui (SQL) | non | non |
| Agrégation serveur | oui (ODSQL) | oui (column__sum, __avg, __count, __min, __max) | oui (SQL) | non | non |
| Tri serveur | oui | oui | oui | non | non |
| Pagination serveur | oui (offset) | oui (page) | oui (offset) | oui (page) | non |
| Format filtre | ODSQL (SQL-like) | colon (champ:op:valeur) | colon | colon (dimension:eq:valeur) | colon |

### Detection automatique du provider
| Provider | Pattern URL |
|----------|------------|
| OpenDataSoft | `/api/explore/v2.1/catalog/datasets/{datasetId}` |
| Tabular | `tabular-api.data.gouv.fr/api/resources/{resourceId}` |
| Grist | `/api/docs/{documentId}/tables/{tableId}` |
| INSEE (Melodi) | `melodi/data/{datasetId}` |
| Generique | Tout autre URL (fallback) |

### Usage dans dsfr-data-source (attribut api-type)
| api-type | Provider | Attributs requis |
|----------|---------|-----------------|
| `"opendatasoft"` | OpenDataSoft | `base-url` + `dataset-id` |
| `"tabular"` | Tabular | `base-url` + `resource` |
| `"grist"` | Grist | `base-url` (URL `records` de la table ; proxy seulement pour un document a cle) |
| `"insee"` | INSEE (Melodi) | `base-url` + `dataset-id` |
| `"generic"` (défaut) | Generique | `url` + `transform` |

### Pipeline par provider

**OpenDataSoft** (tout serveur, le plus puissant) :
```html
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr"
  dataset-id="rappelconso">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  select="categorie_de_produit, count(*) as total"
  group-by="categorie_de_produit"
  order-by="total:desc" limit="10">
</dsfr-data-query>
```

Au-dela d'une page, la source pagine sur un ORDRE TOTAL (#1274) : l'API ne garantit aucun ordre d'une
page a l'autre (lignes en double, lignes perdues, compte juste), elle relit donc le jeu trie sur le
tri demande puis sur toutes ses colonnes triables — deux requetes de plus, et sans `order-by` des
lignes livrees dans l'ordre des colonnes du jeu. Rien a ecrire dans la page ; pour un ordre precis,
poser `order-by`.

OpenDataSoft pagine par 100 : un jeu de 3 000 lignes coute 30 requetes. `fetch-mode="export"`
(#689) le charge en UNE requete sur `/exports/json`, memes clauses ODSQL. A activer pour une page
« un fetch, N agregations client », un jeu de plus de 1 000 lignes, ou un group-by a beaucoup de
groupes (l'export les rend tous, la pagination s'arrete au plafond). A ne PAS activer avec
`server-side`. En mode export le total serveur est inconnu : le KPI `meta:total` retombe sur le
nombre de lignes recues, et la troncature est detectee via `max-records` (lot tronque : « — »).
```html
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr" dataset-id="decp_augmente"
  fetch-mode="export" max-records="20000"
  select="count(*) as nb" group-by="source">
</dsfr-data-source>
```

**Tabular** (fetch serveur + agrégation serveur) :
```html
<dsfr-data-source id="src" api-type="tabular"
  base-url="https://tabular-api.data.gouv.fr"
  resource="RESOURCE_ID">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="departement"
  aggregate="population:sum"
  order-by="population__sum:desc">
</dsfr-data-query>
```

Tabular pagine par 200 : 25 000 lignes coutent 125 requetes (et data.gouv a deja bloque une IP a
~250 requetes en 15 s). `fetch-mode="export"` (#1055) lit a la place l'export PARQUET de data.gouv,
par plages, colonnes projetees depuis `select` : le jeu IRVE entier (223 174 lignes) en 17 requetes.
Lignes BRUTES seulement : un `where`, `group-by`, `aggregate` ou `order-by` delegue a la source
garde la pagination (avertissement console). A activer pour une carte ou une page qui veut le jeu
entier (plus de 2 000 lignes), avec des calculs cote client ; `max-records` borne les lignes lues.
```html
<dsfr-data-source id="bornes" api-type="tabular"
  resource="eb76d20a-8501-400e-b336-d85724de5435"
  select="nom_station, consolidated_latitude, consolidated_longitude"
  fetch-mode="export" max-records="250000">
</dsfr-data-source>
```

**Grist** (fetch serveur + auto-flatten, aggregation via SQL) :
```html
<dsfr-data-source id="src" api-type="grist"
  base-url="/grist-gouv-proxy/api/docs/DOC_ID/tables/TABLE/records"
  headers='{"Authorization":"Bearer API_KEY"}'>
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="region"
  aggregate="population:sum">
</dsfr-data-query>
```
L'adapter Grist aplatit automatiquement `records[].fields` — pas besoin de dsfr-data-normalize.
L'adapter choisit automatiquement entre mode Records (filter/sort/pagination) et mode SQL (group-by, aggregation, facettes).

**INSEE Melodi** (fetch serveur + filtrage par dimensions, tout le reste client-side) :
```html
<dsfr-data-source id="src" api-type="insee"
  base-url="https://api.insee.fr/melodi"
  dataset-id="DS_POPULATIONS_REFERENCE"
  where="POPREF_MEASURE:eq:PMUN, TIME_PERIOD:eq:2023">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  filter="GEO:contains:DEP"
  order-by="OBS_VALUE:desc" limit="20">
</dsfr-data-query>
```
L'adapter INSEE aplatit automatiquement les observations (dimensions + measures + attributes) en objets plats.
`OBS_VALUE_NIVEAU.value` devient `OBS_VALUE`. Pas de proxy necessaire (CORS actif). 30 req/min max.

**Generique** (dsfr-data-source obligatoire) :
```html
<dsfr-data-source id="raw" url="https://api.exemple.fr/data" transform="results"></dsfr-data-source>
<dsfr-data-query id="data" source="raw"
  group-by="region"
  aggregate="montant:sum">
</dsfr-data-query>
```

### Authentification par provider
| Provider | Méthode | Header/Param |
|----------|---------|-------------|
| OpenDataSoft | API Key | `api-key-ref="k"` + `window.DSFR_DATA_KEYS = { k: 'Apikey KEY' }`, ou `headers='{"Authorization":"Apikey KEY"}'` |
| Tabular | Aucune | Acces public uniquement |
| Grist | Bearer token | `headers='{"Authorization":"Bearer KEY"}'` |
| INSEE (Melodi) | Aucune | Acces anonyme (30 req/min) |
| Generique | Variable | Via `headers` sur dsfr-data-source |

ODS n'accepte la clé QUE dans `Authorization: Apikey <clé>` (seul en-tête autorisé en
preflight CORS) : un en-tête `apikey` nu échoue. Le composant réécrit `apikey` / `x-api-key`
en `Authorization: Apikey` (#655), mais écrire directement la forme `Authorization`.

### Proxy CORS
Un proxy CORS n'est necessaire que la ou le navigateur ne peut pas lire l'API en
direct. La voie recommandee est alors l'attribut **`proxy-url` par source** : on
declare l'URL reelle de l'API + le domaine du proxy, l'integrateur peut remplacer ce
domaine par le sien.

**Grist : cela depend du document.** `grist.numerique.gouv.fr` repond
`access-control-allow-origin: *` a la requete comme a la preflight `OPTIONS`
(verifie le 2026-12-04 sur un document public, endpoint `records`).
- Document **public, sans cle** : lecture en direct, sans `proxy-url` — une balise
  `api-type="grist"` avec l'URL reelle en `base-url` suffit sur un site tiers.
- Document **a cle** (`Authorization: Bearer`) : le proxy reste necessaire. Grist
  n'autorise en preflight que les en-tetes `Content-Type` et `X-Requested-With` :
  une requete portant `Authorization` est refusee par le navigateur. Et une cle ne
  s'ecrit pas dans une page publique : preferer la source publiee de l'app Sources.
- Grist SaaS (`docs.getgrist.com`) : non mesure, garder `proxy-url`.

Tabular n'en fait PAS partie : `tabular-api.data.gouv.fr` repond
`access-control-allow-origin: *` a la requete comme a la preflight `OPTIONS`
(verifie le 2026-10-03). Une page statique lit data.gouv.fr avec une balise et un
CDN, sans proxy, sans cle : ne pas poser `proxy-url` sur une source Tabular.

```html
<!-- Grist gouv, document a cle, via proxy declaratif : URL reelle + proxy-url -->
<dsfr-data-source id="src"
  url="https://grist.numerique.gouv.fr/api/docs/DOC_ID/tables/TABLE/records"
  proxy-url="https://mon-proxy.fr"
  transform="records">
</dsfr-data-source>
```

`proxy-url` reecrit automatiquement les hotes connus vers leur endpoint dedie
(`/grist-gouv-proxy`, `/grist-proxy`, `/tabular-proxy`, `/insee-proxy`). Il est
prioritaire sur le global `window.DSFR_DATA_PROXY` et la config build. Sans
`proxy-url` ni global, l'URL est fetchee en direct (ce qui suffit pour un document
Grist gouv public, et echoue en CORS des qu'un en-tete `Authorization` est pose).

Les endpoints `/tabular-proxy` et `/insee-proxy` existent pour d'autres raisons que
le CORS — un cache ou un quota tenus par l'operateur du proxy — et ne sont jamais une
necessite pour lire ces deux APIs depuis un navigateur.

**`proxy-url` ne relaie QUE ces hotes.** Sur tout autre hote — un portail
Opendatasoft en mode adaptateur (`api-type="opendatasoft"`), ou une URL quelconque
sans `use-proxy` — l'attribut est sans effet : la requete part en direct, et la source
l'ecrit une fois en console (« proxy-url est sans effet »), repris par le volet
Diagnostic. `use-proxy` (relais generique `/cors-proxy`, cible passee dans l'en-tete
`X-Target-URL`) ne vaut qu'en mode URL : deux jeux y ont la meme URL, un cache ne
peut pas les distinguer. Pour servir les donnees depuis le cache du site, c'est
`relay-url` (ci-dessous).

### Relais cachable du site hote (`relay-url`)
Un site qui a du cache (Varnish, CDN, cache de son CMS) peut faire passer les donnees
d'une dataviz par SON domaine, sous une URL qui identifie la donnee. Il monte une route
de relais (contrat `docs/RELAY.md` du depot, relais Node de reference
`proxy/relay/node/`) et la declare sur la source, ou une fois pour la page :

```html
<!-- La requete part vers
     /donnees-relais/data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/rappelconso/records?... -->
<dsfr-data-source id="src" api-type="opendatasoft" relay-url="/donnees-relais"
  base-url="https://data.economie.gouv.fr" dataset-id="rappelconso">
</dsfr-data-source>

<script>
  window.DSFR_DATA_RELAY = '/donnees-relais';
</script>
```

- La source reste en mode adaptateur : `where`, `group-by`, `order-by`, pagination,
  `server-side` et `fetch-mode="export"` (ODS) vivent dans l'URL, que le relais transmet
  telle quelle. Deux cibles donnent deux URL ; une meme requete donne la meme URL au
  caractere pres.
- Tous les hotes y passent (Opendatasoft, Tabular, Grist en lecture, INSEE, URL quelconque),
  pour les requetes GET vers une autre origine. Une URL relative ou de meme origine n'est
  jamais reecrite.
- AUCUN en-tete n'est envoye au relais : `headers` et `api-key-ref` sont ignores sur une
  requete relayee (la source l'ecrit une fois en console). Si le portail exige une cle,
  c'est le relais qui l'ajoute.
- Hors relais, sur le chemin habituel (direct ou `proxy-url`) : les requetes POST (mode
  SQL de Grist, `method="POST"`) ; une cible hors https, sur un port explicite ou avec
  identifiants ; un chemin que le relais refuserait (`%2f`, `//`...). Sur Tabular,
  `fetch-mode="export"` (Parquet) retombe sur la pagination, relayee.
- `relay-url` n'est PAS `proxy-url` (proxy CORS, cible dans un en-tete, non cachable) et
  n'a aucun rapport avec `cache-ttl` (repli hors ligne du navigateur).
- Le relais est fourni par le site hote. Aucune instance publique n'en expose : ne jamais
  ecrire `relay-url` dans un code genere sans que l'integrateur ait dit avoir un relais.

APIs avec CORS natif (pas de proxy necessaire) :
- OpenDataSoft (`*.opendatasoft.com` et portails publics)
- Tabular data.gouv.fr (`tabular-api.data.gouv.fr`)
- INSEE Melodi (`api.insee.fr`)
