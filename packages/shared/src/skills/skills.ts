/**
 * AI Skills - knowledge modules injected into the prompt based on context
 *
 * Each skill is a self-contained knowledge block that can be consumed by:
 * - `npm run build:skills` -> dist/skills.json (Studio IA, serveur MCP) et la
 *   skill Claude Code `skills/dsfr-data/`
 *
 * Guide ECRIT A LA MAIN. Il vivait dans l'ancien Assistant IA, retire depuis
 * (#1081) ; ses deux skills d'action JSON (`createChart`, `reloadData`), que
 * seul cet Assistant interpretait, sont parties avec lui. Vit cote app de `@dsfr-data/shared`
 * (sous-chemin `@dsfr-data/shared/skills/*`) : jamais dans les barrels, et
 * surtout pas dans l'entree lib-safe `@dsfr-data/shared/lib` (#319).
 * La partie « reference » est GENEREE : `skills-reference.generated.ts`.
 *
 * IMPORTANT: when adding/modifying an attribute, chart type, filter operator
 * or aggregation function in a dsfr-data-* component, update the corresponding skill.
 * Tests in tests/skills/skills.test.ts verify alignment automatically.
 */

import { CDN_URLS } from '../templates/cdn-versions.js';
import { PROXY_BASE_URL_EMBED, LIB_URL } from '../api/proxy-config.js';
import type { Source } from '../types/source.js';
import { reference } from './skills-reference.generated.js';
import { matchSkills } from '../ia/skill-matching.js';

/** A single skill definition */
export interface Skill {
  id: string;
  name: string;
  description: string;
  trigger: string[];
  content: string;
}

/** All available skills, keyed by ID */
export const SKILLS: Record<string, Skill> = {
  // ---------------------------------------------------------------------------
  // Composants dsfr-data
  // ---------------------------------------------------------------------------

  dsfrDataSource: {
    id: 'dsfrDataSource',
    name: 'dsfr-data-source',
    description: 'Composant de connexion aux données (API REST)',
    trigger: ['source', 'charger', 'connecter', 'rafraichir', 'url', 'api', 'données'],
    content:
      `## <dsfr-data-source> - Connexion aux données

Composant invisible qui récupéré des données depuis une API REST et les distribue
aux autres composants via un systeme de bus evenementiel (data-bridge).

### Format des données
dsfr-data-source attend une reponse JSON. L'attribut \`transform\` permet d'extraire le
tableau de données depuis la reponse. Le resultat DOIT etre un tableau d'objets plats :
\`[{"region": "IDF", "population": 12000000}, {"region": "OCC", "population": 6000000}]\`

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique. Les autres composants s'y abonnent via \`source="cet-id"\`. |
| url | String | \`""\` | oui | URL de l'API (GET par défaut) |
| method | String | \`"GET"\` | non | Méthode HTTP : GET ou POST |
| headers | String | \`""\` | non | En-tetes HTTP en JSON : \`'{"Authorization": "Bearer xxx"}'\` |
| params | String | \`""\` | non | Parametres de requete en JSON. Mode URL : query string (GET) ou corps (POST). Mode adaptateur (#726) : les paires sont ajoutees a l'URL construite par l'adaptateur — c'est ce qui permet a une page a \`timezone\` d'utiliser \`fetch-mode="export"\`, ex. \`params='{"timezone":"Europe/Paris"}'\` sur un jeu ODS a dates. Les cles que l'adaptateur construit lui-meme sont reservees, chacun declarant les siennes (#1137 — ODS : \`select\`, \`where\`, \`group_by\`, \`order_by\`, \`limit\`, \`offset\`, \`facet\` ; Tabular : \`page\`, \`page_size\`, \`columns\`, \`or\`, \`champ__sort\`…) : refusees avec une erreur de configuration. Transmis par OpenDataSoft seulement. |
| transform | String | \`""\` | non | Chemin JSONPath vers les données : \`"results"\`, \`"data.items"\`, \`"records"\` |
| refresh | Number | \`0\` | non | Rafraichissement auto en secondes (0 = desactive) |
| paginate | Boolean | \`false\` | non | Active la pagination serveur (injecte page/page_size dans l'URL, stocke la meta). L'ordre des lignes est celui de l'API : la source ne peut rien en garantir — poser dans l'URL (ou \`params\`) le tri de l'API sur une colonne UNIQUE, sinon une ligne peut revenir sur deux pages et une autre n'etre jamais servie (#1279) |
| page-size | Number | \`20\` | non | Taille de page pour la pagination serveur (nombre de records par page) |
| cache-ttl | Number | \`3600\` | non | TTL du cache externe en secondes (0 = desactive). Actif uniquement si la page hote enregistre window.DSFR_DATA_CACHE_PROVIDER (#307) — no-op en embed anonyme. Repli hors ligne cote navigateur : AUCUN rapport avec le relais (\`relay-url\`), dont la duree de cache se regle sur le relais. |
| api-type | String | \`"generic"\` | non | Type de provider (opendatasoft, tabular, grist, insee, generic, ou un adaptateur ajoute par \`registerAdapter\`). Active le mode adapter. |
| base-url | String | \`""\` | non | URL de base de l'API (mode adapter). Ex: \`"https://data.iledefrance.fr"\` |
| dataset-id | String | \`""\` | non | ID du dataset (ODS). |
| resource | String | \`""\` | non | ID de la ressource (Tabular). |
| where | String | \`""\` | non | Clause WHERE statique (ODSQL ou colon syntax). Tabular : une liste \`in\` dont une valeur porte une parenthese ou une virgule est deleguee, la valeur entre guillemets (#1233) ; si l'API refuse cette forme, la clause est calculee sur les lignes chargees. |
| select | String | \`""\` | non | Clause SELECT serveur (ODS). Ex: \`"count(*) as total, region"\`. Tabular : liste de NOMS de colonnes, envoyee en \`columns=\` (ex. \`"nom_station, lat, lon"\`) — seules ces colonnes reviennent ; ignore avec group-by/aggregate. |
| group-by | String | \`""\` | non | Group-by serveur (si supporte par le provider). ODS : accepte une expression aliasee, ex. \`"year(date) as annee"\` |
| aggregate | String | \`""\` | non | Agrégation serveur. Ex: \`"population:sum"\` |
| order-by | String | \`""\` | non | Tri serveur. Ex: \`"population:desc"\`. Tabular : au-dela d'une page, le jeu est relu sans tri et trie sur place, ou le tri est complete d'une cle de departage si \`limit\`/\`max-records\` coupe le chargement (#1202, #1233). OpenDataSoft (#1274) : au-dela d'une page (100 lignes), le tri est complete de toutes les colonnes triables du jeu — et SANS \`order-by\`, les lignes arrivent triees sur ces colonnes, plus dans l'ordre arbitraire de l'API. |
| server-side | Boolean | \`false\` | non | Active la pagination serveur page par page (datalist, tableaux). La source ne livre qu'UNE page : une dsfr-data-query en aval qui regroupe ou agrege cote client passe en erreur de configuration (#1242). Chaque page est demandee sur un ordre total (#1274, #1233) : tri de la liste + colonnes du jeu (OpenDataSoft), tri + identifiant de ligne (Tabular). |
| limit | Number | \`0\` | non | Limite du nombre de resultats (0 = pas de limite). |
| max-records | Number | \`0\` | non | Plafond du fetchAll en mode adapter, honore par ODS (#233) et Tabular (#1027). 0 = plafond par defaut de l'adapter (ODS : 1000, Tabular : 25000). A relever pour charger un jeu plus long (ex. les ~35 000 communes sur Tabular : \`max-records="40000"\`) ou pour les dashboards « un fetch, N agregations client » — attention au volume (requetes en boucle, memoire). |
| fetch-mode | String | \`"records"\` | non | Strategie de chargement en mode adapter (#689). \`"export"\` charge tout le jeu en UNE requete via l'endpoint d'export du portail (ODS \`/exports/json\`), memes clauses select/where/group-by/order-by. A activer pour « un fetch, N agregations client », un jeu de plus de 1 000 lignes ou un group-by a beaucoup de groupes. Ignore avec \`server-side\` (avertissement console). Implemente par OpenDataSoft et Tabular ; repli automatique sur le chargement pagine si le portail n'expose pas d'export. Tabular (#1055) : lit l'export Parquet de data.gouv (lecteur ~22 Ko gzip charge a la demande), lignes brutes seulement — un where/group-by/aggregate/order-by delegue garde la pagination ; \`max-records\` borne les lignes lues. |
| require-where | Boolean | \`false\` | non | Ne rien charger tant qu'aucun filtre n'a été reçu (#690) : la source reste en attente et émet \`dsfr-data-idle\`, les afficheurs rendent « Choisissez un filtre pour afficher les données ». Le \`where\` STATIQUE ne compte pas — seules les clauses reçues par commande (facettes, recherche, dsfr-data-context, délégation d'un dsfr-data-query). Retirer le dernier filtre repasse en attente : jamais de requête « tout ». Réservé au mode adapter (les commandes where sont refusées en mode URL). |
| data | String | \`""\` | non | Données JSON inline (pas de fetch). Ex: \`data='[{"x":1},{"x":2}]'\` |
| use-proxy | Boolean | \`false\` | non | Force le passage par le proxy CORS generique. N'a d'effet QUE si une base de proxy est configuree (\`proxy-url\`, \`window.DSFR_DATA_PROXY\`, ou build) : en embed nu sur un site tiers sans aucune de ces sources, c'est un no-op (URL renvoyee inchangee). |
| proxy-url | String | \`""\` | non | Domaine du proxy CORS pour CETTE source, prioritaire sur \`window.DSFR_DATA_PROXY\` et la config build. Sert la reecriture d'hote connu (Grist gouv/SaaS, Tabular, INSEE) ET le \`use-proxy\` generique. Ex: \`proxy-url="https://mon-proxy.fr"\`. Vide = resolution proxy globale habituelle. Ne relaie PAS un portail Opendatasoft : pour cela, \`relay-url\`. |
| relay-url | String | \`""\` | non | Prefixe du relais cachable du SITE HOTE (#1232), relatif (\`"/donnees-relais"\`) ou absolu. Vide = \`window.DSFR_DATA_RELAY\`, sinon aucun relais. Avec un relais, toute requete GET vers une autre origine part sous la forme \`<relais>/<hote>/<chemin>?<requete>\`, en mode adaptateur comme en mode URL, SANS en-tete (ni \`headers\`, ni \`api-key-ref\` : la cle appartient au relais). Le relais est une route que le site fournit (contrat docs/RELAY.md) : ne le poser que si l'integrateur dit en avoir un — aucune instance publique n'en expose. |
| api-key-ref | String | \`""\` | non | Reference vers une clé API dans window.DSFR_DATA_KEYS. Injecte la valeur comme header Authorization. |

### Événements emis
- \`dsfr-data-loaded\` : données chargees (detail : \`{ sourceId, data, loadedAt }\` — \`loadedAt\` date le chargement)
- \`dsfr-data-loading\` : chargement en cours
- \`dsfr-data-error\` : erreur (detail : \`{ sourceId, error, attemptedUrl?, lastLoadedAt? }\` — \`lastLoadedAt\`
  n'est présent que si la source avait déjà livré : ses lignes restent en mémoire, périmées)

### Methodes publiques
- \`reload()\` : force le rechargement des données
- \`getData()\` : retourne les données ACTUELLES (tableau d'objets). \`null\` avant le premier
  chargement et PENDANT UNE PANNE : les lignes d'avant la panne ne sont jamais rendues comme à jour.
- \`getLastKnownData()\` : \`{ data, loadedAt, stale? }\` — les lignes du dernier chargement réussi et
  leur date. Pendant une panne, \`stale\` vaut \`{ since, cause, originId }\` (plus \`staleIfError\` et
  \`sameRequest\` quand la source porte \`stale-if-error\`) ; absent sinon.
- \`isStale()\` : \`true\` de la panne jusqu'au prochain chargement réussi (nouvel essai compris).

### Exemples
\`\`\`html
<!-- API OpenDataSoft v2.1 -->
<dsfr-data-source id="prix"
  url="https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/mon-dataset/records"
  transform="results">
</dsfr-data-source>

<!-- API avec authentification et refresh toutes les 60s -->
<dsfr-data-source id="api-privee"
  url="https://mon-api.gouv.fr/data"
  method="POST"
  headers='{"Authorization": "Bearer TOKEN"}'
  params='{"limit": 100}'
  transform="data.items"
  refresh="60">
</dsfr-data-source>

<!-- API Tabular data.gouv.fr -->
<dsfr-data-source id="communes"
  url="https://tabular-api.data.gouv.fr/api/resources/RESOURCE_ID/data/?page_size=50"
  transform="data">
</dsfr-data-source>

<!-- API Tabular avec pagination serveur (navigation page par page) -->
<dsfr-data-source id="elus"
  url="https://tabular-api.data.gouv.fr/api/resources/RESOURCE_ID/data/"
  paginate
  page-size="20">
</dsfr-data-source>

<!-- API avec clé depuis le registre global (window.DSFR_DATA_KEYS) -->
<script>window.DSFR_DATA_KEYS = { tmdb: 'Bearer eyJ...' };</script>
<dsfr-data-source id="films"
  url="https://api.themoviedb.org/3/movie/popular"
  api-key-ref="tmdb"
  transform="results">
</dsfr-data-source>
\`\`\`

> **Note** : les APIs Grist et ODS v1 renvoient des données imbriquees sous \`fields\`.
> Utilisez \`<dsfr-data-normalize flatten="fields">\` pour les aplatir avant de les passer
> aux facettes, datalist ou graphiques. Voir la doc de dsfr-data-normalize.

> **Mode adapter** : avec \`api-type\`, dsfr-data-source gere la pagination automatiquement.
> ODS: max 1000 records, Tabular: max 25000 records (125 pages de 200), Grist: toutes les données.
> ODS et Tabular : plafond relevable par \`max-records\` (ex. \`max-records="40000"\` sur Tabular = 200 pages de 200).
> Tabular : \`select="col1, col2"\` ne charge que ces colonnes (\`columns=\`, dix fois moins d'octets sur un jeu large) —
> y mettre TOUTES les colonnes lues en aval (graphique, liste, facettes, filtres), aucune n'est ajoutee d'office ;
> un nom inconnu fait repondre l'API en erreur. Sans effet avec \`group-by\`/\`aggregate\`. Les noms a espaces et
> accents se deleguent tels quels (group-by, agregat, filtre, tri) ; seuls \`,\` \`:\` \`|\` restent reserves.
> Tabular, \`order-by\` sur plusieurs pages (#1202, #1233) : l'API pagine par decalage et ne trie que sur une cle, donc un tri
> sur une cle non unique perd des lignes d'une page a l'autre (compte juste, lignes doublees ou absentes). La source le
> corrige seule, lignes brutes comme \`group-by\` : jeu complet → relu sans tri et trie sur place (une requete de plus,
> ordre du pipeline : vides, nombres, textes) ; \`limit\` ou \`max-records\` atteint → tri serveur complete d'une cle de
> departage. Une seule page : tri serveur inchange. En \`server-side\` (#1274), le tri demande recoit la meme cle de
> departage, page par page ; sans tri, l'API suit deja l'identifiant de ligne.
> OpenDataSoft, plus de 100 lignes (#1274) : l'API pagine par decalage SANS garantir l'ordre — meme sans \`order-by\`,
> des lignes reviennent deux fois d'une page a l'autre et d'autres jamais, a compte juste (mesure : 321 lignes recues,
> 297 distinctes), et pas a chaque fois. La source le corrige seule : la premiere page sert de sonde ; s'il y en a
> d'autres, elle relit tout sur un ordre total — le tri demande, puis toutes les colonnes triables du jeu (texte,
> nombre, date, booleen ; pour des groupes tries, les autres cles du \`group-by\`). Deux requetes de plus (la sonde
> relue, les metadonnees du jeu). Consequence : sans \`order-by\`, un jeu de plus de 100 lignes arrive TRIE sur les
> colonnes du jeu, dans l'ordre de ses champs — pour un autre ordre, poser \`order-by\` (un cumul \`running_sum\` sans
> \`order-by\` suit cet ordre). Une seule page, et \`fetch-mode="export"\` : rien ne change. En \`server-side\`, chaque
> page part sur cet ordre ; sur un jeu de plus d'un million de lignes sans \`where\`, la premiere page peut prendre
> quelques secondes. Si l'API refuse ce tri : la source charge comme avant, et le volet Diagnostic signale une
> pagination sans ordre garanti.
> Grist en \`server-side\` (#1279) : l'API \`/records\` ne sait pas sauter de lignes (\`offset\` y est ignore sans
> erreur). La source demande donc la page N par \`limit = N x page-size\` et n'en garde que la derniere tranche :
> chaque page est juste, et la page N coute N pages de transfert — garder un \`page-size\` raisonnable, ou retirer
> \`server-side\` (Grist rend toute la table en une requete). Un \`order-by\` pagine est complete par l'identifiant
> de ligne (\`id\`) : les ex-aequo ne changent pas de page. Avec un \`where\` a operateur avance, un \`group-by\` ou
> un \`aggregate\`, la requete passe par l'endpoint SQL, pagine par LIMIT / OFFSET sur le meme ordre total.
> INSEE Melodi, plus de 1 000 observations (#1279) : l'API pagine par numero de page et n'offre AUCUN tri. L'ordre
> mesure est stable, rien ne le garantit, et la source ne peut pas l'imposer. Elle verifie donc apres coup qu'aucune
> observation n'est revenue d'une page a l'autre ; si c'est le cas, le volet Diagnostic affiche « lignes revenues
> d'une page a l'autre » — resserrer alors le \`where\` pour tenir en une page, ou recharger.
> Tabular, \`where\` avec \`in\` et une valeur a parenthese ou a virgule (#1233 ; \`notin\` y est calcule dans le navigateur, #1312) : la clause part au serveur,
> la valeur ENTRE GUILLEMETS (nue, l'API l'ecarterait sans erreur) — une requete filtree, sur la source comme sur une
> dsfr-data-query, en chargement complet comme en \`server-side\`. Si l'API refuse cette forme : en chargement complet
> la source charge les lignes des autres clauses et filtre sur place (resultat juste, jeu entier charge, un \`group-by\`
> a cote est rendu a une dsfr-data-query) ; en \`server-side\` la liste repart nue et le resultat est incomplet. Dans
> les deux cas le volet Diagnostic le signale.
> \`server-side\` et regroupement (#1242) : la source ne livre qu'UNE page. Une dsfr-data-query en aval qui regroupe ou
> agrege cote client (part, cumul, \`explode\`, agregat sans \`group-by\`, source partagee, transformateur amont) passe
> en ERREUR DE CONFIGURATION au lieu d'emettre un chiffre partiel. Correction : retirer \`server-side\` (jeu entier,
> dans la limite de \`max-records\`), ou donner a la query sa propre source sans \`server-side\` qui porte le
> \`group-by\`/\`aggregate\` delegable — la part se calcule alors en aval, sur les groupes.
> Le mode adapter ecoute aussi les commandes \`dsfr-data-source-command\` (page, where, orderBy)
> emises par dsfr-data-facets, dsfr-data-search et dsfr-data-list.

### Exemples mode adapter
\\\`\\\`\\\`html
<!-- ODS avec aggregation serveur -->
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.iledefrance.fr" dataset-id="elus-regionaux"
  select="count(*) as total, region" group-by="region">
</dsfr-data-source>

<!-- Tabular avec pagination serveur -->
<dsfr-data-source id="src" api-type="tabular"
  resource="abc-123" server-side page-size="50">
</dsfr-data-source>

<!-- Grist -->
<dsfr-data-source id="src" api-type="grist"
  base-url="https://proxy.example.com/grist-proxy/api/docs/x/tables/y/records"
  headers='{"Authorization": "Bearer TOKEN"}'>
</dsfr-data-source>
\\\`\\\`\\\`

### Pages d'exploration : ne rien charger tant que l'utilisateur n'a rien choisi

Une page où l'on choisit une commune, une année ou un thème avant de voir quoi que ce soit
ne doit PAS rapatrier le jeu entier au chargement : c'est une requête coûteuse dont
personne ne regarde le résultat. \`require-where\` sur la source (ou sur la requête) tient
le pipeline en attente jusqu'au premier filtre, et les afficheurs rendent un message
DSFR au lieu d'un graphique vide.

\\\`\\\`\\\`html
<dsfr-data-context id="ctx" sources="src">
  <dsfr-data-context-filter field="commune" operator="eq"></dsfr-data-context-filter>
</dsfr-data-context>

<!-- Aucune requête tant qu'aucune commune n'est choisie -->
<dsfr-data-source id="src" api-type="opendatasoft" require-where
  base-url="https://data.example.gouv.fr" dataset-id="equipements">
</dsfr-data-source>

<dsfr-data-list source="src" columns="commune,equipement"
  idle-message="Choisissez une commune pour afficher ses équipements">
</dsfr-data-list>
\\\`\\\`\\\`

Retirer le dernier filtre ramène la page en attente : il n'y a jamais de requête
« tout » implicite. L'état est visible dans le volet Diagnostic (« en attente d'un
filtre ») et sur le bus via l'événement \`dsfr-data-idle\`.

### Quand la source est en panne : message lisible, dit une fois (#1203)

Un échec de chargement n'affiche plus \`Erreur de chargement: HTTP 503\` en rouge dans chaque bloc.
Chaque bloc branché sur la source garde sa place et affiche un encart NEUTRE avec une phrase pour
l'usager ; le code HTTP, l'adresse appelée et l'heure sont repliés dans « Détails techniques ».
La phrase dépend de la cause :

| Cause | Phrase lue par l'usager | Réessayer |
|-------|-------------------------|-----------|
| HTTP 5xx, délai dépassé, réponse bloquée (CORS) | Données momentanément indisponibles. | oui |
| Hors connexion | Vous semblez hors connexion. | oui + automatique au retour du réseau |
| HTTP 429 | Le service est très sollicité. | oui, jamais automatique |
| HTTP 404 | Ces données ne sont plus publiées à cette adresse. | non |
| HTTP 401, 403 | Ces données ne sont pas accessibles publiquement. | non |
| HTTP 400, source mal configurée | Cet affichage n'a pas pu être construit. | non |

- \`error-message="..."\` sur la source remplace la phrase usager (le détail technique reste replié).
- Un \`dsfr-data-kpi\` en panne garde une forme COMPACTE, à la hauteur de sa tuile (#1222) : « — » à la
  place du chiffre, son libellé, et une phrase courte selon la cause (« Chiffre momentanément
  indisponible », « Vous semblez hors connexion », « Le service est très sollicité », « Ce chiffre
  n'est plus publié à cette adresse », « Ce chiffre n'est pas accessible publiquement », « Ce chiffre
  n'a pas pu être affiché ») ou celle de \`error-message\`. Jamais un nombre : ni 0, ni l'ancien
  chiffre. Les autres blocs (graphique, jauge, liste, podium, display) gardent l'encart complet.
  Une valeur ABSENTE des données (null) n'est pas une panne : « — » et le libellé, sans phrase.
- \`source-page="https://…"\` sur la source : adresse de la page PUBLIQUE des données (la page du
  jeu sur le portail du producteur, pas l'adresse d'API). Sur des données introuvables (404, 410)
  seulement, les blocs et le bandeau proposent le lien « Consulter la page de ces données ». Sans
  l'attribut, aucun lien : rien n'est déduit de \`base-url\`, \`dataset-id\` ou \`resource\`. Seule une
  adresse http(s) ou relative est admise.
- \`<dsfr-data-source-status source="id">\` en haut du contenu dit la panne UNE fois par source, avec
  le seul bouton « Réessayer » : les blocs de cette source gardent leur message, sans bouton. Sans
  \`source\`, il suit toutes les sources de la page. Il n'affiche rien tant que tout va bien.
- Sans bandeau, chaque bloc en erreur porte son propre « Réessayer » (dans une tuile de KPI : un
  bouton compact, et « Détails » replié à la suite de la phrase). Avec le bandeau, la tuile de KPI
  n'a ni bouton, ni lien, ni détail.
- PAR DÉFAUT, aucun bloc ne garde à l'écran une ligne du dernier chargement (#1288) — sans date,
  elle serait prise pour le chiffre du jour :
  - \`dsfr-data-a11y\` retire son tableau et désactive « Télécharger en CSV » (aucun fichier ne
    sort) : « Données momentanément indisponibles. Le tableau et le téléchargement reviendront avec
    les données. » ;
  - \`dsfr-data-map-layer\` se vide (formes, grappes, carte de chaleur, légende, clones des
    encarts). Plus rien de tracé : le message de panne est centré sur la carte, dont le fond reste
    manipulable. Une autre couche trace encore : une ligne en bas de carte, « Couche « Bornes de
    recharge » : données momentanément indisponibles. » — le nom vient du \`label\` de la couche,
    sinon de sa légende : poser \`label\` sur chaque couche d'une carte à plusieurs sources ;
  - \`dsfr-data-list\` et \`dsfr-data-display\` en pagination serveur : un changement de page
    refusé garde la page précédente et le dit (« La page 4 n'a pas pu être chargée. Vous consultez
    toujours la page 3. ») ; tout autre échec rend le message de panne, sans ligne ;
  - \`dsfr-data-facets\` et \`dsfr-data-search\` sont désactivés (« Filtres momentanément
    indisponibles. »), compteurs et compte de résultats masqués ; la sélection et le terme posés
    sont gardés et s'appliquent de nouveau au retour des données. Ils restent actifs sur un HTTP 400
    (le filtre posé peut être la cause du refus) ;
  - \`dsfr-data-repeat\` retire ses lignes (et les sources scopées de \`scopes\`) et rend le
    message de panne à leur place ; elles sont recréées au chargement réussi.
  Ces phrases suivent la cause du tableau ci-dessus et \`error-message\`. Pendant un nouvel essai,
  tableau équivalent, carte et filtres gardent leur rendu de panne jusqu'au résultat.
- LE DERNIER RELEVÉ, SUR DEMANDE (#1288) : \`stale-if-error="<secondes>"\` sur la source. Pendant
  une panne PASSAGÈRE (service indisponible, hors connexion, service très sollicité, réponse
  bloquée), les blocs gardent leurs derniers chiffres, atténués, sous l'étiquette « Non actualisé »
  et l'heure de leur relevé — celle où la page les a reçus :
  - KPI : le chiffre reste, « Relevé à 14 h 32 · non actualisé » sous le libellé, filet pointillé,
    ni couleur de seuil ni tendance ; graphique (cadre officiel compris), liste, fiches, podium :
    mention « Chiffres relevés aujourd'hui à 14 h 32. » au-dessus ; carte : formes grises à contour
    pointillé sur TOUTE la carte, ligne « Points relevés aujourd'hui à 14 h 32. » (avec plusieurs
    couches : « Couche « Bornes de recharge » : points relevés… » — poser \`label\` sur chaque
    couche) ; tableau équivalent : légende visible et datée, export CSV PERMIS avec un bouton et un
    nom de fichier datés (\`données_relevé-2026-10-13-14h32.csv\`), contenu brut inchangé ;
  - un autre jour que celui du relevé : « le 12 octobre à 18 h 05 », jamais « hier » ;
  - la valeur EST la durée maximale, comptée depuis le relevé : passé ce délai, le bloc revient de
    lui-même au message de panne. Pas de valeur par défaut, pas de relevé sans durée ;
  - JAMAIS de relevé quand : l'attribut est absent ; les données sont introuvables (404, 410),
    l'accès restreint (401, 403) ou la page mal réglée ; l'appel en échec n'est pas celui qui a
    produit les chiffres (filtre, page, tri ou emprise \`bbox\` changés) ; rien n'a encore été reçu
    (page ouverte pendant la panne). Les filtres restent désactivés pendant la panne ;
  - en pagination ou tri SERVEUR, la page affichée reste et les autres sont neutralisées ;
  - le bandeau dit alors « Une partie des chiffres de cette page n'a pas pu être actualisée » ;
  - À POSER sur un jeu qui change peu (recensement, budget voté, référentiel). À NE PAS POSER sur
    une donnée qui sert à agir tout de suite (prix, stock, places libres, alerte) : un tiret y
    trompe moins qu'une valeur d'il y a une heure.
- L'événement \`dsfr-data-error\` et la trace console ne changent pas : le code HTTP reste dans
  \`error.message\`.
- PENDANT la panne, les lignes du dernier chargement réussi ne sont pas jetées, mais elles ne
  passent plus pour à jour (#1272) : \`getData()\` rend \`null\` (une requête, une jointure… rendent
  \`[]\`), \`DsfrData.getDataCache(id)\` rend \`undefined\`, et aucun transformateur ne recalcule
  dessus. Pour les lire quand même — un script qui veut afficher « dernières données connues » —,
  une seule voie, qui donne toujours la date avec les lignes :
  \`element.getLastKnownData()\` ou \`DsfrData.getLastKnownData(id)\` →
  \`{ data, loadedAt, stale: { since, cause, originId } }\`. \`cause\` est celle du tableau ci-dessus
  (\`service-indisponible\`, \`hors-connexion\`, \`service-sollicite\`, \`donnees-introuvables\`,
  \`acces-restreint\`, \`page-mal-reglee\`, \`reponse-bloquee\`). Le marquage se lève au premier
  chargement réussi. Sans \`stale-if-error\`, aucun composant n'affiche ces lignes périmées ; avec,
  seuls les composants d'affichage les lisent — \`getData()\` et \`getDataCache\` rendent toujours
  vide pendant la panne.

\`\`\`html
<dsfr-data-source-status source="prix"></dsfr-data-source-status>
<dsfr-data-source id="prix" api-type="opendatasoft" base-url="https://data.economie.gouv.fr"
  dataset-id="prix-carburants" error-message="Les prix sont en cours de mise à jour."
  source-page="https://data.economie.gouv.fr/explore/dataset/prix-carburants/">
</dsfr-data-source>
<dsfr-data-kpi source="prix" valeur="avg:prix" label="Prix moyen"></dsfr-data-kpi>

<!-- Un jeu qui change peu : ses derniers chiffres restent une heure, datés, pendant une panne -->
<dsfr-data-source id="recensement" api-type="opendatasoft" base-url="https://data.economie.gouv.fr"
  dataset-id="populations-legales" stale-if-error="3600">
</dsfr-data-source>
<dsfr-data-kpi source="recensement" value="population:sum" label="Population"></dsfr-data-kpi>
\`\`\`` +
      reference('dsfr-data-source') +
      reference('dsfr-data-source-status'),
  },

  dsfrDataQuery: {
    id: 'dsfrDataQuery',
    name: 'dsfr-data-query',
    description: 'Filtrage, agrégation et tri declaratif des données',
    trigger: [
      'filtre',
      'filtrer',
      'grouper',
      'agréger',
      'trier',
      'transformer',
      'query',
      'requête',
      'top',
      'moyenne',
      'somme',
      'compter',
      'seulement',
      'uniquement',
      'plus de',
      'moins de',
      'departement',
      'region',
      'dans le',
      'pour le',
    ],
    content:
      `## <dsfr-data-query> - Transformation de données

Composant invisible qui transforme les données recues d'une source (dsfr-data-source
ou dsfr-data-normalize). Filtre, groupe, agrégé et trie de facon declarative.
Ne fait aucun fetch HTTP — les données transitent via le data-bridge.
Peut s'enchainer : un dsfr-data-query peut etre la source d'un autre dsfr-data-query.

### Pattern recommande : source -> query -> chart
\`\`\`html
<!-- 1. dsfr-data-source récupéré les données -->
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.opendatasoft.com" dataset-id="mon-dataset"
  select="sum(population) as total, region" group-by="region">
</dsfr-data-source>
<!-- 2. dsfr-data-query transforme (tri, limite) -->
<dsfr-data-query id="data" source="src" order-by="total:desc" limit="10"></dsfr-data-query>
<!-- 3. dsfr-data-chart affiche -->
<dsfr-data-chart source="data" type="bar" label-field="region" value-field="total"></dsfr-data-chart>
\`\`\`

### Format des données
Entree : tableau d'objets plats (fourni par dsfr-data-source ou un autre dsfr-data-query).
Sortie : tableau d'objets plats, transforme selon les attributs.
Apres agrégation, les champs sont nommes automatiquement : \`champ__fonction\`
(ex: \`population__sum\`, \`prix__avg\`).

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique |
| source | String | \`""\` | oui | ID de la dsfr-data-source ou dsfr-data-query parente |
| where | String | \`""\` | non | Filtres (voir syntaxe ci-dessous) |
| filter | String | \`""\` | non | Alias de where (compatibilite) |
| group-by | String | \`""\` | non | Champs de groupement (separes par virgule) |
| explode | String | \`""\` | non | Champs multivalués (tableaux) à éclater avant le regroupement (#736). Doivent figurer dans \`group-by\`. Force le regroupement côté client. |
| aggregate | String | \`""\` | non | Agrégations : \`"champ:fonction"\` ou \`"champ:fonction:alias"\` |
| share-by | String | \`""\` | non | Partition de \`share\` / \`share_percent\` (AM-110) : champs, séparés par virgule, AU SEIN DESQUELS la part est calculée (\`share-by="annee, question"\` → les parts de chaque couple somment à 100 %). Avec un \`group-by\`, chaque champ doit y figurer. Sans l'attribut, la part reste celle du total. Jamais délégué. |
| order-by | String | \`""\` | non | Tri : \`"champ:asc"\` ou \`"champ:desc"\`. **Omettre cet attribut preserve l'ordre source** (ordre de premiere apparition apres group-by) — utile pour les mois en lettres, jours de la semaine, ou toute série déjà ordonnee en amont. |
| limit | Number | \`0\` | non | Limite de resultats (0 = illimite) |
| require-where | Boolean | \`false\` | non | N'émettre aucune ligne tant qu'aucun filtre n'est posé (#690) : l'état \`idle\` descend jusqu'aux afficheurs. Compte comme filtre le \`where\`/\`filter\` de cette requête, ou toute clause reçue par commande. |

> dsfr-data-query est un pur transformateur de données. Utilisez dsfr-data-source pour le fetch HTTP.
> Le where de query est colon-only : la syntaxe ODSQL ne s'utilise que sur le where de dsfr-data-source.
> Les attributs \`transform\`, \`server-side\` et \`page-size\` n'existent PAS sur dsfr-data-query
> (transform et page-size se configurent sur dsfr-data-source).

### Relais de commandes (automatique)
dsfr-data-query transfere TOUJOURS les commandes des composants en aval vers la
source amont (dsfr-data-source) — aucun attribut a poser. Utile pour les gros
datasets avec une source \`server-side\`.

Les composants en aval pointent sur le dsfr-data-query :
- \`dsfr-data-list\` envoie \`{ page }\` pour la pagination
- \`dsfr-data-search server-search\` envoie \`{ where }\` pour la recherche
- \`dsfr-data-list server-sort\` envoie \`{ orderBy }\` pour le tri

### Operateurs de filtre
Format : \`"champ:operateur:valeur"\`
Multiples filtres separes par virgule (logique ET) :
\`where="population:gte:10000, region:in:IDF|OCC"\`

| Operateur | Description | Exemple |
|-----------|-------------|---------|
| eq | Egal | \`"status:eq:active"\` |
| neq | Different (une valeur absente n'est ni egale ni differente : ecartee) | \`"type:neq:brouillon"\` |
| gt | Strictement superieur | \`"prix:gt:100"\` |
| gte | Superieur ou egal | \`"population:gte:10000"\` |
| lt | Strictement inferieur | \`"score:lt:50"\` |
| lte | Inferieur ou egal | \`"age:lte:30"\` |
| contains | Contient : SOUS-CHAINE, n'importe ou dans la valeur (casse ignoree, accents respectes) | \`"nom:contains:paris"\` |
| notcontains | Ne contient pas (meme sous-chaine ; garde les valeurs absentes) | \`"email:notcontains:spam"\` |
| in | Dans la liste (separateur \\|) | \`"region:in:IDF\\|OCC\\|BRE"\` |
| notin | Pas dans la liste (garde les valeurs absentes) | \`"status:notin:archive\\|supprime"\` |
| isnull | Valeur absente (null ou champ manquant ; une chaine vide est une valeur) | \`"email:isnull"\` |
| isnotnull | N'est pas vide | \`"telephone:isnotnull"\` |

**\`contains\` / \`notcontains\` sont une SOUS-CHAINE, partout (#1285)** : \`nom:contains:tation\`
trouve « alimentation », quel que soit le fournisseur. C'est la bibliotheque qui dit ce que le
filtre retient, pas le serveur.

⚠️ **Sur une source Opendatasoft, \`contains\` / \`notcontains\` sont calcules dans le navigateur**,
jamais par le portail : son \`like\` compare des MOTS, pas une sous-chaine (\`like "%aliment%"\`
rend 0 ligne pour 14 366 « alimentation », mesure ; il ne trouve qu'un mot entier, ou un debut de
mot avec \`like "alim*"\`). Consequences a connaitre AVANT de generer :
- les autres clauses du meme filtre (\`eq\`, \`in\`, comparaisons) partent toujours au portail ; la
  source charge tout ce qu'elles laissent passer, dans la limite de \`max-records\` (1 000 par
  defaut ; au-dela la troncature est signalee) — pour un grand jeu, poser \`fetch-mode="export"\` et
  \`max-records\` a la taille du jeu, ou resserrer le filtre par une egalite ;
- \`group-by\` n'est plus delegue quand le filtre porte un \`contains\` (il est calcule dans le
  navigateur, sur les lignes filtrees) ;
- derriere une source \`server-side\` (une page), ou a cote de \`dsfr-data-facets server-facets\`,
  c'est une ERREUR DE CONFIGURATION (\`data-dsfr-config-error\`), qui dit quoi ecrire : retirer
  \`server-side\` / \`server-facets\`, remplacer la clause par une egalite (\`eq\`, \`in\`) quand la
  valeur est connue, ou, pour une saisie du visiteur, \`dsfr-data-search\` — en \`server-search\` ou
  en mode \`context\` (recherche du portail, par debut de mot : une recherche n'est pas un filtre
  \`contains\`, elle est confiee au moteur du portail et reste compatible avec \`server-side\` et
  \`server-facets\`).
Ne JAMAIS ecrire \`champ like "%x%"\` dans le \`where\` ODSQL d'une source pour « contient » : le
portail n'y lit pas une sous-chaine.

**Tabular et Grist (#1285, lot 2)** : \`contains\` reste confie a leur \`LIKE\` SQL, et chaque
caractere de la valeur y vaut pour lui-meme — \`%\`, \`_\` et \`\\\` sont echappes par la bibliotheque
(\`nom:contains:50%\` trouve « 50% », pas « 500 »). Deux clauses y sont calculees DANS LE NAVIGATEUR,
avec les memes consequences que sur Opendatasoft (\`max-records\`, erreur de configuration derriere
\`server-side\` ou \`server-facets\`) :
- \`notcontains\`, sur les deux : le \`NOT LIKE\` du serveur ecarterait les lignes dont la valeur est
  ABSENTE, que le filtre garde ;
- sur Tabular, un \`contains\` dont la valeur porte \`*\` : l'API le lit comme un joker.
Cela vaut aussi pour le \`where\` ecrit sur une source Tabular ou Grist. Pour paginer au serveur un
tableau filtre par « ne contient pas », ecrire plutot la liste des valeurs gardees (\`in\`).

**Negations et valeurs absentes (#1312)** : \`neq\` ECARTE une valeur absente (null, champ
manquant), \`notin\` et \`notcontains\` la GARDENT ; une chaine vide est une valeur. Une negation
n'est confiee au serveur que s'il fait le meme sort aux absents. Sur Tabular, \`notin\` est donc
calcule dans le navigateur (le \`not.in\` de l'API ecarte les absents) — memes consequences que
\`notcontains\`, erreur de configuration derriere \`server-side\` : pour paginer au serveur, ecrire la
liste des valeurs gardees (\`in\`). \`neq\` y part en \`__differs\` + \`__isnotnull\`, et sur Grist
\`notin\` part en \`(champ IS NULL OR champ NOT IN (…))\`.

**Qui calcule chaque clause de texte, par fournisseur** (ADR-159 ; meme tableau que
docs/ARCHITECTURE.md, tenu par un test). « serveur » : l'API calcule, avec sa casse et ses accents ;
« navigateur » : la source calcule (sous-chaine, casse ignoree, accents respectes) sur les lignes que
le reste du filtre laisse passer, sous \`max-records\`, et \`server-side\`, un agregat pose sur la
source ou \`server-facets\` voisin deviennent une ERREUR DE CONFIGURATION.

| Clause ou usage | Opendatasoft | Tabular | Grist |
|---|---|---|---|
| \`contains\` (\`champ:contains:aliment\`) | navigateur : le \`like\` du portail compare des mots | serveur : \`ilike\`, \`\\\` \`%\` \`_\` échappés | serveur : \`LIKE ? ESCAPE '\\'\`, \`\\\` \`%\` \`_\` échappés |
| \`contains\`, valeur à étoile (\`champ:contains:a*b\`) | navigateur | navigateur : l'API lit \`*\` comme un joker | serveur |
| \`notcontains\` (\`champ:notcontains:aliment\`) | navigateur | navigateur : \`NOT ILIKE\` écarte les valeurs absentes | navigateur : \`NOT LIKE\` écarte les valeurs absentes |
| \`neq\` (\`champ:neq:archive\`) | serveur : \`!=\` écarte les valeurs absentes, comme le navigateur | serveur : \`__differs\` et \`__isnotnull\` (\`__differs\` seul garde les valeurs absentes) | serveur : \`!=\` écarte les valeurs absentes, comme le navigateur |
| \`notin\` (\`champ:notin:archive\`) | serveur : \`NOT … in (…)\` garde les valeurs absentes, comme le navigateur | navigateur : \`not.in\` écarte les valeurs absentes | serveur : \`(champ IS NULL OR champ NOT IN (…))\` garde les valeurs absentes |
| \`gt\` \`gte\` \`lt\` \`lte\` | serveur | serveur | serveur : \`(champ != '' AND champ < ?)\` écarte une case Text vide, que SQLite range avant tout texte (#1321) ; borne numérique sur une colonne Text, Choice ou Any : navigateur, SQLite y comparerait des textes (#1325) |
| \`eq\` \`in\` \`isnull\` \`isnotnull\` | serveur | serveur | serveur |
| casse, clause confiée | sans objet | ignorée | ignorée pour les lettres ASCII seulement (\`É\` n'est pas \`é\`) ; sous \`gt\` \`lt\`, ordre par octets (\`a\` après \`B\`), toléré comme les accents (ADR-159, 2026-10-15) |
| accents, clause confiée | sans objet | respectés | respectés |
| recherche de \`dsfr-data-search\` en mode \`context\` | serveur : \`search(champ, "q")\`, début de mot, casse et accents ignorés | serveur : \`champ:contains:q\`, sous-chaîne, accents respectés ; terme à étoile : navigateur | serveur : \`champ:contains:q\`, sous-chaîne, casse ASCII ignorée, accents respectés |

**Champs multiples — un OU entre champs (#1026)** : \`"nom|commune:contains:martin"\` applique le
MÊME opérateur et la MÊME valeur à plusieurs champs ; la ligne passe dès qu'UN champ satisfait la
clause. Les clauses entre elles restent en ET : \`where="nom|commune:contains:martin, dept:eq:75"\`.
\`|\` sépare les champs AVANT le premier \`:\`, les valeurs d'un \`in\` APRÈS le second. C'est le seul
OU de la grammaire (pas de clause \`or(...)\` générale). Traduction serveur : Tabular
\`or=(nom__contains.martin,commune__contains.martin)\` (une seule clause multi-champs par requête,
valeur sans \`,\` \`.\` \`(\` \`)\` \`"\` \`&\`, pas de \`in\`/\`notin\`), Opendatasoft et Grist
\`(… OR …)\` (sauf \`contains\` / \`notcontains\` sur Opendatasoft, calcules dans le navigateur,
#1285) ; INSEE et les sources sans adaptateur filtrent dans le navigateur.

**Champs tableau (#953, ex-#842)** : \`eq\` / \`neq\` / \`in\` / \`notin\` regardent DANS le tableau.
\`tags:eq:urgent\` retient une ligne dont \`tags\` vaut \`["urgent","social"]\`, exactement comme
\`value="count:tags:urgent"\` de dsfr-data-kpi la compte, et comme le portail la retient quand la
clause lui est déléguée. La règle exacte côté client :

\`\`\`
eq(valeur, v) = (valeur est un tableau ET un de ses éléments vaut v)
                OU String(valeur) === String(v)
\`\`\`

Le second terme est un repli textuel que le portail n'a pas (\`["a","b"]\` matche \`"a,b"\` en local,
le portail rend 0) : il est gardé pour que \`eq\` / \`in\` ne puissent que gagner des correspondances.
\`neq\` / \`notin\` en sont la négation, donc eux en perdent — le portail fait pareil (son \`!=\` est la
négation stricte de son \`=\`, valeurs nulles exclues des deux côtés).

Mesuré le 2026-09-19 sur deux portails et deux endpoints — \`keyword\` du catalogue de
data.economie.gouv.fr, \`themes_attendus\` de \`retours-formulaire-votre-avis-copie\` sur
data.education.gouv.fr (176 lignes, 21 nulles) : \`= "Elèves"\` → 124, \`!= "Elèves"\` → 31,
\`in ("Elèves","Finances")\` → 130, et le rendu texte complet du tableau → 0. Opendatasoft lit \`=\`
sur un champ multivalué comme un « contient ». C'est sur cette sémantique que le client est aligné,
et le chiffre ne dépend donc plus de l'endroit où la clause est évaluée.

⚠️ Ne PAS proposer \`tags:contains:urgent\` comme équivalent de \`eq\` : il cherche une sous-chaîne dans
\`String(tableau)\`, donc « non-urgent » y matche « urgent », et la recherche traverse la virgule
entre deux éléments. \`explode\` éclate un multivalué avant un \`group-by\`, ce n'est pas un filtre ;
une \`dsfr-data-facets\` sur le champ éclate et filtre correctement (#421) quand le filtre revient à
l'utilisateur. Le booléen dérivé par \`compute\`
(\`dsfr-data-normalize compute="a_urgent = when contains(tags,'urgent') then 1 else 0"\` puis
\`where="a_urgent:eq:1"\`) reste valide — utile quand on veut aussi REGROUPER par cette distinction,
le filtre portant alors sur un scalaire — mais il n'est plus NÉCESSAIRE pour filtrer un champ
tableau.

Pendant une version mineure, un avertissement de transition nomme en console le champ et la valeur
des lignes qui se mettent à compter, dédupliqué par couple champ/valeur.

**Catégories vides et parité ods-chart** : un group-by sur un champ partiellement
renseigné produit un groupe \`null\` (jamais \`""\`), que dsfr-data-chart libelle
« Non renseigné » (attribut \`empty-label\`). Rien n'est masqué par défaut. Pour
EXCLURE ces lignes comme le fait ods-chart, filtrer explicitement en amont :
\`where="champ:isnotnull"\` sur dsfr-data-query, ou \`where="champ is not null"\`
(ODSQL) sur dsfr-data-source.

### Champs multivalués (explode)
Une cellule tableau (\`besoins: ["audit", "formation"]\`, ChoiceList Grist, facette
multi-valeurs ODS) est ramenée en chaîne pour la clé de groupe : la COMBINAISON
« audit,formation » devient une modalité, alors que \`dsfr-data-facets\` éclate le même
champ et compte « audit » et « formation » séparément. Les deux composants branchés sur
le même champ donnaient donc des chiffres différents (#736).

\`explode="besoins"\` éclate le champ avant le regroupement : une ligne portant N valeurs
compte dans N groupes, et les modalités sont exactement celles de la facette du même champ.
Les éléments vides sont ignorés et une cellule sans aucune valeur (tableau vide, \`null\`)
ne produit AUCUNE ligne — pas de groupe « non renseigné », comme la facette n'a pas de
modalité vide.

Le compte est par ÉLÉMENT : une cellule qui répète un élément (\`["Patrimoine", "Patrimoine"]\`)
produit deux lignes, donc \`count\` 2 pour une seule ligne d'origine. C'est le seul écart avec
la facette du même champ, dont le compteur annonce des LIGNES (une ligne compte une fois par
valeur distincte). Sur un champ où le doublon est possible, \`count\` ne se lit pas « nombre de
lignes portant la valeur » : compter les identifiants distincts (\`aggregate="id:distinct"\`).

Le défaut reste l'ancien comportement (des chiffres publiés s'appuient dessus). Chaque
champ listé doit figurer dans \`group-by\` (sinon \`data-dsfr-config-error\` et champ ignoré),
et l'éclatement force le regroupement **côté client** : aucune API ne sait éclater un champ
multivalué. Sur un gros jeu, surveiller \`max-records\` (chiffre partiel silencieux). Sur une source
en \`server-side\`, qui ne livre qu'une page, la requête passe en erreur de configuration (#1242) :
retirer \`server-side\` de la source.

\`\`\`html
<dsfr-data-query id="par-besoin" source="orgs"
  group-by="besoins" explode="besoins" aggregate="id:count"
  order-by="id__count:desc">
</dsfr-data-query>
\`\`\`

### Fonctions d'agrégation
Format : \`"champ:fonction"\` ou \`"champ:fonction:alias"\`
Nommage automatique sans alias : \`champ__fonction\` (ex: \`population__sum\`)

| Fonction | Description | Exemple |
|----------|-------------|---------|
| count | Nombre d'elements | \`"id:count"\` |
| sum | Somme | \`"montant:sum"\` |
| avg | Moyenne | \`"prix:avg"\` |
| min | Minimum | \`"temperature:min"\` |
| max | Maximum | \`"score:max"\` |
| distinct | Nombre de valeurs distinctes (alias \`count-distinct\`) — null et chaîne vide exclus, \`75\` et \`"75"\` comptent pour une seule valeur | \`"commune:distinct"\` → colonne \`commune__distinct\` |
| running_sum | **Cumul** : une ligne par ligne de sortie, chacune portant la somme des précédentes (#738) | \`"montant:running_sum"\` → colonne \`montant__running_sum\` |
| diff | **Écart avec la ligne précédente**, inverse du cumul (#775) : retrouve le flux d'une série publiée déjà cumulée. Première ligne \`null\` | \`"cumul:diff"\` → colonne \`cumul__diff\` |
| share | **Part du total** (#926) : valeur de la ligne / somme de la colonne sur les lignes de sortie. FRACTION (0,334) | \`"lics__sum:share"\` → colonne \`lics__sum__share\` |
| share_percent | La même part **en points de pourcentage** (33,4), pour un axe de graphique | \`"lics__sum:share_percent"\` → colonne \`lics__sum__share_percent\` |

**Une absence n'est pas un zéro** (#301, #1198) : un groupe sans AUCUNE valeur numérique
rend \`null\` pour \`sum\`, \`avg\`, \`min\` et \`max\` (pas 0) ; \`count\` compte les lignes et
reste un nombre. Un afficheur rend \`null\` comme une absence (cellule vide, barre absente,
courbe interrompue), jamais comme un 0.

Délégation de \`distinct\` : ODS \`count(distinct champ)\`, Grist SQL \`COUNT(DISTINCT champ)\` ;
**Tabular ne le délègue pas** (calcul client sur les lignes reçues, warn console si l'API en
détient davantage — chiffre partiel derrière un \`max-records\` ou un \`limit\`).

### Cumul (running_sum, #738)
\`running_sum\` n'est pas une réduction de groupe mais une transformation **ordonnée** :
elle s'applique APRÈS \`order-by\`, sur les lignes de sortie, et garde une ligne par ligne
(elle ne replie donc jamais le jeu en une valeur unique comme les autres agrégats sans
\`group-by\`). Elle peut cumuler une colonne produite par le regroupement :

\`\`\`html
<!-- Ventes mensuelles, puis cumul depuis janvier -->
<dsfr-data-query id="cumul" source="ventes"
  group-by="mois"
  aggregate="montant:sum, montant__sum:running_sum"
  order-by="mois:asc">
</dsfr-data-query>
<!-- colonnes : mois, montant__sum, montant__sum__running_sum -->
\`\`\`

- **Sans \`order-by\`, le résultat n'a pas de sens** : le cumul suit l'ordre des lignes reçues,
  qui n'est pas un contrat. Un avertissement console le signale (pas une erreur : une source
  déjà triée en amont est légitime).
- **Jamais délégué au serveur** : aucune API du pipeline ne le traduit. Un \`group-by\` qui
  porte un cumul redescend donc entièrement côté client, sur les seules lignes rapatriées —
  surveiller \`max-records\` et \`limit\`.
- Le cumul n'existe pas sur \`dsfr-data-kpi\` (qui rend une valeur, pas une série) ni dans
  \`compute\` de \`dsfr-data-normalize\` (par ligne, sans inter-lignes — ADR-105).

### Écart avec la ligne précédente (diff, #775)
\`diff\` est l'inverse de \`running_sum\`, avec les mêmes règles (après \`order-by\`, jamais
délégué, avertissement sans \`order-by\`). Cas type : un compteur publié **déjà cumulé**
(vaccinations, inscriptions depuis l'ouverture), dont on veut le flux mensuel :

\`\`\`html
<dsfr-data-query id="flux" source="compteur"
  aggregate="total_cumule:diff" order-by="date:asc">
</dsfr-data-query>
<!-- colonne ajoutée : total_cumule__diff -->
\`\`\`

- **La première ligne vaut \`null\`, jamais 0** : un incrément inconnu n'est pas un incrément nul
  (le graphique la laisse vide, un \`sum\` aval l'exclut).
- Une valeur non numérique rend \`null\` pour sa ligne **et pour la suivante**, qui n'a pas de
  précédente connue : l'écart n'enjambe jamais un trou.

### Part du total (share / share_percent, #926)
Une **répartition** — « part des licences par typologie de communes » — se posait jusqu'ici en
deux sources, deux clés constantes (\`compute="k = 1"\`), un \`dsfr-data-join on="k"\` et une
division. \`share\` la donne en un attribut :

\`\`\`html
<dsfr-data-query id="repartition" source="licences"
  group-by="typologie"
  aggregate="lics:sum, lics__sum:share_percent:part">
</dsfr-data-query>
<!-- colonnes : typologie, lics__sum, part (33,4 · 36,0 · 19,7 · 10,9) -->
\`\`\`

- \`share\` rend une **fraction** (0,334), \`share_percent\` la même part **en points de
  pourcentage** (33,4). Sur un axe de graphique, prendre \`share_percent\` : une fraction
  dessinée sous un axe intitulé « % » y afficherait 0,33. Sur un \`dsfr-data-kpi\`
  \`format="pourcentage"\`, prendre \`share\` — le KPI met la fraction à l'échelle, comme le
  ratio de #673.
- **Le dénominateur est le total des lignes de SORTIE, avant \`limit\`.** Donc : une part est
  toujours une part de l'**ensemble filtré** (\`where\`, facettes, recherche, contexte
  déplacent le total — 33,4 % sans filtre, 16,3 % en Bretagne, et les deux sont justes ; le
  dire en page) ; et avec \`limit\`, **les parts ne somment pas à 100 %**, un top 10 montrant
  la part de chaque ligne dans le tout et non dans le top 10.
- **Trier sur la part** : \`order-by="part:desc"\` (ou \`lics__sum__share_percent:desc\` sans
  alias) trie les lignes de sortie sur la colonne calculée, avant \`limit\`. Ce tri-là reste
  toujours côté client : aucun serveur ne connaît la colonne. Même règle pour un cumul ou un
  écart (\`montant__running_sum\`, \`cumul__diff\`).
- **Une part suppose une partition** : chaque unité comptée une fois. Après \`explode\`, une
  ligne multivaluée compte dans N groupes et les parts dépassent 100 % — écrire alors « part
  des licences portant ce label », pas « répartition ».
- **Part AU SEIN D'UN GROUPE : \`share-by\`** (AM-110). « Part de chaque réponse parmi les
  répondants d'une question, une année donnée » : sans partition, la part se rapporte à toutes
  les lignes de sortie, les deux années et toutes les questions confondues. Poser
  \`share-by="annee, question"\` — le dénominateur devient la somme des lignes qui portent la
  même année ET la même question, et les parts de chaque couple somment à 100 % :

  \`\`\`html
  <dsfr-data-query id="parts" source="enquete"
    group-by="annee, question, reponse"
    aggregate="n:sum, n__sum:share_percent:part"
    share-by="annee, question">
  </dsfr-data-query>
  \`\`\`

  Ne PAS reconstruire la part par un second \`group-by\`, un \`dsfr-data-join\` et un
  \`compute\`. Règles : avec un \`group-by\`, chaque champ de \`share-by\` doit y figurer
  (sinon erreur de configuration, et la requête passe en erreur plutôt que d'émettre la part
  du total général) ; une valeur absente forme sa propre partition ; le dénominateur reste
  pris avant \`limit\` ; \`share-by\` s'applique à toutes les parts de \`aggregate\`, pas aux
  cumuls ; sans part dans \`aggregate\`, il est signalé et sans effet.
- Total nul ou valeur non numérique : \`null\`, jamais l'infini ni un zéro de complaisance.
- **Jamais délégué**, comme les cumuls : un \`group-by\` qui porte une part redescend
  entièrement côté client — relever \`max-records\` avant, sinon le dénominateur est tronqué
  sans que rien ne le montre (les parts somment quand même à 100 %).
- L'ordre des lignes est indifférent : pas d'\`order-by\` requis, pas d'avertissement.

Toute autre fonction (\`somme\`, \`moyenne\`, \`median\`…) est une **erreur de configuration**
visible (console + \`data-dsfr-config-error\`, composants aval en erreur) — jamais un 0 silencieux.
\`count-if\` est refusé : filtrer avec \`where\` puis \`champ:count\` (sur le KPI :
\`value="count:champ:valeur"\`).

### Exemples
\`\`\`html
<!-- Filtrer et trier -->
<dsfr-data-query id="filtered" source="raw-data"
  where="population:gt:5000"
  order-by="nom:asc"
  limit="10">
</dsfr-data-query>

<!-- Grouper et agréger -->
<dsfr-data-query id="stats" source="communes"
  group-by="region"
  aggregate="population:sum, population:count"
  order-by="population__sum:desc"
  limit="10">
</dsfr-data-query>

<!-- ODS : source + query + chart -->
<dsfr-data-source id="src" api-type="opendatasoft"
  dataset-id="mon-dataset"
  base-url="https://data.opendatasoft.com"
  select="sum(population) as total, region"
  where="population > 5000"
  group-by="region">
</dsfr-data-source>
<dsfr-data-query id="ods" source="src"
  order-by="total:desc" limit="15">
</dsfr-data-query>

<!-- Tabular : source + query + chart -->
<dsfr-data-source id="src" api-type="tabular"
  resource="RESOURCE_ID">
</dsfr-data-source>
<dsfr-data-query id="tab" source="src"
  group-by="departement"
  aggregate="population:sum"
  order-by="population__sum:desc">
</dsfr-data-query>

<!-- Grist : source + normalize + query -->
<dsfr-data-source id="src" api-type="grist"
  base-url="${PROXY_BASE_URL_EMBED}/grist-gouv-proxy/api/docs/DOC_ID/tables/TABLE/records"
  headers='{"Authorization":"Bearer API_KEY"}'>
</dsfr-data-source>
<dsfr-data-normalize id="flat" source="src" flatten="fields"></dsfr-data-normalize>
<dsfr-data-query id="data" source="flat"
  group-by="region" aggregate="population:sum"
  order-by="population__sum:desc">
</dsfr-data-query>

<!-- Chainabilite : un query comme source d'un autre -->
<dsfr-data-query id="actifs" source="raw" where="status:eq:active"></dsfr-data-query>
<dsfr-data-query id="top5" source="actifs" group-by="region" aggregate="montant:sum" order-by="montant__sum:desc" limit="5"></dsfr-data-query>

<!-- Server-side : recherche + pagination serveur ODS
     (server-side et page-size se posent sur la SOURCE ; le query relaie
      automatiquement les commandes page/where/orderBy) -->
<dsfr-data-source id="src" api-type="opendatasoft"
  dataset-id="rappelconso"
  base-url="https://data.economie.gouv.fr/api"
  server-side page-size="20">
</dsfr-data-source>
<dsfr-data-query id="q" source="src"></dsfr-data-query>
<dsfr-data-search id="s" source="q" server-search count></dsfr-data-search>
<dsfr-data-display source="q" pagination="20">
  <template><p>{{nom}}</p></template>
</dsfr-data-display>
\`\`\`` + reference('dsfr-data-query'),
  },

  dsfrDataNormalize: {
    id: 'dsfrDataNormalize',
    name: 'dsfr-data-normalize',
    description: 'Nettoyage et normalisation des données avant traitement',
    trigger: [
      'normaliser',
      'nettoyer',
      'renommer',
      'convertir',
      'normalize',
      'clean',
      'nettoyage',
      'normalisation',
      'grist',
      'airtable',
      'flatten',
      'aplatir',
      'nested',
      'ods v1',
      'records.fields',
      'replace-fields',
      'dimension codee',
      'code insee',
      'arrondir',
      'round',
      'decimales',
      'split',
      'multivalue',
      'multi-valeurs',
      'decouper',
      'group_concat',
      'fold',
      'replier',
      'colonnes oui/non',
      'colonnes booleennes',
      'compute',
      'colonne calculee',
      'colonnes calculees',
      'calculer une colonne',
      'recoder',
      'recodage',
      'tranche',
      'seuil',
      'when',
      'coalesce',
      'non renseigne',
      'annee d une date',
      'extraire l annee',
      'solde',
    ],
    content:
      `## <dsfr-data-normalize> - Normalisation de données

Composant invisible intermediaire qui nettoie et normalise les données avant traitement.
Se place entre <dsfr-data-source> et <dsfr-data-query> (ou directement avant une visualisation).

### Position recommandee
\`\`\`
dsfr-data-source -> dsfr-data-normalize -> dsfr-data-query -> dsfr-data-chart
\`\`\`
Normaliser AVANT dsfr-data-query permet aux filtres et agrégations de travailler sur des données propres
(evite les comparaisons string vs number).

### Format des données
Entree : tableau d'objets (fourni par dsfr-data-source ou un autre composant).
Sortie : même tableau avec valeurs nettoyees/renommees.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique. Sans cet attribut, dsfr-data-normalize ne se monte pas (log \`console.error\` + attribut \`data-dsfr-config-error\` sur l'element). |
| source | String | \`""\` | oui | ID de la source a ecouter |
| flatten | String | \`""\` | non | Clé du sous-objet a extraire au premier niveau. Utilise pour les APIs Grist, ODS v1, Airtable qui wrappent les données sous \`fields\`. Supporte la dot notation (\`data.attributes\`). |
| numeric | String | \`""\` | non | Champs a forcer en nombre (virgule-separes) : \`"population, surface"\`. Lecture STRICTE (#1200) : la valeur entiere doit etre un nombre (decimale francaise, milliers, symbole final \`%\` \`€\` acceptes), sinon \`null\` — \`"2026-09-25"\` ou \`"75A"\` ne valent plus 2026 ni 75 |
| numeric-prefix | String | \`""\` | non | Champs dont on lit EXPRES le nombre de tete : \`"1922-1930"\` → 1922, \`"vers 1880"\` → \`null\` (#1200). Pour une periode ou un code dont seul le debut est un nombre |
| numeric-auto | Boolean | \`false\` | non | Detection et conversion auto des champs numériques |
| rename | String | \`""\` | non | Renommage : \`"ancien:nouveau \\| ancien2:nouveau2"\` (pipe-separe) |
| trim | Boolean | \`false\` | non | Supprime les espaces en debut/fin des clés ET valeurs string |
| strip-html | Boolean | \`false\` | non | Supprime les balises HTML des valeurs string |
| replace | String | \`""\` | non | Remplace des valeurs globalement : \`"N/A: \\| n.d.: \\| -:0"\` (pipe-separe). Egalite stricte sur la FORME CHAINE de la valeur entiere, pas de regex : une colonne numerique ou booleenne est concernee aussi (#730). Un \`:\` littéral dans le pattern s'échappe en \`%3A\` (\`%7C\`, \`%2C\`, \`%25\` idem) : \`"10%3A00:10h"\`. |
| replace-fields | String | \`""\` | non | Remplacement cible par champ : \`"CHAMP:ancien:nouveau \\| CHAMP2:a:n"\` (pipe-separe). Ne remplace que dans le champ specifie. Egalite stricte sur la forme chaine de la valeur : \`replace-fields="annee:2024:2024-2025"\` fonctionne sur une colonne numerique (#730). Un \`:\` littéral dans le pattern s'échappe en \`%3A\` : \`"h:10%3A00:10h"\`. Pas de regex : pour un recodage plus riche (sous-chaine, annee d'une date), utiliser \`compute\` avec \`replace()\` ou \`year()\`. |
| split | String | \`""\` | non | Decoupe des champs multivalues (chaine avec separateur) en vrais tableaux : \`"Axes:\\|, Cibles:;"\` (entrees separees par virgule, \`champ:sep\`, separateur par defaut = virgule). Elements trimes, vides ecartes, chaine vide = tableau vide. Les facettes affichent alors une valeur par element au lieu d'un bouton combine « a\\|b ». |
| round | String | \`""\` | non | Arrondit des champs numériques : \`"montant, prix"\` (0 decimales) ou \`"taux:2, score:1"\` (decimales explicites) |
| lowercase-keys | Boolean | \`false\` | non | Met toutes les clés en minuscules |
| fold | String | \`""\` | non | Replie des colonnes booléennes parallèles (une colonne Oui/Non par modalité) en UN champ tableau : \`"handicap_*:handicaps"\` (entrees separees par virgule, \`motif:cible\`, joker \`*\` en debut ou en fin de motif seulement, ou nom exact ; plusieurs motifs peuvent viser la meme cible). Le tableau contient les noms des colonnes vraies (Oui/Non, 1/0, true/false, X/vide via \`toBoolean\`), etiquetees par la partie variable du motif (\`handicap_moteur\` → « moteur ») ou le nom complet pour un motif exact. Colonnes sources conservees. |
| fold-drop | Boolean | \`false\` | non | Avec \`fold\` : retire les colonnes sources repliees du resultat. |
| compute | String | \`""\` | non | Colonnes calculees (ligne a ligne, en dernier). Format \`"cible = expression; cible2 = expr2"\`. Arithmetique \`+ - * /\`, concatenation texte (\`+\` avec litteraux 'entre quotes'), parentheses, fonctions en liste blanche (\`year month day round abs floor ceil sqrt lower upper trim len left substr concat replace coalesce is_null is_empty join contains element_at array_min array_max\`), conditions \`when COND then EXPR … else EXPR\` (\`else\` obligatoire), comparaisons \`= != < <= > >=\`, \`and or not\`, litteraux \`null true false\`. Ex: \`"solde = actif - passif; tranche = when montant >= 1000000 then 'Grand' else 'Petit'; type = coalesce(type_entreprise, 'Non renseigné'); annee = year(date_notification)"\`. Fonction inconnue ou \`when\` sans \`else\` = erreur de configuration (console + \`data-dsfr-config-error\`). Grammaire complete : section « Colonnes calculees » ci-dessous. Hors perimetre : valeurs agregees (query / kpi), ligne precedente, cumul. |

### Ordre d'execution des transformations
1. **flatten** — aplatit le sous-objet designe
2. trim — nettoie les espaces (clés et valeurs)
3. strip-html — supprime le HTML
4a. **replace-fields** — remplace les valeurs dans les champs specifies
4b. replace — remplace les valeurs globalement (tous les champs)
4c. **split** — decoupe les champs multivalues en tableaux (apres replace : un placeholder remplace par vide donne un tableau vide)
5. numeric / numeric-prefix / numeric-auto — conversion en nombres
6. **round** — arrondit les valeurs numériques
7. rename — renomme les clés
8. lowercase-keys — clés en minuscules
9. **fold** — replie les colonnes booléennes en un tableau (apres rename et lowercase-keys : les motifs se lisent sur les noms finaux, qui servent d'etiquettes — \`rename="handicap_moteur:handicap_Moteur"\` donne « Moteur »)
10. **compute** — colonnes calculees (en dernier, sur valeurs déjà typees : \`valeur * 100\` voit un nombre, \`a + ' / ' + b\` concatene ; un tableau issu de \`fold\` y est disponible)

### Separateurs
- \`numeric\` : champs separes par virgule
- \`rename\` et \`replace\` : paires separees par \`|\`, clé et valeur separees par \`:\`
  Le \`:\` separe le pattern de sa valeur de remplacement (valeur vide = suppression).
- \`replace-fields\` : paires separees par \`|\`, format \`CHAMP:pattern:remplacement\` (les 2 premiers \`:\` sont des delimiteurs, le remplacement peut contenir des \`:\`).
- Echappement percent (\`rename\`, \`replace\`, \`replace-fields\`, meme convention que \`where\`) : un \`:\` littéral s'ecrit \`%3A\`, \`|\` → \`%7C\`, \`,\` → \`%2C\`, \`%\` → \`%25\`. Decode APRES le decoupage sur les separateurs : \`replace-fields="h:10%3A00:10h"\` recrit « 10:00 » en « 10h ». Aucune regex n'est acceptee (surface ReDoS) : au-dela de l'egalite stricte, passer par \`compute\` (\`replace(s, 'a', 'b')\` littéral, \`year(date)\`).
- \`split\` : entrees separees par virgule, format \`champ:separateur\` (le separateur peut etre \`|\`, \`;\`, \` / \`… ; absent = virgule). Ne pas utiliser \`|\` entre les entrees : c'est le separateur le plus courant a decouper.
- \`fold\` : entrees separees par virgule, format \`motif:cible\` (\`*\` en debut ou en fin du motif seulement ; un motif au joker mal place est signale en console + \`data-dsfr-config-error\` et ignore, les autres s'appliquent).

### Colonnes calculees : compute (fonctions, when / then / else)

\`compute\` s'execute en dernier, sur les valeurs deja typees par \`numeric\` / \`round\` /
\`rename\`. Une assignation suivante peut relire une colonne calculee avant elle. Tout
est **par ligne** : pour un agregat (somme, moyenne, distinct), passer par \`dsfr-data-query\`
ou \`dsfr-data-kpi\` ; pour l'affichage conditionnel d'un fragment, par les templates
(\`{{#if}}\`), pas par \`compute\`.

**Fonctions (liste blanche, appel \`f(a, b)\`)** — toute autre fonction est une erreur de
configuration, jamais une colonne vide :

| Famille | Fonctions | Notes |
|---------|-----------|-------|
| Dates | \`year(d)\`, \`month(d)\`, \`day(d)\` | Date ISO (\`2024-03-15\`, \`2024-03-15T10:00:00Z\`, \`2024-03\`) ou objet Date → nombre ; sinon \`null\` (une date \`15/03/2024\` n'est pas reconnue) |
| Nombres | \`round(x, n)\`, \`abs(x)\`, \`floor(x)\`, \`ceil(x)\`, \`sqrt(x)\` | \`n\` facultatif (0 par defaut) ; chaine numerique FR acceptee (\`"12,5"\`) ; non numerique → \`null\` ; \`sqrt\` d'un negatif → \`null\` (jamais NaN), \`sqrt(0)\` = 0 — pour un rayon de symbole proportionnel, dont l'AIRE doit suivre la valeur |
| Texte | \`lower(s)\`, \`upper(s)\`, \`trim(s)\`, \`len(s)\`, \`concat(a, b, …)\`, \`replace(s, 'de', 'vers')\` | \`replace\` est litteral (toutes les occurrences, pas de regex) ; \`null\` reste \`null\` sauf \`len\` (0) et \`concat\` (vide) |
| Sous-chaines | \`left(s, n)\`, \`substr(s, debut, n)\` | Positions comptees A PARTIR DE 1, comme SQL et ODSQL : \`left(siret, 9)\` = SIREN, \`substr(code_insee, 1, 2)\` = departement (outre-mer : trois caracteres, \`971\`…\`976\`). \`n\` facultatif dans \`substr\` (jusqu'au bout). Resultat toujours TEXTE ; un nombre est lu par sa forme texte, mais un code stocke en nombre a deja perdu ses zeros de tete. Valeur, position ou longueur absente → \`null\` ; longueur ≤ 0 ou debut au-dela de la fin → chaine vide ; \`substr(s, 0, 2)\` = erreur de configuration |
| Absence | \`coalesce(a, b, …)\`, \`is_null(x)\`, \`is_empty(x)\` | \`coalesce\` = premiere valeur non nulle (\`''\` compte comme une valeur) ; \`is_empty\` = null, \`''\` ou tableau vide |
| Tableaux | \`join(arr, ', ')\`, \`contains(arr_ou_texte, v)\` | \`contains\` sur tableau = egalite lache par element (comme \`in\`) ; sur texte = sous-chaine insensible a la casse (comme \`where contains\`) |
| Elements d'un tableau | \`element_at(arr, n)\`, \`array_min(arr)\`, \`array_max(arr)\` | \`element_at\` : rang compte A PARTIR DE 1 (comme \`substr\`, et comme \`element_at\` en SQL Spark / Trino), rang NEGATIF = depuis la fin (\`element_at(arr, -1)\` = dernier) ; element rendu tel quel. \`array_min\` / \`array_max\` : plus petit / plus grand element, elements absents ignores, comparaison NUMERIQUE si tous les elements sont numeriques (\`'950'\` avant \`'1050'\`), TEXTUELLE si aucun ne l'est (dates ISO), tableau MIXTE → \`null\` + avertissement console ; element rendu tel quel. Valeur qui n'est PAS un tableau (scalaire, texte « colle » \`'a;b'\`, null), tableau vide, rang hors bornes → \`null\` ; \`element_at(arr, 0)\` ou rang non entier = erreur de configuration |

**Lire UN element d'un champ tableau** (#1237) : \`principale = element_at(denominations, 1)\`
rend la denomination principale, sans \`explode\` ni jointure. Une cellule « collee »
(\`"1972 ; 1965 ; 1980"\`) n'est PAS un tableau : la decouper avec \`split\` dans le MEME
normalize (\`split\` s'execute avant \`compute\`) —
\`<dsfr-data-normalize split="datation:;" compute="premiere = array_min(datation)">\`.
Le premier element liste n'est pas le plus ancien : pour « le plus ancien poste », ecrire
\`array_min(prises_de_poste)\` (et \`year(array_min(prises_de_poste))\` pour son annee), pas
\`element_at(prises_de_poste, 1)\`. Ne PAS confondre avec les agregations \`min\` / \`max\` de
\`dsfr-data-query\`, qui reduisent des lignes, pas les elements d'une cellule.

**Tableau MIXTE** (\`"950 ; 1050 ; vers 1970"\`, des nombres ET du texte) : \`array_min\` /
\`array_max\` rendent \`null\` sur la ligne, avec un avertissement console — l'ordre du texte
repondrait « 1050 ». Nettoyer les elements en amont, en DEUX normalize chaines
(\`replace\` / \`replace-fields\` comparent la cellule entiere ; le \`replace()\` de \`compute\`
passe APRES \`split\` et rend un texte) :

\`\`\`html
<dsfr-data-normalize id="net" source="raw"
  compute="datation = replace(join(datation, ';'), 'vers ', '')"></dsfr-data-normalize>
<dsfr-data-normalize id="calc" source="net" split="datation:;"
  compute="premiere = array_min(datation)"></dsfr-data-normalize>
\`\`\`

\`join\` recolle un vrai tableau et laisse un texte tel quel : la recette vaut pour les deux.
Sur un VRAI tableau dont les valeurs fautives sont connues une a une,
\`replace-fields="datation:vers 1970:1970"\` suffit dans un seul normalize (element par
element, valeur exacte). **Colonne entierement vide** : si le champ ne porte aucun tableau
(cellule collee sans \`split\`), un avertissement console nomme le champ et le \`split\` a poser.

**Apostrophe dans un litteral** : elle s'ecrit DOUBLEE, comme en SQL et en ODSQL —
\`when libelle = 'J''en ai' then 1 else 0\`, \`region = 'Provence-Alpes-Côte d''Azur'\`. Pas
d'echappement par barre oblique (\`\\'\` ferme le litteral : erreur de configuration). Seule
l'apostrophe droite delimite ; une apostrophe typographique (’) des donnees s'ecrit telle quelle.
Ne PAS contourner par \`contains(champ, 'en ai')\`, qui matche aussi « Je n'en ai pas ».

**Conditions** : \`when COND then EXPR [when COND then EXPR]… else EXPR\`. La premiere
condition vraie gagne ; le \`else\` est **obligatoire**. Une condition combine des
comparaisons \`= != < <= > >=\` avec \`and\`, \`or\`, \`not\` (priorite : \`not\` > \`and\` > \`or\` ;
parentheses possibles). Un \`when\` peut s'imbriquer dans une arithmetique ou dans une
branche — le mettre entre parentheses quand il est suivi d'un operateur.

**Meme semantique que \`where\`, syntaxe infixe** : l'egalite est lache (nombre ↔ chaine
numerique : \`dept = 75\` matche \`"75"\`), mais une cellule VIDE n'egale jamais un nombre
(\`montant = 0\` ne classe pas les montants non renseignes en zero — tester \`is_empty\`
a part), \`< <= > >=\` comparent en nombre quand les deux cotes sont numeriques et en
texte sinon (dates ISO comprises), null / absent / vide ne matchent jamais une
comparaison d'ordre. **Arithmetique** \`- * /\` et moins unaire : un operande absent ou
non numerique rend \`null\` (jamais un 0 plausible : \`actif - passif\` avec \`passif\`
manquant rend \`null\`, pas \`actif\`), une division par zero rend \`null\` (jamais
\`Infinity\`) ; \`+\` concatene des qu'un cote n'est pas numerique. Correspondance :

| \`where\` (dialecte colon, attribut) | \`when\` (infixe, dans compute) |
|------|------|
| \`champ:eq:v\` | \`champ = 'v'\` ou \`champ = 75\` |
| \`champ:neq:v\` | \`champ != 'v'\` |
| \`champ:gt:n\` / \`gte\` / \`lt\` / \`lte\` | \`champ > n\` / \`>=\` / \`<\` / \`<=\` |
| \`champ:isnull\` / \`champ:isnotnull\` | \`is_null(champ)\` / \`not is_null(champ)\` (ou \`champ = null\` / \`champ != null\`) |
| \`champ:contains:v\` / \`notcontains\` | \`contains(champ, 'v')\` / \`not contains(champ, 'v')\` (équivalents sur du TEXTE seulement — voir ci-dessous) |
| \`champ:in:a\\|b\` / \`notin\` | \`champ = 'a' or champ = 'b'\` / \`not (…)\` |
| \`a:eq:1, b:eq:2\` (virgule = ET) | \`a = 1 and b = 2\` |

**Champs tableau (#953, ex-#842)** : \`=\` et \`!=\` regardent DANS le tableau —
\`when tags = 'urgent'\` est VRAI pour \`["urgent","social"]\`, exactement comme
\`contains(tags, 'urgent')\`, et comme le \`where\` \`tags:eq:urgent\` et le portail sur une clause
deleguee. \`!=\` en est la negation, donc faux sur cette meme ligne. La correspondance
\`champ:contains:v\` ↔ \`contains(champ, 'v')\` ci-dessus ne vaut TOUJOURS que sur du texte : sur un
tableau, l'operateur \`where\` \`contains\` cherche une sous-chaine dans \`String(tableau)\`
(« non-urgent » y matche « urgent ») la ou la fonction \`compute\` compare element par element —
pour filtrer un champ tableau, c'est \`champ:eq:v\` qu'il faut ecrire, pas \`champ:contains:v\`.
Le booleen derive (\`a_urgent = when contains(tags,'urgent') then 1 else 0\`, puis
\`where="a_urgent:eq:1"\` en aval) reste valide et garde un interet — le filtre final porte sur un
scalaire, regroupable et delegable — mais il n'est plus NECESSAIRE : depuis l'alignement de
l'egalite client sur celle du portail, un \`where\` pose directement sur le champ tableau rend le
meme compte qu'il soit delegue ou evalue dans le navigateur.

Garde-fous : aucun \`eval\`, seuls les champs de la ligne sont lisibles, expression bornee
en longueur (2000 caracteres) et en profondeur (32 niveaux). Les colonnes produites
apparaissent dans la trace du volet Diagnostic (« calculees (compute) : … » avec un exemple
de valeur).

\`\`\`html
<!-- Solde, tranche par seuils, valeur par defaut, annee d'une date -->
<dsfr-data-normalize id="calc" source="raw" numeric="actif, passif, montant"
  compute="solde = actif - passif;
           tranche = when montant >= 1000000 then 'Grand' when montant >= 100000 then 'Moyen' else 'Petit';
           type = coalesce(type_entreprise, 'Non renseigné');
           annee = year(date_notification)">
</dsfr-data-normalize>
<dsfr-data-query id="par-tranche" source="calc" group-by="tranche" aggregate="solde:sum"></dsfr-data-query>

<!-- Part en % arrondie, libelle compose, indicateur booleen -->
<dsfr-data-normalize id="calc" source="raw"
  compute="part_pct = round(part * 100, 1);
           libelle = concat(upper(code), ' - ', trim(nom));
           actif = when statut = 'A' and not is_empty(siret) then true else false">
</dsfr-data-normalize>

<!-- Sous-chaines : SIREN depuis un SIRET, departement depuis un code commune (outre-mer : 3 caracteres) -->
<dsfr-data-normalize id="calc" source="raw"
  compute="siren = left(siret, 9);
           dep = when left(code_insee, 2) = '97' then left(code_insee, 3) else left(code_insee, 2)">
</dsfr-data-normalize>

<!-- Recodage d'une liste (split) puis reconstitution -->
<dsfr-data-normalize id="calc" source="raw" split="risques:|"
  compute="nb_risques = len(risques); inondable = contains(risques, 'inondation'); risques_txt = join(risques, ', ')">
</dsfr-data-normalize>
\`\`\`

### Aplatir des données imbriquees (Grist, ODS v1, Airtable)

Certaines APIs renvoient chaque enregistrement sous la forme \`{id, fields: {…}}\`.
L'attribut \`flatten\` extrait les clés du sous-objet et les remonte au premier niveau,
rendant les données compatibles avec tous les composants (facettes, datalist, graphiques, KPI).

\`\`\`html
<!-- Grist -->
<dsfr-data-source id="raw"
  url="https://grist.example.com/api/docs/XXX/tables/MaTable/records"
  transform="records">
</dsfr-data-source>
<dsfr-data-normalize id="clean" source="raw" flatten="fields" trim numeric-auto></dsfr-data-normalize>

<!-- ODS v1 (legacy) -->
<dsfr-data-source id="raw-v1"
  url="https://data.gouv.fr/api/records/1.0/search/?dataset=mon-dataset&rows=100"
  transform="records">
</dsfr-data-source>
<dsfr-data-normalize id="clean-v1" source="raw-v1" flatten="fields" trim></dsfr-data-normalize>

<!-- Airtable -->
<dsfr-data-source id="airtable"
  url="https://api.airtable.com/v0/appXXX/Table"
  headers='{"Authorization": "Bearer pat..."}'
  transform="records">
</dsfr-data-source>
<dsfr-data-normalize id="clean-at" source="airtable" flatten="fields" trim></dsfr-data-normalize>
\`\`\`

### Exemples
\`\`\`html
<!-- Conversion numérique + renommage -->
<dsfr-data-source id="raw" url="https://api.fr/data" transform="results"></dsfr-data-source>
<dsfr-data-normalize id="clean" source="raw"
  numeric="population, budget"
  rename="pop_tot:Population totale | lib_dep:Departement"
  trim>
</dsfr-data-normalize>
<dsfr-data-query id="stats" source="clean" group-by="Departement" aggregate="population:sum"></dsfr-data-query>
<dsfr-data-chart source="stats" type="bar" label-field="Departement" value-field="population__sum"></dsfr-data-chart>

<!-- Grist : aplatir + nettoyer + forcer les types numériques -->
<dsfr-data-normalize id="clean" source="raw"
  flatten="fields"
  trim
  numeric="Montant_de_la_sanction_"
  rename="Montant_de_la_sanction_:Montant | Nom_de_l_entreprise:Entreprise">
</dsfr-data-normalize>

<!-- Nettoyage complet : trim + strip HTML + remplacement de valeurs vides -->
<dsfr-data-normalize id="propre" source="raw"
  trim
  strip-html
  replace="N/A: | n.d.: | -:0"
  numeric-auto>
</dsfr-data-normalize>

<!-- Arrondir des montants (supprimer les decimales) -->
<dsfr-data-normalize id="clean" source="raw"
  round="montant_investissement, montant_participation_etat">
</dsfr-data-normalize>

<!-- Arrondir a 2 decimales (taux) -->
<dsfr-data-normalize id="clean" source="raw" round="taux:2"></dsfr-data-normalize>

<!-- Normalisation des clés en minuscules -->
<dsfr-data-normalize id="lower" source="raw" lowercase-keys></dsfr-data-normalize>

<!-- Champs multivalues (group_concat SQL, CSV « a|b|c ») -> tableaux pour les facettes -->
<dsfr-data-normalize id="data" source="flat" split="Axes:|, Operateurs:|, Cibles:|"></dsfr-data-normalize>
<dsfr-data-facets id="filtres" source="data" fields="Axes, Operateurs" disjunctive="Axes"></dsfr-data-facets>

<!-- Colonnes booléennes paralleles (handicap_moteur, handicap_visuel, handicap_auditif,
     handicap_mental : Oui/Non) -> UN champ tableau « handicaps » filtrable par UNE facette.
     Sans fold, il faudrait une facette par colonne. fold-drop retire les colonnes d'origine. -->
<dsfr-data-normalize id="acces" source="raw" fold="handicap_*:handicaps" fold-drop></dsfr-data-normalize>
<dsfr-data-facets id="filtres" source="acces" fields="handicaps"></dsfr-data-facets>

<!-- INSEE Melodi : les libelles sont resolus automatiquement (#592).
     Les observations n'arrivent plus en codes SDMX : AGE vaut « De 25 a 49 ans »
     et non « Y25T49 », GEO vaut « Ain » et non « 2025-DEP-01 ». Le code d'origine
     reste disponible dans une colonne <DIMENSION>_CODE (AGE_CODE, GEO_CODE),
     a utiliser pour les filtres, les jointures et la synchronisation d'URL, qui
     veulent une valeur stable. Inutile donc de decoder a la main. -->
<dsfr-data-source id="raw" api-type="insee" base-url="https://api.insee.fr/melodi"
  dataset-id="DS_POPULATIONS_REFERENCE"
  where="POPREF_MEASURE:eq:PMUN, TIME_PERIOD:eq:2023"></dsfr-data-source>
<dsfr-data-chart source="raw" type="bar" x-field="AGE" y-field="OBS_VALUE"></dsfr-data-chart>

<!-- replace-fields ne sert plus qu'a un renommage sur mesure, par-dessus les
     libelles officiels (raccourcir un intitule pour un axe, par exemple) -->
<dsfr-data-normalize id="court" source="raw"
  replace-fields="AGE:De 25 a 49 ans:25-49"></dsfr-data-normalize>
\`\`\`` + reference('dsfr-data-normalize'),
  },

  dsfrDataFacets: {
    id: 'dsfrDataFacets',
    name: 'dsfr-data-facets',
    description: 'Filtres a facettes interactifs pour exploration de données',
    trigger: [
      'facette',
      'facets',
      'filtre interactif',
      'catégorie',
      'refinement',
      'exploration',
      'filtrer par',
    ],
    content:
      `## <dsfr-data-facets> - Filtres a facettes

Composant visuel intermediaire qui affiche des filtres interactifs (checkboxes) bases sur les valeurs
categoriques des données. Se place entre une source/normalize/query et les composants de visualisation.

### Position dans le pipeline
\`\`\`
dsfr-data-source -> dsfr-data-normalize -> dsfr-data-facets -> dsfr-data-chart / dsfr-data-list
\`\`\`
Les données filtrees sont redistribuees automatiquement aux composants en aval.

### Format des données
Entree : tableau d'objets (fourni par dsfr-data-source, dsfr-data-normalize ou dsfr-data-query).
Sortie : même tableau, filtre selon les selections de l'utilisateur.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique. Sans cet attribut, dsfr-data-facets affiche une alerte DSFR \`fr-alert--warning\` au lieu des facettes (et pose \`data-dsfr-config-error\` pour le debug). |
| source | String | \`""\` | oui | ID de la source a ecouter |
| fields | String | \`""\` | non | Champs a exposer comme facettes (virgule-separes). Vide = auto-detection |
| labels | String | \`""\` | non | Labels custom : \`"field:Label \\| field2:Label 2"\` (pipe-separe) |
| max-values | Number | \`6\` | non | Nb de valeurs visibles par facette avant "Voir plus" |
| disjunctive | String | \`""\` | non | Champs en mode multi-selection OU (virgule-separes) |
| sort | String | \`"count"\` | non | Tri des valeurs, grammaire \`critere:sens\` (comme order-by) : \`count:desc\` (défaut, plus frequent d'abord), \`count:asc\`, \`alpha:asc\` (A-Z), \`alpha:desc\` (Z-A). Raccourcis : \`count\` = count:desc, \`alpha\` = alpha:asc. **Par champ** (#741) : \`"annee:alpha:asc \\| categorie:count:desc"\` (pipe-separe, comme labels/display/span) — une facette d'annees rangee A-Z pendant qu'une facette de categories reste rangee par frequence, sans dupliquer le composant. Un champ non nomme garde le défaut ; l'entree \`"*:alpha"\` change ce défaut. \`-count\` / \`-alpha\` deprecies (warn console) — ne plus les generer |
| searchable | String | \`""\` | non | Champs avec barre de recherche (virgule-separes) |
| hide-empty | Boolean | \`false\` | non | Masquer les facettes avec une seule valeur |
| display | String | \`""\` | non | Mode d'affichage par facette : \`"field:select \\| field2:multiselect"\`. Modes : checkbox (défaut), select, multiselect, radio (dropdown a radios), radio-inline (radios visibles en ligne + « Tous ») |
| hide-counts | Boolean | \`false\` | non | Masquer les compteurs (N) a cote de chaque valeur de facette |
| weight-field | String | \`""\` | non | **Client uniquement** (#739). Champ numerique dont la SOMME remplace le nombre de lignes dans les compteurs : sur une table de mesures, \`weight-field="effectif"\` annonce la somme des effectifs au lieu de « 1 240 » releves. Le tri \`count\` porte alors sur cette somme, et le nombre est formate a la francaise. Une valeur non numerique pese zero. En mode \`server-facets\`, la somme n'existe pas dans la reponse /facets : les compteurs sont MASQUES, une erreur de configuration est posee et un avertissement DSFR est rendu — ne pas generer \`weight-field\` avec \`server-facets\` |
| url-params | Boolean | \`false\` | non | Active la lecture des parametres d'URL comme pre-selections de facettes |
| url-param-map | String | \`""\` | non | Mapping URL param -> champ : \`"r:region \\| t:type"\`. Si vide, correspondance directe |
| url-sync | Boolean | \`false\` | non | Synchronise l'URL quand l'utilisateur change les facettes (replaceState) |
| server-facets | Boolean | \`false\` | non | Active le mode facettes serveur ODS. Fetch les valeurs depuis l'API ODS /facets. Requiert une source dsfr-data-source api-type="opendatasoft" server-side (directement ou via un dsfr-data-query, qui relaie automatiquement). Sans fields, les facettes declarees par le jeu sont decouvertes au premier cycle (ODS : metadonnees du jeu ; Grist : colonnes Choice/ChoiceList) ; une facette de type date (valeurs par annee) est filtree par intervalle (#680, #676) |
| static-values | String | \`""\` | non | Valeurs de facettes pre-calculees en JSON : \`'{"region":["IDF","PACA"],"type":["Commune"]}')\`. Les selections envoient des commandes WHERE en colon syntax au dsfr-data-query. Compteurs masques automatiquement. Utile pour Tabular/Grist/generique qui n'ont pas d'API facettes serveur |
| span | String | \`""\` | non | **Largeur** des facettes sur la grille de 12 (#790) : \`"6"\` (global, 2/ligne), \`"4"\` (3/ligne), ou par facette \`"region:4 \\| type:6"\` (défaut 6 pour les non nommées). Pleine largeur sous 768 px |
| per-row | String | \`""\` | non | **Nombre** de facettes par ligne (1, 2, 3, 4, 6, 12) ; combinable avec \`span\` par facette (la facette nommée garde sa largeur) |
| cols | String | \`""\` | non | Ancien nom de \`span\`, même sens (une LARGEUR) — toujours accepté. Ne plus le générer : sur display et kpi-group, \`cols\` compte des éléments, d'où l'ambiguïté |
| context | String | \`""\` | non | Id d'un dsfr-data-context (#678, ADR-104) : la facette devient un filtre du contexte, un par champ. Le contexte diffuse a toutes ses sources cibles (au dialecte de chacune), porte l'URL (url-sync / url-params de la facette ignores) et alimente context-tags. Valeurs, compteurs et cascade restent calcules sur \`source\`. Vide = mode autonome (commande directe a \`source\`) |
| no-reset | Boolean | \`false\` | non | Masque le bouton local « Réinitialiser les filtres » (#679, #640) : a poser quand un context-tags clear-all fait office de « tout effacer », ou pour qu'une colonne de facettes ne change pas de hauteur a la premiere selection |

### Mode context (#678) — un select peuple depuis la donnee, avec cascade
\`\`\`html
<dsfr-data-context id="ctx" sources="src-charges src-produits" url-sync></dsfr-data-context>
<dsfr-data-facets id="geo" context="ctx" source="src-facettes" server-facets
  fields="region,departement" display="region:select | departement:select"></dsfr-data-facets>
<dsfr-data-context-tags for="ctx"></dsfr-data-context-tags>
\`\`\`
Zero <option> ecrite a la main : les valeurs viennent de l'API facettes, choisir une region
restreint les departements (cascade server-facets), et les deux sources cibles se refiltrent
ensemble. Un filtre par champ (eq une valeur, in plusieurs), whereKey stable \`uid + champ\`.
Le contexte peut etre declare apres la facette dans la page. Ne PAS generer d'\`<option>\` en dur
ni d'\`options-source\` sur context-filter (refuse) : c'est ce pattern qu'il faut.
Migration d'une facette qui portait url-sync : reporter \`url-param-map\` sur le contexte
(un parametre par champ, format du contexte).

### Modes d'affichage
- **checkbox** (défaut) : fieldset DSFR avec checkboxes, compteurs, "Voir plus/moins", recherche optionnelle
- **select** : liste deroulante DSFR standard, selection exclusive (une seule valeur)
- **multiselect** : dropdown collapsible avec checkboxes DSFR, recherche integree, bouton "Tout sélectionner/deselectionner"
- **radio** : dropdown collapsible avec radio buttons DSFR, recherche integree, selection exclusive (sera renomme \`radio-dropdown\` dans une version majeure)
- **radio-inline** : boutons radio DSFR visibles en ligne dans un fieldset, precedes d'une option « Tous » qui retire la selection ; selection exclusive, toutes les valeurs affichees (#684)

Le mode \`select\` rend la facette automatiquement exclusive.
Le mode \`radio\` rend la facette automatiquement exclusive, \`radio-inline\` aussi.
Le mode \`multiselect\` rend la facette automatiquement disjonctive (multi-selection OU).

### Logique de filtrage
- Intra-facette : OU (afficher les lignes qui matchent l'une des valeurs selectionnees)
- Inter-facettes : ET (toutes les facettes doivent matcher)
- Les compteurs se recalculent dynamiquement selon les selections

### Auto-detection
Si \`fields\` est omis, le composant détecté automatiquement les champs categoriques :
champs de type string avec 2 a 50 valeurs uniques (exclut les champs ID-like).

### Exemples
\`\`\`html
<!-- Facettes avec auto-detection -->
<dsfr-data-source id="raw" url="https://api.fr/data" transform="data"></dsfr-data-source>
<dsfr-data-normalize id="clean" source="raw" trim numeric-auto></dsfr-data-normalize>
<dsfr-data-facets id="filtered" source="clean"></dsfr-data-facets>
<dsfr-data-list source="filtered"></dsfr-data-list>

<!-- Facettes explicites avec labels custom -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, type_etablissement, statut"
  labels="region:Region | type_etablissement:Type | statut:Statut"
  searchable="region"
  max-values="10">
</dsfr-data-facets>
<dsfr-data-chart source="filtered" type="bar" label-field="region" value-field="count"></dsfr-data-chart>

<!-- Modes d'affichage mixtes -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, departement, statut"
  display="region:select | departement:multiselect"
  labels="region:Region | departement:Departement | statut:Statut">
</dsfr-data-facets>

<!-- Pre-selection via URL params (ex: ?region=PACA&type=Commune) -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, type" url-params>
</dsfr-data-facets>

<!-- URL params avec mapping et synchronisation -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, type" url-params url-sync
  url-param-map="r:region | t:type">
</dsfr-data-facets>

<!-- Plusieurs valeurs d'un champ : separees par des virgules (?region=IDF,PACA).
     Une virgule DANS une valeur s'ecrit %2C, un pourcent %25 — soit %252C et %2525 dans
     un lien ecrit a la main : ?tranche=1%252C5 designe la seule valeur « 1,5 ».
     url-sync ecrit cet echappement lui-meme. -->

<!-- Colonnage DSFR des facettes -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, departement, statut"
  span="region:6 | departement:4 | statut:12">
</dsfr-data-facets>

<!-- Colonnage global (toutes en col-6 = 2 par ligne) -->
<dsfr-data-facets id="filtered" source="clean"
  fields="region, type, statut" span="6">
</dsfr-data-facets>

<!-- Facettes serveur ODS (server-facets) -->
<dsfr-data-source id="src" api-type="opendatasoft"
  dataset-id="mon-dataset" base-url="https://data.example.com"
  server-side page-size="20">
</dsfr-data-source>
<dsfr-data-query id="q" source="src"></dsfr-data-query>
<dsfr-data-search source="q" server-search placeholder="Rechercher..." count></dsfr-data-search>
<dsfr-data-facets id="filtered" source="q" server-facets
  fields="region, catégorie"
  labels="region:Region | catégorie:Catégorie">
</dsfr-data-facets>
<dsfr-data-display source="filtered" per-row="3" pagination="20">
  <template>...</template>
</dsfr-data-display>
\`\`\`` + reference('dsfr-data-facets'),
  },

  dsfrDataSearch: {
    id: 'dsfrDataSearch',
    name: 'dsfr-data-search',
    description: 'Recherche textuelle avec champ DSFR, filtre les données en amont',
    trigger: [
      'recherche',
      'search',
      'chercher',
      'filtrer texte',
      'barre de recherche',
      'full-text',
    ],
    content:
      `## <dsfr-data-search> - Recherche textuelle

Composant visuel intermediaire qui affiche un champ de recherche DSFR et filtre
les données avant de les redistribuer aux composants en aval. Se place entre
une source/normalize et les facettes/visualisations.

### Position dans le pipeline
\`\`\`
dsfr-data-source -> dsfr-data-normalize -> dsfr-data-search -> dsfr-data-facets -> dsfr-data-display
\`\`\`
La recherche reduit le jeu de données, les facettes affinent ensuite.
Les compteurs de facettes se recalculent dynamiquement.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique. Sans cet attribut, dsfr-data-search affiche une alerte DSFR \`fr-alert--warning\` au lieu de la barre de recherche (et pose \`data-dsfr-config-error\` pour le debug). |
| source | String | "" | oui | ID de la source a ecouter |
| fields | String | "" | non | Champs a rechercher (virgule-separes). Vide = tous les champs |
| placeholder | String | "Rechercher..." | non | Placeholder du champ |
| label | String | "Rechercher" | non | Label accessible |
| debounce | Number | 300 | non | Delai en ms avant filtrage |
| min-length | Number | 0 | non | Nb minimum de caractères |
| highlight | Boolean | false | non | Ajoute _highlight avec <mark> pour dsfr-data-display |
| operator | String | "contains" | non | Mode de la recherche CALCULEE DANS LE NAVIGATEUR : contains, starts, words (casse et accents ignores). Une recherche confiee a un serveur (\`server-search\`, ou cible de \`context\` dont l'API sait chercher) suit la comparaison de ce serveur |
| sr-label | Boolean | false | non | Label en sr-only (masque visuellement) |
| count | Boolean | false | non | Affiche un compteur de résultats visible sous le champ (compte serveur en \`server-search\`), avec séparateur de milliers français. Voir Accessibilité : il n'est une région live que sans afficheur aval. Tant que l'amont attend un filtre (\`require-where\`), le compteur cède la place au message d'attente |
| count-label | String | \`""\` | non | Nom compté à la place de « résultat » : \`count-label="établissement"\` → « 12 345 établissements ». Pluriel irrégulier : les deux formes, \`count-label="cheval|chevaux"\` |
| idle-message | String | "Choisissez un filtre pour afficher les données" | non | Message rendu à la place du compteur quand l'amont attend un filtre (\`require-where\`). Nécessite \`count\` |
| url-search-param | String | "" | non | Nom du parametre d'URL a lire comme terme de recherche initial |
| url-sync | Boolean | false | non | Synchronise l'URL quand l'utilisateur tape (replaceState) |
| server-search | Boolean | false | non | Delegue la recherche au serveur (le dsfr-data-query amont relaie automatiquement vers la source server-side) |
| search-template | String | \`'search("{q}")'\` | non | Template ODSQL pour la recherche serveur ({q} = terme) |
| context | String | "" | non | Id d'un dsfr-data-context (#678) : la recherche est confiee au contexte, qui la diffuse a ses cibles, porte l'URL (parametre nomme d'apres le champ ; url-sync / url-search-param ignores) et le tag « Recherche : terme ». \`fields\` doit nommer UN seul champ. Ce n'est PAS un filtre \`contains\` : chaque cible traduit la recherche selon son API (voir « Recherche portee par le contexte »). Vide = mode autonome |

### Recherche portee par le contexte (\`context="id"\`, ADR-159)
Une recherche n'est pas un filtre. Le filtre \`contains\` est EXACT (sous-chaine, accents
respectes) ; la recherche est TOLERANTE, et quand l'API d'une source sait chercher, c'est elle qui
cherche. En mode \`context\`, le terme saisi est porte comme une recherche et CHAQUE SOURCE CIBLE
le traduit :

| Source cible | Qui cherche | Comment |
|---|---|---|
| Opendatasoft | le moteur du portail, borne au champ (\`search(champ, "terme")\`) | par DEBUT DE MOT, casse et accents ignores : « aliment » trouve « alimentation », « mentation » non. Le champ doit etre du TEXTE (un champ numerique : recherche calculee dans le navigateur) |
| Tabular, Grist | l'API (\`champ:contains:terme\`) | sous-chaine, casse ignoree (Grist : lettres ASCII seulement), accents RESPECTES : « ecole » ne trouve pas « École ». \`%\` et \`_\` du terme valent pour eux-memes ; sur Tabular, un terme a \`*\` est cherche dans le navigateur |
| INSEE Melodi, adaptateur tiers | la source, dans le navigateur | sur les lignes chargees (sous \`max-records\`), avec \`operator\`, casse et accents ignores |
| source en mode URL (sans \`api-type\`) | personne : la commande est refusee et signalee en console | brancher la recherche SUR cette source (\`source="…"\`, sans \`context\`) : elle filtre alors ses lignes elle-meme |

Consequences :
- confiee a l'API, la recherche entre dans le \`where\` de la source : une cible \`server-side\`
  pagine les seules lignes trouvees, et des \`dsfr-data-facets server-facets\` voisines comptent le
  meme ensemble. La recherche laisse alors passer les lignes de sa source sans les refiltrer, et son
  compteur (\`count\`) annonce le total du serveur ;
- calculee dans le navigateur, elle exige que la source charge le jeu : une cible \`server-side\`,
  ou des \`server-facets\` voisines, passent en ERREUR DE CONFIGURATION ;
- le resultat n'est donc pas identique d'un fournisseur a l'autre (debut de mot, sous-chaine,
  accents) : c'est assume, et c'est ce tableau qui le dit. Ne pas promettre une recherche « au
  milieu d'un mot » sur un portail Opendatasoft ;
- dans l'URL, dans \`dsfr-data-context-tags\` et dans \`dsfr-data-context-value\`, la recherche
  reste un filtre comme les autres : un parametre au nom du champ, un tag retirable, \`{{champ}}\`.

\`\`\`html
<!-- Recherche, facettes serveur et pagination serveur sur un portail Opendatasoft :
     les trois comptent le meme ensemble -->
<dsfr-data-source id="src" api-type="opendatasoft" base-url="https://data.economie.gouv.fr"
  dataset-id="rappelconso-v2-gtin-trie" server-side page-size="20"></dsfr-data-source>
<dsfr-data-context id="ctx" sources="src" url-sync></dsfr-data-context>
<dsfr-data-search id="recherche" source="src" context="ctx" fields="libelle"
  label="Rechercher un produit" count></dsfr-data-search>
<dsfr-data-context-tags for="ctx" clear-all></dsfr-data-context-tags>
<dsfr-data-facets id="facettes" source="src" context="ctx" server-facets
  fields="categorie_produit" labels="categorie_produit:Catégorie" no-reset></dsfr-data-facets>
<dsfr-data-list source="src" columns="libelle:Produit, marque_produit:Marque" pagination="20">
</dsfr-data-list>
\`\`\`

### Recherche serveur
Avec \`server-search\`, au lieu de filtrer localement, dsfr-data-search envoie une commande
\`{ where }\` au source upstream (relais automatique du dsfr-data-query). Le template par défaut utilise
la fonction ODSQL \`search()\` pour une recherche full-text. Personnalisable via \`search-template\`.

Sur **Tabular** (#1026), le template par défaut est \`{fields}:contains:{q}\` : \`{fields}\` devient les
champs de \`fields\` séparés par \`|\` (un OU entre champs), traduit en
\`or=(nom__contains.q,commune__contains.q)\`. Le compteur lit alors le total serveur, juste sur tout le
jeu. \`fields\` est donc obligatoire. \`contains\` y est insensible à la casse mais SENSIBLE aux accents :
« ecole » ne trouve pas « École » côté serveur. \`%\` et \`_\` du terme sont échappés (#1285). Un terme
que l'API ne sait pas transmettre (\`,\` \`.\` \`(\` \`)\` \`"\` \`&\`, ou \`*\`, qu'elle lirait comme un
joker) retombe sur une recherche locale, signalée en console.

\`\`\`html
<dsfr-data-source id="src" api-type="tabular" resource="…" server-side page-size="20"></dsfr-data-source>
<dsfr-data-search id="r" source="src" fields="nom,commune" server-search count></dsfr-data-search>
<dsfr-data-list id="l" source="r" columns="nom:Nom, commune:Commune" pagination="20"></dsfr-data-list>
\`\`\`

### Accessibilité : une seule région live par chaîne
Le compte de résultats n'est annoncé au lecteur d'écran (\`aria-live\`) qu'une fois par chaîne,
par le composant terminal. Quand un afficheur aval (\`dsfr-data-list\`, \`dsfr-data-display\`)
consomme la sortie de search — en direct ou via \`dsfr-data-facets\` — search ne rend aucune
région live : le compteur \`count\` reste visible mais silencieux, l'afficheur annonce seul
le compte final (après les facettes). Sans afficheur aval (search → chart, kpi...), search
annonce lui-même son compte. Ne pas ajouter de région live supplémentaire dans la page
(un \`<p role="status">\` maison) : deux annonces pour un même geste donnent deux nombres
contradictoires (#654).

### Modes de recherche
Ils valent pour la recherche calculee dans le navigateur (mode autonome, repli de
\`server-search\`, cible de \`context\` sans API pour chercher) :
- **contains** (défaut) : sous-chaine insensible a la casse et aux accents
- **starts** : chaque mot du champ doit commencer par le terme
- **words** : tous les mots saisis doivent etre presents (dans n'importe quel champ)

### Exemples
\`\`\`html
<!-- Recherche simple -->
<dsfr-data-search id="searched" source="clean"
  placeholder="Rechercher..." count>
</dsfr-data-search>
<dsfr-data-display source="searched" per-row="2" pagination="12">
  <template>...</template>
</dsfr-data-display>

<!-- Recherche + facettes -->
<dsfr-data-search id="searched" source="clean"
  fields="nom, description, code"
  operator="words" count>
</dsfr-data-search>
<dsfr-data-facets id="filtered" source="searched"
  fields="catégorie, region">
</dsfr-data-facets>
<dsfr-data-display source="filtered" ...>...</dsfr-data-display>

<!-- Recherche avec highlight -->
<dsfr-data-search id="searched" source="clean" highlight count>
</dsfr-data-search>
<dsfr-data-display source="searched" per-row="1">
  <template>
    <h3>{{nom}}</h3>
    <p>{{{_highlight}}}</p>
  </template>
</dsfr-data-display>

<!-- Recherche pre-remplie depuis URL (ex: ?q=ecole) -->
<dsfr-data-search id="searched" source="clean"
  url-search-param="q" count>
</dsfr-data-search>

<!-- Recherche avec sync URL bidirectionnelle -->
<dsfr-data-search id="searched" source="clean"
  url-search-param="q" url-sync count>
</dsfr-data-search>

<!-- Recherche serveur (le dsfr-data-query relaie automatiquement vers la source server-side) -->
<dsfr-data-search id="s" source="q" server-search
  url-search-param="q" url-sync count>
</dsfr-data-search>
\`\`\`` + reference('dsfr-data-search'),
  },

  dsfrDataKpi: {
    id: 'dsfrDataKpi',
    name: 'dsfr-data-kpi',
    description: 'Composant KPI avec agrégation, seuils et tendances',
    trigger: [
      'kpi',
      'indicateur',
      'chiffre',
      'valeur',
      'tendance',
      'seuil',
      'pourcentage',
      'euro',
      'metrique',
      'grouper',
      'grille',
    ],
    content:
      `## <dsfr-data-kpi> - Indicateur chiffre clé

Affiche une valeur numérique mise en avant avec formatage, couleur conditionnelle, icone et tendance.
Se connecte a une dsfr-data-source ou dsfr-data-query via l'attribut \`source\`.

### Format des données
Attend un tableau d'objets. L'attribut \`valeur\` determine comment extraire/agréger la donnee :
- Valeur directe d'un champ : \`valeur="score"\` (prend le 1er enregistrement)
- Agrégation sur tout le tableau : \`valeur="avg:score"\`, \`valeur="sum:montant"\`

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | ID de la dsfr-data-source ou dsfr-data-query |
| value | String | \`""\` | oui | Expression : \`"champ"\`, \`"champ:avg"\`, \`"champ:sum"\`, \`"champ:min"\`, \`"champ:max"\`, \`"champ:distinct"\`, \`"count:champ:valeur"\` (grammaire commune champ:fn, #303), ou un ratio \`"expr / expr"\` (\`"count:statut:ouvert / count"\`). Alias deprecie : \`valeur\` · litteral avec \`=\` : \`value="=667"\`, \`value="=87 %"\` (sans source) |
| where | String | \`""\` | non | Filtre des lignes AVANT le calcul, dialecte colon de dsfr-data-query : \`where="categorie:eq:Actif, montant:gte:1000"\` (mêmes 12 opérateurs). Appliqué à \`value\`, \`trend\` et \`lines\`. **Client seulement** : porte sur les lignes reçues, jamais délégué au serveur |
| heading | String | \`""\` | non | Titre affiche AU-DESSUS de la valeur (surtitre, majuscules grises). Nomme \`heading\` (pas \`title\`, qui collisionne avec la propriete DOM native) |
| label | String | \`""\` | non | Libelle sous la valeur (et sous les \`lines\`) |
| description | String | \`""\` | non | Description pour accessibilité (sr-only) |
| icon | String | \`""\` | non | Classe Remix Icon : \`ri-global-line\`, \`ri-money-euro-circle-line\`, etc. Alias deprecie : \`icone\` |
| format | String | \`"nombre"\` | non | Format : nombre, pourcentage, euro, decimal, compact (14,8 M), date (chaine ISO -> 09/09/2026). Les decimales passent par \`decimals\`, jamais par le format (\`euro:3\` est refuse : erreur de configuration) |
| decimals | Number | - | non | Nombre de decimales affichees (0-20), ex. \`format="euro" decimals="3"\` -> « 1,749 € ». Fixe pour nombre/pourcentage/euro/decimal, plafond pour compact, sans effet sur date |
| unit | String | \`""\` | non | Unite accolee apres la valeur (espace insecable), ex. \`format="compact" unit="€"\` -> « 44,9 Md € ». Inutile avec euro et pourcentage (symbole deja present) |
| trend | String | \`""\` | non | RACCOURCI HERITE (preferez \`lines\`). Expression d'agregation \`"champ:fn"\` (\`"evolution:avg"\`) — PAS un litteral. Rendue avec une fleche en pourcentage fr-FR (\`↑ 5,2 %\`). Alias deprecie : \`tendance\` |
| lines | String | \`""\` | non | Lignes secondaires declaratives (JSON), rendues ENTRE la valeur et le \`label\`. Chaque item : \`value\` (expression \`champ:fn\`) OU \`text\` (statique), + \`format\` (dont \`"date"\`), \`decimals\`, \`unit\`, \`sign\`, \`prefix\`, \`suffix\`, \`color\` (\`"auto"\`=vert si >=0/rouge si <0, token DSFR, ou couleur CSS), \`na\` (repli si non fini). Ex. \`[{"value":"evol:avg","sign":true,"suffix":"vs mai 2025","color":"auto"}]\` |
| color-token | String | \`""\` | non | Forcer la couleur. Quatre tokens SÉMANTIQUES (un ÉTAT) : vert, orange, rouge, bleu — ou l'une des 17 couleurs ILLUSTRATIVES DSFR (une CATÉGORIE : thème, ministère, famille de données) : \`green-emeraude\`, \`blue-cumulus\`, \`purple-glycine\`, \`orange-terre-battue\`… (section « Habillage »). Alias deprecies : \`color\`, \`couleur\` |
| threshold-green | Number | - | non | Seuil au-dessus duquel couleur = vert. Alias deprecie : \`seuil-vert\` |
| threshold-orange | Number | - | non | Seuil au-dessus duquel couleur = orange (en-dessous = rouge). Alias deprecie : \`seuil-orange\` |
| span | String | - | non | Largeur en colonnes DSFR (1-12), actif uniquement dans un \`<dsfr-data-kpi-group>\` (#790) |
| col | Number | - | non | Ancien nom de \`span\`, même sens — toujours accepté, ne plus le générer |
| icon-position | String | \`"label"\` | non | Place de l'icône ou du picto : \`label\` (défaut, entre le surtitre et la valeur, en gris), \`top\` (en tête, couleur de l'accent), \`right\` (à droite, alignée en haut) |
| icon-size | String | - | non | \`sm\` (1,5 rem, défaut d'une icône) ou \`md\` (2 rem) — l'échelle s'arrête à la taille maximale d'une icône DSFR ; au-delà, poser \`picto\`. Pour un picto : \`sm\` = 3,5 rem, \`md\` = 5 rem (défaut) |
| picto | String | \`""\` | non | Pictogramme DSFR par son nom, \`environment/leaf\` (catégorie/fichier, sans .svg, motif \`[a-z0-9-]\` et \`/\`). Requiert \`picto-base\`. Prime sur \`icon\` |
| picto-field | String | \`""\` | non | Comme \`picto\`, mais le nom est lu dans un champ de la première ligne (répéteur) |
| picto-base | String | \`""\` | non | Préfixe d'adresse des SVG, MÊME ORIGINE que la page : \`picto-base="/dsfr/artwork/pictograms/"\`. Un CDN ne marche pas (\`<use>\` sans CORS) |
| image | String | \`""\` | non | URL d'image (liste blanche de schémas de \`{{champ:url}}\` ; refusée = rien + avertissement). \`image-alt\` pour le texte alternatif (vide = décorative) |
| image-position | String | \`"top"\` | non | \`top\` (bandeau 16:9), \`left\` (colonne 10 rem pleine hauteur), \`right\` (vignette 7,5 rem) |
| orientation | String | \`"horizontal"\` | non | \`vertical\` : tuile à liseré haut, centrée si elle porte une icône, un picto ou une image |
| border | String | \`"left"\` | non | Tracé du liseré : \`left\`, \`top\`, \`bottom\` (filet 2 px), \`outline\` (contour 1 px), \`left-short\` (à hauteur de la valeur), \`none\`. La couleur reste celle du token ou des seuils |
| tint | String | - | non | Fond teinté dans la couleur du token : \`tint\` = fond 950, \`tint="975"\` plus clair, \`tint="925"\` plus soutenu (illustratives seulement). La VALEUR reste en gris titre |

Fonctions acceptées dans \`value\`, \`trend\` et \`lines\` : avg, sum, count, min, max, first, last,
distinct (alias \`count-distinct\`), evolution.
Toute autre fonction (ex. \`"x:somme"\`) affiche une erreur de configuration à la place du KPI
(console + \`data-dsfr-config-error\`) — jamais une valeur vide.

\`value="nom_departement:distinct"\` compte les valeurs distinctes (« 101 départements ») sur les
lignes reçues — null et chaîne vide exclus, un champ tableau compte ses éléments. Sur des lignes
tronquées (limit, page, max-records), un warn console signale le chiffre partiel, comme \`count\`.

Dates : \`min\`/\`max\` acceptent une colonne de dates ISO (\`AAAA-MM-JJ\` ou datetime) et renvoient
la date la plus ancienne/récente ; \`first\`/\`last\` renvoient la chaîne brute. Avec \`format="date"\`,
la valeur est rendue JJ/MM/AAAA : \`value="maj:max" format="date"\` -> « 09/09/2026 ».

### Taux d'évolution N / N-1 : \`champ:evolution\`
\`value="recettes:evolution" format="pourcentage"\` = (dernière − première) / première, calculé sur
les lignes **dans leur ordre courant** : poser un \`order-by\` chronologique sur la query ou la
source amont (\`order-by="annee:asc"\`), sinon le sens du taux dépend de l'ordre de livraison.
Fraction (0,25) rendue en pourcentage (« 25 % ») par \`format="pourcentage"\`, par \`trend\`
(« ↑ 25 % ») et par \`lines\` (format pourcentage par défaut). « — » si moins de deux valeurs
numériques ou si la première vaut 0. Réservé au KPI (pas sur \`aggregate\` de dsfr-data-query).
\`\`\`html
<dsfr-data-query id="chrono" source="budget" order-by="annee:asc"></dsfr-data-query>
<dsfr-data-kpi source="chrono" value="recettes:last" format="euro" trend="recettes:evolution" label="Recettes"></dsfr-data-kpi>
\`\`\`
Différence entre deux **séries** (par ligne) : ce n'est pas un agrégat — passer par un pivot
long → large (\`dsfr-data-pivot\`) puis \`compute\`.

### Part, taux, ratio : \`value="expr / expr"\`
Deux expressions séparées par \` / \` (barre oblique ENTOURÉE d'espaces), chacune dans la
grammaire ci-dessus (\`count\`, \`champ:sum\`, \`count:champ:valeur\`, \`champ:distinct\`,
\`meta:total\`…). Le résultat est une fraction (0,35) ; \`format="pourcentage"\` l'affiche en
pourcentage (« 35 % ») et les seuils s'expriment alors en pourcentage ; \`format="decimal"\` garde
la fraction. Division par zéro ou côté non numérique : « — » (jamais Infinity).
\`\`\`html
<dsfr-data-kpi source="dossiers" value="count:statut:ouvert / count" format="pourcentage" label="Dossiers ouverts"></dsfr-data-kpi>
<dsfr-data-kpi source="budget" value="montant:sum / count" format="euro" label="Montant moyen"></dsfr-data-kpi>
\`\`\`
- \`count:champ:valeur\` accepte un champ **tableau** (tags) : la ligne compte si l'un des
  éléments est égal. Le \`where\` s'applique aux deux côtés (sauf \`meta:total\`).
  Depuis #953, le \`where\` du KPI et le filtre entre accolades (\`count{tags:eq:urgent}\`) font
  PAREIL : sur le même jeu, \`value="count:tags:urgent"\` et \`value="count{tags:eq:urgent}"\`
  rendent le MÊME chiffre. L'asymétrie de #842 — deux chiffres, « et c'est voulu » — a disparu :
  l'égalité client est alignée sur celle du portail, qui lit déjà \`=\` sur un champ multivalué
  comme un « contient ». Le KPI ne délègue jamais, mais c'est désormais sans conséquence : un KPI
  et un graphique portant le MÊME \`where\` sur le même jeu affichent le même chiffre.
- **Seul \`count\` accepte une valeur de filtre** : \`sum:montant:ouvert\` est une erreur de
  configuration (il rendait autrefois le total non filtré).
- **Part de SOMMES : filtre entre accolades sur un côté** (\`expr{champ:op:valeur}\`, dialecte du
  \`where\`). Sur une source pré-agrégée (une ligne par école et par sexe avec un effectif) :
  \`value="effectif:sum{sexe:eq:F} / effectif:sum" format="pourcentage"\`. Le filtre ne vaut que pour
  son côté ; le \`where\` du KPI, lui, filtre les deux. Plusieurs clauses : \`{sexe:eq:F, secteur:eq:public}\`.
  Marche aussi pour \`count{…}\`, \`avg\`, \`min\`, \`max\`. Pas sur \`meta:total\` ni sur un accès direct.
- Un ratio marche aussi dans \`trend\` (rendu en %) et dans \`lines\` (format pourcentage par défaut).
- Pas de \`count-if\` sur dsfr-data-query : filtrer avec \`where\` puis compter.
- **Les deux côtés viennent de LA MÊME source** : \`source\` est un identifiant unique. Un indicateur
  « par habitant », qui croise des faits et une population venus de deux jeux, passe par le pattern
  \`dsfr-data-query group-by\` → \`dsfr-data-join\` → ratio (skill dsfr-data-join, « Pattern : ratio
  entre DEUX sources »). Ne jamais générer \`value="src_a:count / src_b:sum:population"\` : cette
  grammaire multi-sources n'existe pas.

### Filtrer sans query intermédiaire : \`where\`
\`where="champ:op:valeur[, …]"\` filtre les lignes AVANT \`value\`, \`trend\` et \`lines\`, avec la
grammaire colon de dsfr-data-query (eq, neq, gt, gte, lt, lte, contains, notcontains, in, notin,
isnull, isnotnull ; égalité lâche, \`in\` avec \`|\`). Une somme filtrée ne coûte plus une query :
\`\`\`html
<dsfr-data-kpi source="budget" value="montant:sum" where="categorie:eq:Actif" label="Actif" format="euro"></dsfr-data-kpi>
<dsfr-data-kpi source="budget" value="montant:sum" where="categorie:eq:Passif, exercice:gte:2024" label="Passif 2024+"></dsfr-data-kpi>
\`\`\`
- **Côté client seulement** : le KPI ne délègue rien au serveur, le filtre porte sur les lignes
  reçues. Derrière un \`limit\`, une page serveur ou un \`max-records\`, poser le \`where\` sur la
  source ou une query amont. \`meta:total\` n'est pas filtré.
- La forme \`montant:sum:categorie=Actif\` n'existe pas (elle entrerait en collision avec
  \`count:champ:valeur\`) : le filtre est un attribut, pas un segment de \`value\`.
- Clause non reconnue (opérateur inconnu, valeur manquante) : erreur de configuration à la
  place du KPI.

### Compter le total, pas les lignes reçues : \`value="meta:total"\`
\`value="count"\` compte les lignes REÇUES. Derrière un \`dsfr-data-query limit="12"\`, une source
\`server-side\` (une page) ou un plafond \`max-records\`, c'est un chiffre partiel — un warn console
le signale quand la meta annonce davantage. Pour le total, \`value="meta:total"\` lit la meta de
l'amont : \`total_count\` serveur en \`server-side\` (suit recherche et facettes), nombre de lignes
avant \`limit\` derrière un query, nombre de lignes sur une source non paginée. Total INCONNU de
l'amont (page serveur sans total, comme une page agrégée Tabular, ou lot tronqué sans total) :
« — », jamais le nombre de lignes reçues (#1046).
\`\`\`html
<dsfr-data-query id="top12" source="src" order-by="date:desc" limit="12"></dsfr-data-query>
<dsfr-data-kpi source="top12" value="meta:total" label="Activités"></dsfr-data-kpi>
\`\`\`

### Grouper des KPIs : \`<dsfr-data-kpi-group>\`
Utiliser \`<dsfr-data-kpi-group>\` pour disposer plusieurs KPIs en grille responsive :
\`\`\`html
<dsfr-data-kpi-group per-row="3">
  <dsfr-data-kpi source="data" valeur="sum:population" label="Population totale" span="6"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="avg:score" label="Score moyen" span="3"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="count" label="Nombre" span="3"></dsfr-data-kpi>
</dsfr-data-kpi-group>
\`\`\`
- \`per-row\` : nombre de KPI par ligne (chaque KPI occupe 12/per-row colonnes) ; \`span\` sur un KPI fixe sa largeur. \`cols\` / \`col\` : anciens noms, même sens, toujours acceptés (#790)
- \`col\` sur chaque dsfr-data-kpi : override individuel (1-12)
- \`gap\` : espacement entre KPIs (sm, md, lg)
- Responsive automatique : empile en mobile

### Habillage : icône, pictogramme, image, liseré, teinte
Rien de tout cela ne touche à la donnée. Sans ces attributs, le rendu est celui d'avant.
\`\`\`html
<!-- Icône en tête, dans la couleur du liseré (fr-icon-* ou ri-*, une classe, jamais du balisage) -->
<dsfr-data-kpi source="baro" value="immat" heading="Immatriculations" label="dans le mois"
  icon="fr-icon-car-line" icon-position="top"></dsfr-data-kpi>

<!-- Pictogramme DSFR : nom + base écrite par l'intégrateur, SVG copiés sur la même origine -->
<dsfr-data-kpi source="baro" value="pac" heading="Pompes à chaleur" label="vendues par mois"
  picto="environment/leaf" picto-base="/dsfr/artwork/pictograms/" icon-position="right"></dsfr-data-kpi>

<!-- Tuile verticale, image en bandeau, liseré haut -->
<dsfr-data-kpi source="baro" value="pdm" format="pourcentage" heading="Part de marché" label="des ventes"
  orientation="vertical" image="/img/ve.jpg" image-alt="Voiture électrique en charge"></dsfr-data-kpi>

<!-- Groupe thématique : couleurs ILLUSTRATIVES (catégories), fond teinté, sans liseré -->
<dsfr-data-kpi source="env" value="count" heading="Environnement" label="jeux de données"
  color-token="green-emeraude" tint border="none" icon="fr-icon-leaf-line" icon-position="top"></dsfr-data-kpi>
<dsfr-data-kpi source="edu" value="count" heading="Éducation" label="jeux de données"
  color-token="purple-glycine" tint border="none" icon="fr-icon-book-2-line" icon-position="top"></dsfr-data-kpi>
\`\`\`
- **Catégorie ≠ état.** Une couleur illustrative (\`green-emeraude\`, \`pink-tuile\`…) dit un
  thème, un ministère, une famille de données. Bon / attention / critique restent aux quatre
  tokens sémantiques et aux seuils : un KPI en rouge illustratif qui ne veut pas dire « mauvais »
  se lit comme une alerte. Les couleurs viennent des tokens DSFR (\`--border-plain-<nom>\`,
  \`--background-contrast-<nom>\`) : ne jamais générer d'hexadécimal, le mode sombre suit.
- **Sous \`tint\`, la valeur reste en gris titre**, jamais dans la couleur de l'accent : les
  teintes pleines claires (tournesol, café-crème, galet) ne tiennent pas le contraste pour du texte.
- **\`icon-size\` s'arrête à \`md\` (2 rem)** : c'est la plus grande icône que le DSFR documente
  (\`fr-icon--lg\`). Pour une illustration de 3,5 ou 5 rem, générer \`picto\`, pas \`icon-size="lg"\`
  (ignoré, avec un avertissement).
- **\`picto-base\` est obligatoire et doit servir les SVG depuis l'origine de la page** : un
  \`<use href>\` vers un CDN n'est pas rendu par les navigateurs. Prévoir une copie locale de
  \`dist/artwork/pictograms/\` du DSFR.
- \`icon\` et \`picto\` sont validés (classe \`fr-icon-*\`/\`ri-*\` ; nom \`[a-z0-9-]\` et \`/\`) ;
  \`image\` passe par la liste blanche de schémas. Une valeur refusée n'affiche rien et le dit
  en console — une fois par valeur, quel que soit le nombre de KPI.
- \`<dsfr-data-kpi-group orientation="vertical">\` empile les KPI dans un seul cadre à liseré
  continu, filet entre les items (barre latérale, encart) ; \`per-row\` et \`span\` n'y jouent plus.

### Logique des couleurs
1. Si \`color-token\` est défini : applique cette couleur directement
2. Si \`seuil-vert\` et \`seuil-orange\` sont définis : couleur automatique selon la valeur
   - valeur >= seuil-vert -> vert (success)
   - valeur >= seuil-orange -> orange (warning)
   - valeur < seuil-orange -> rouge (error)
3. Sinon : bleu par défaut (info)

### Expressions d'agrégation (attribut valeur)
| Expression | Description | Exemple |
|-----------|-------------|---------|
| \`"champ"\` | Valeur directe du 1er enregistrement | \`valeur="score_rgaa"\` |
| \`"avg:champ"\` | Moyenne de tous les enregistrements | \`valeur="avg:score"\` |
| \`"sum:champ"\` | Somme | \`valeur="sum:montant"\` |
| \`"min:champ"\` | Minimum | \`valeur="min:prix"\` |
| \`"max:champ"\` | Maximum | \`valeur="max:prix"\` |
| \`"champ:distinct"\` | Nombre de valeurs distinctes | \`value="commune:distinct"\` |
| \`"champ:evolution"\` | (dernière − première) / première, source ordonnée | \`value="recettes:evolution" format="pourcentage"\` |
| \`"expr / expr"\` | Ratio de deux expressions | \`value="count:statut:ouvert / count" format="pourcentage"\` |
| \`"count:champ:valeur"\` | Nombre d'items ou champ = valeur | \`valeur="count:status:active"\` |

### Exemples
\`\`\`html
<!-- KPI simple avec somme et unite -->
<dsfr-data-kpi source="stats"
  valeur="sum:montant"
  label="CA total"
  format="euro"
  icone="ri-money-euro-circle-line">
</dsfr-data-kpi>

<!-- KPI avec seuils de couleur automatiques -->
<dsfr-data-kpi source="audit"
  valeur="avg:score_rgaa"
  label="Score RGAA moyen"
  format="pourcentage"
  seuil-vert="80"
  seuil-orange="50">
</dsfr-data-kpi>

<!-- KPI avec couleur forcee et tendance -->
<!-- trend est une EXPRESSION champ:fn evaluee sur la source (pas un litteral) -->
<dsfr-data-kpi source="data"
  valeur="count:status:active"
  label="Sites actifs"
  color-token="bleu"
  trend="evolution:avg">
</dsfr-data-kpi>

<!-- Carte barometre : titre en haut, ligne d'evolution coloree, legende en bas -->
<!-- value/lines acceptent une source mono-objet (un seul enregistrement courant) -->
<dsfr-data-kpi source="barometre"
  heading="Immat. VE — vehicules particuliers"
  value="immat:sum"
  lines='[{"value":"evol:avg","sign":true,"suffix":"vs mai 2025","color":"auto"}]'
  label="Donnee mai 2026">
</dsfr-data-kpi>
\`\`\`` + reference('dsfr-data-kpi'),
  },

  dsfrDataKpiGroup: {
    id: 'dsfrDataKpiGroup',
    name: 'dsfr-data-kpi-group',
    description: 'Conteneur grille responsive pour grouper plusieurs KPIs',
    trigger: [
      'grouper',
      'grille',
      'kpi-group',
      'plusieurs kpi',
      'groupe',
      'dashboard kpi',
      'colonnes kpi',
    ],
    content:
      `## <dsfr-data-kpi-group> - Groupe de KPIs en grille

Conteneur qui dispose plusieurs \`<dsfr-data-kpi>\` dans une grille CSS 12 colonnes responsive.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| per-row | String | \`""\` | non | Nombre de KPI par ligne (1, 2, 3, 4, 6, 12), prime sur \`cols\` (#790) |
| cols | Number | \`3\` | non | Ancien nom de \`per-row\`, même sens (un NOMBRE) — toujours accepté |
| gap | String | \`"md"\` | non | Espacement : sm (0.5rem), md (1rem), lg (1.5rem) |
| aria-label | String | \`""\` | non | Label accessible pour le groupe |

### Fonctionnement
- Grille CSS 12 colonnes (systeme DSFR)
- Chaque enfant occupe \`12 / per-row\` colonnes par défaut (\`span\` sur un KPI pour une autre largeur)
- L'attribut \`col\` sur un enfant \`<dsfr-data-kpi>\` override la largeur (1-12)
- Responsive : empile en mobile (<768px), grille complete en desktop
- \`role="group"\` automatique pour l'accessibilité

### Exemples
\`\`\`html
<!-- 3 KPIs egaux -->
<dsfr-data-kpi-group per-row="3">
  <dsfr-data-kpi source="data" valeur="count" label="Total"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="avg:score" label="Moyenne"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="max:score" label="Maximum"></dsfr-data-kpi>
</dsfr-data-kpi-group>

<!-- KPIs avec largeurs differentes -->
<dsfr-data-kpi-group>
  <dsfr-data-kpi source="data" valeur="sum:ca" label="CA total" span="6"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="avg:marge" label="Marge moyenne" span="3"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="count" label="Transactions" span="3"></dsfr-data-kpi>
</dsfr-data-kpi-group>

<!-- 4 KPIs avec espacement large -->
<dsfr-data-kpi-group per-row="4" gap="lg">
  <dsfr-data-kpi source="data" valeur="sum:population" label="Population" format="nombre"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="avg:score" label="Score moyen" format="pourcentage"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="min:prix" label="Prix min" format="euro"></dsfr-data-kpi>
  <dsfr-data-kpi source="data" valeur="max:prix" label="Prix max" format="euro"></dsfr-data-kpi>
</dsfr-data-kpi-group>
\`\`\`` + reference('dsfr-data-kpi-group'),
  },

  dsfrDataChart: {
    id: 'dsfrDataChart',
    name: 'dsfr-data-chart',
    description: 'Wrapper DSFR Chart connecte aux sources de données',
    trigger: [
      'graphique',
      'chart',
      'visualisation',
      'barres',
      'camembert',
      'ligne',
      'radar',
      'nuage',
      'scatter',
      'carte',
      'map',
      'jauge',
      'gauge',
      'departement',
      'region',
      'academie',
      'monde',
      'pays',
      'databox',
      'habillage',
      'encadrer',
      'titre graphique',
      'source données',
      'screenshot',
      'capture écran',
      'plein écran',
      'fullscreen',
      'tendance',
      'trend',
    ],
    content:
      `## <dsfr-data-chart> - Graphiques DSFR

Wrapper connectant les composants DSFR Chart officiels au systeme dsfr-data-source/dsfr-data-query.
Se connecte a une source via l'attribut \`source\`. Généré automatiquement le format
JSON imbrique attendu par les composants DSFR Chart natifs.

### Format des données
Attend un tableau d'objets plats depuis la source :
\`[{"region": "IDF", "population": 12000000}, {"region": "OCC", "population": 6000000}]\`

Les champs \`label-field\` et \`value-field\` indiquent quels champs utiliser pour
les labels (axe X) et les valeurs (axe Y). Le composant transforme automatiquement
ce tableau en format DSFR Chart (tableaux imbriques x/y).

### Types supportes
| Type | Composant DSFR | Description |
|------|---------------|-------------|
| bar | bar-chart | Barres verticales (ou horizontales avec \`horizontal\`) |
| line | line-chart | Courbes / lignes |
| pie | pie-chart | Anneau (défaut) ou camembert plein (avec \`fill\`) |
| radar | radar-chart | Diagramme radar |
| scatter | scatter-chart | Nuage de points |
| gauge | gauge-chart | Jauge circulaire 0-100% |
| bar-line | bar-chart + line-chart | Combine barres et ligne (2 séries) |
| map | map-chart (level="dep") | Carte par departement francais |
| map-reg | map-chart (level="reg") | Carte par region francaise |
| map-aca | map-chart (level="aca") | Carte par academie |
| map-monde | map-chart (level="monde") | Carte mondiale par pays |

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | ID de la source ou query |
| type | String | \`"bar"\` | oui | Type de graphique (voir tableau ci-dessus) |
| label-field | String | \`""\` | selon type | Chemin vers les labels dans les données. Alias inline \`champ:Libellé\` accepté, comme sur dsfr-data-a11y : \`label-field="dep_nom:Département"\` lit \`dep_nom\` ; le libellé devient l'en-tête de la colonne de libellé du tableau de la DataBox (il ne sert nulle part ailleurs : pas de titre d'axe) |
| value-field | String | \`""\` | oui (sauf gauge) | Chemin vers les valeurs. Alias inline \`champ:Libellé\` pour la légende : \`value-field="Panier_moyen:Panier moyen"\` (un \`:\` littéral s'échappe en \`%3A\`) |
| value-field-2 | String | \`""\` | non | 2e série de valeurs (bar-line). Alias inline \`champ:Libellé\` accepté |
| value-fields | String | \`""\` | non | Séries supplementaires separees par virgules — format LARGE, une colonne par série (ex: \`"budget,score"\`). Alias inline par série : \`"budget:Budget, score:Score"\` |
| series-field | String | \`""\` | non | Champ clé de série pour données LONG/tidy : ses valeurs distinctes deviennent autant de séries. Ex: données \`{mois, groupe, valeur}\` avec \`series-field="groupe"\`. S'applique a bar/line/radar. Prioritaire sur value-fields. Consommateur naturel de \`dsfr-data-unpivot\`. |
| name | String | \`""\` | non | Nom(s) de série. Chaîne simple recommandée : \`name="Taux"\` (enveloppée automatiquement). JSON pour le multi-séries : \`'["Réalisé","Objectif"]'\`. Sur les cartes, un seul nom (le premier d'un JSON est retenu). Priorité : \`name\` explicite, sinon l'alias inline \`champ:Libellé\` de value-field(s), sinon le nom du champ ou les valeurs de series-field |
| idle-message | String | \`"Choisissez un filtre pour afficher les données"\` | non | Message rendu quand l'amont attend un filtre (\`require-where\`, #690). Distinct de « aucune donnée » : aucune requête n'a été faite. Existe aussi sur list, kpi, display, podium, a11y et map (sur la carte, le message se pose sur le fond et la couche se vide). |
| empty-label | String | \`"Non renseigné"\` | non | Libellé d'une catégorie vide (\`null\`, \`undefined\` ou \`""\` dans label-field) : légende du pie, axe X. Évite le « Série N » de DSFR Chart sur un nom vide. Ex: \`empty-label="Sans objet"\` |
| selected-palette | String | \`"categorical"\` | non | Palette : categorical, sequentialAscending, sequentialDescending, divergentAscending, divergentDescending, neutral, default |
| color-map | String | \`""\` | non | Couleur fixee par modalite : paires \`modalite:#couleur\` separees par virgule, meme grammaire que dsfr-data-map-layer. Ex: \`"Realise:#000091,Objectif:#E1000F"\`. La modalite est un nom de serie, sinon un libelle de l'axe (part de camembert, barre, ou point d'une courbe, d'un radar, d'un nuage : le trait garde la couleur de sa serie). Virgule ou deux-points dans une modalite : \`%2C\` / \`%3A\`. Sans effet sur les types map* |
| unit-tooltip | String | \`""\` | non | Unite dans les info-bulles : %, EUR, etc. Rendue comme du HTML simple (\`m<sup>2</sup>\`) ; script, attribut on*, URL javascript: retires. Jamais une valeur lue dans les donnees sans l'echapper |
| unit-tooltip-bar | String | \`""\` | non | Unite des barres dans un bar-line (meme regle que unit-tooltip) |
| horizontal | Boolean | \`false\` | non | Barres horizontales (type bar uniquement) |
| stacked | Boolean | \`false\` | non | Barres empilees (type bar uniquement) |
| fill | Boolean | \`false\` | non | Camembert plein au lieu d'anneau (type pie) |
| highlight-index | String | \`""\` | non | Indices des barres a mettre en avant : \`"[0, 2]"\`. N'agit qu'avec \`selected-palette="neutral"\` (les autres gris, les barres citees en bleu) ; sans effet avec toute autre palette |
| x-min | String | \`""\` | non | Borne min de l'axe HORIZONTAL quand il porte des nombres : scatter et line a etiquettes numeriques (annees, mesures), barres horizontales (ou c'est l'axe des valeurs). Sans effet, et signale en console, ailleurs. Voir « Bornes d'axe » ci-dessous |
| x-max | String | \`""\` | non | Borne max de l'axe HORIZONTAL, memes types que x-min |
| y-min | String | \`""\` | non | Borne min de l'axe des VALEURS, ou qu'il soit dessine : axe vertical (line, scatter, bar), axe horizontal de barres horizontales, axe des barres d'un bar-line, echelle radiale d'un radar (le centre du radar est fixe a y-min au lieu du minimum des donnees). Posee exactement. Ignoree et signalee si elle masquerait une donnee ou, sur des barres, si elle est positive |
| y-max | String | \`""\` | non | Borne max de l'axe des VALEURS, memes types que y-min. Pour type radar : si y-min et y-max sont entiers avec une amplitude de 1 a 10, anneaux de grille entiers (stepSize 1) |
| gauge-value | Number | \`null\` | type gauge | Valeur de la jauge (0-100) |
| code-field | String | \`""\` | types map* | Champ contenant le code : departement (map), region (map-reg : code INSEE, cle DSFR Chart IDF/20R/971 ou nom, traduits), academie (map-aca : nom accentue ou non, prefixe « Academie de » retire), code pays ISO 3166-1 alpha-2/alpha-3/numerique OU nom de pays en francais (map-monde : « Allemagne », « l'Allemagne », « Pays-Bas », converti en alpha-2) — prioritaire sur label-field. Une cle hors referentiel est ignoree ET comptee (console + volet Diagnostic) |
| map-highlight | String | \`""\` | non | Departements/regions a surligner |
| map-summary-weight | String | \`""\` | types map* | Champ d'effectif : le resume affiche sous le titre de la carte devient la moyenne PONDEREE (somme valeur x effectif / somme effectif). **A poser pour tout taux** : sans lui, le resume est la moyenne NON ponderee des territoires, qui n'est pas le taux national (ecart mesure : -24 %). Ex : \`map-summary-weight="nb_eleves"\` |
| map-summary-value | String | \`""\` | types map* | Valeur nationale fournie par la page, nombre litteral (\`"5,6"\`), prime sur map-summary-weight |
| map-summary | String | \`""\` | types map* | MODE de synthese du resume, calcule sur les lignes dessinees : \`sum\` (un VOLUME s'additionne — la moyenne d'un nombre de licencies par departement ne mesure rien), \`weighted\` (un TAUX se pondere, exige map-summary-weight), \`avg\` (moyenne non ponderee, le calcul historique), \`none\` (aucun chiffre ; l'en-tete « en France » est celui de DSFR Chart et reste). Absent : comportement inchange. Un mode inconnu est une erreur de configuration, sans resume de repli |
| map-summary-field | String | \`""\` | types map* | Colonne sur laquelle le resume est CALCULE, quand elle n'est pas celle qu'on affiche. Sans lui, le resume porte sur value-field ; avec, value-field ne sert plus qu'au trace et a l'infobulle. Repond au piege de l'arrondi amont (voir plus bas). Ex : \`compute="taux_aff = round(taux, 1)"\` puis \`value-field="taux_aff" map-summary-field="taux"\`. Un champ qu'aucune ligne dessinee ne porte en numerique est une erreur de configuration : aucun resume, jamais de repli sur la colonne affichee |
| reference-lines | String | \`""\` | non | Lignes de reference (overlay) en JSON. Cartesiens uniquement (line, bar, bar-line, scatter). Chaque item : \`{ axis: "x" ou "y", value (string ou number), label?, color?, dash?, position? }\`. \`axis:"x"\` → ligne verticale a une categorie/date ; \`axis:"y"\` → ligne horizontale a un seuil. Ex : \`reference-lines='[{"axis":"x","value":"2026-02","label":"Lancement","color":"#c9191e","dash":true},{"axis":"y","value":3000,"label":"Objectif"}]'\`. |
| targets | String | \`""\` | non | Cibles / objectifs futurs (overlay) en JSON. Types line et bar-line uniquement. Chaque item : \`{ x (echeance, string ou number, requis), value (number, requis), series? (nom de dataset ou index, defaut 0), label?, color? }\`. L'axe X est etendu automatiquement si l'echeance depasse les donnees : trait plein jusqu'au dernier point reel, trajectoire pointillee vers un losange a l'echeance, zone future grisee. Ex : \`targets='[{"x":2030,"value":26,"label":"Cible 2030 : 26 %"}]'\`. |
| targets-zone | String | \`"on"\` | non | Bande grisee + frontiere pointillee realise/projete. \`"off"\` desactive. |
| targets-legend | String | \`""\` | non | Legende sous le graphe : \`""\` = libelles par defaut (« Donnees historiques » / « Trajectoire, cible extrapolee »), \`"off"\` = masquee, \`'["a","b"]'\` = libelles personnalises. |

### Piege : un arrondi en amont fausse le resume d'une carte
Le resume porte sur la colonne \`value-field\` **telle qu'elle arrive au composant**.
L'arrondi au centieme que la carte applique pour se dessiner ne compte pas — le calcul
repart des lignes source. Mais un \`dsfr-data-normalize round="champ:1"\` en amont, qui
est le reflexe pour une infobulle lisible, **reecrit la colonne dans la donnee** : le
composant ne voit jamais la valeur brute, et \`weighted\` pondere alors des valeurs
arrondies. Mesure sur les 101 departements d'une federation sportive : taux national
exact 4,5368, ponderation sur la valeur brute 4,5368, ponderation sur round(x, 1)
**4,5331**. L'ecart reste plausible, donc invisible.

Les deux attributs sont corrects separement ; c'est leur composition qui ment. Le geste :
deriver une colonne d'affichage et laisser la brute intacte, puis pointer le calcul dessus.

\`\`\`html
<dsfr-data-normalize id="n" source="licences"
  compute="lics_pop_aff = round(lics_pop, 1)"></dsfr-data-normalize>
<dsfr-data-chart source="n" type="map" code-field="dep"
  value-field="lics_pop_aff" map-summary-weight="pop"
  map-summary-field="lics_pop"></dsfr-data-chart>
\`\`\`

Sur une somme l'ecart d'un arrondi amont reste marginal ; sur \`weighted\` il ne l'est pas.

### Bornes d'axe : quel attribut agit sur quel type

Regle : pour chaque couple attribut x type, la borne AGIT ou elle est SIGNALEE par un avertissement console — jamais ignoree en silence.

| Type | y-min / y-max | x-min / x-max |
|------|---------------|---------------|
| line, scatter | axe vertical (valeurs) | axe horizontal SI les etiquettes sont numeriques (annees, mesures) ; sinon sans effet, signale |
| bar | axe vertical (valeurs) | sans effet, signale (axe d'etiquettes) |
| bar + horizontal | axe des valeurs, qui est l'axe horizontal | meme axe — l'emporte si les deux sont ecrits |
| bar-line | axe des barres (a gauche) ; l'axe de la ligne (a droite) n'a pas de borne | sans effet, signale |
| radar | echelle radiale | sans effet, signale |
| pie, gauge, map* | sans effet, signale (pas d'axe) | sans effet, signale |

- **La borne est posee exactement** : \`y-min="5"\` sur une courbe donne un axe qui part de 5, \`y-max="37"\` un axe qui s'arrete a 37 (pas d'arrondi a la graduation voisine).
- **Une borne ne masque jamais une donnee** (hors radar) : un minimum au-dessus de la plus petite valeur, un maximum en dessous de la plus grande (du plus grand cumul pour des barres empilees) sont ignores et signales. Pour restreindre ce qui est affiche, filtrer en amont (dsfr-data-query \`where\`).
- **Des barres partent de zero** (bar, bar-line) : un minimum positif est ignore et signale — tronquer l'axe fausserait la comparaison des longueurs. Seul un minimum negatif ou nul agit. Pour un axe qui ne part pas de zero, utiliser une courbe.
- Petits multiples : poser les memes \`y-min\` / \`y-max\` sur chaque graphique pour une echelle commune.

### Attributs par type de graphique
| Type | Attributs essentiels | Attributs optionnels |
|------|---------------------|---------------------|
| bar | source, type, label-field, value-field | horizontal, stacked, highlight-index, selected-palette, y-min, y-max |
| line | source, type, label-field, value-field | x-min, x-max, y-min, y-max, value-field-2 |
| pie | source, type, label-field, value-field | fill (false=anneau, true=camembert plein) |
| radar | source, type, label-field, value-field | value-field-2, name, y-min, y-max |
| scatter | source, type, label-field, value-field | x-min, x-max, y-min, y-max |
| gauge | source, type, gauge-value | - |
| bar-line | source, type, label-field, value-field, value-field-2 | name, unit-tooltip, unit-tooltip-bar, y-min, y-max (axe des barres) |
| map | source, type, code-field, value-field | selected-palette, map-highlight, map-summary, map-summary-weight, map-summary-value |
| map-reg | source, type, code-field, value-field | selected-palette, map-highlight, map-summary, map-summary-weight, map-summary-value |
| map-aca | source, type, code-field, value-field | selected-palette, map-highlight, map-summary, map-summary-weight, map-summary-value |
| map-monde | source, type, code-field, value-field | selected-palette, map-highlight, map-summary, map-summary-weight, map-summary-value |

### Exemples
\`\`\`html
<!-- Barres verticales -->
<dsfr-data-chart source="stats" type="bar"
  label-field="region" value-field="population"
  selected-palette="categorical">
</dsfr-data-chart>

<!-- Barres horizontales empilees -->
<dsfr-data-chart source="data" type="bar"
  label-field="catégorie" value-field="valeur"
  horizontal stacked>
</dsfr-data-chart>

<!-- Combine barres + ligne -->
<dsfr-data-chart source="data" type="bar-line"
  label-field="mois" value-field="ca" value-field-2="objectif"
  name='["CA","Objectif"]'
  unit-tooltip="EUR" unit-tooltip-bar="EUR">
</dsfr-data-chart>

<!-- Anneau (défaut de pie) -->
<dsfr-data-chart source="repartition" type="pie"
  label-field="catégorie" value-field="montant"
  unit-tooltip="%">
</dsfr-data-chart>

<!-- Camembert plein -->
<dsfr-data-chart source="repartition" type="pie"
  label-field="catégorie" value-field="montant" fill>
</dsfr-data-chart>

<!-- Carte par departement -->
<dsfr-data-chart source="dept-data" type="map"
  code-field="code_dept" value-field="valeur"
  selected-palette="sequentialAscending">
</dsfr-data-chart>

<!-- Carte par region -->
<dsfr-data-chart source="reg-data" type="map-reg"
  code-field="code_reg" value-field="valeur">
</dsfr-data-chart>

<!-- Carte par academie (noms en majuscules : PARIS, LYON...) -->
<dsfr-data-chart source="aca-data" type="map-aca"
  code-field="academie" value-field="valeur">
</dsfr-data-chart>

<!-- Carte mondiale (codes pays ISO : FR, US ou FRA, USA ou 250, 840) -->
<dsfr-data-chart source="pays-data" type="map-monde"
  code-field="code_pays" value-field="valeur"
  selected-palette="sequentialAscending">
</dsfr-data-chart>

<!-- Jauge -->
<dsfr-data-chart type="gauge" gauge-value="73"></dsfr-data-chart>
\`\`\`

### Habillage DataBox (optionnel)

L'attribut \`databox\` active l'habillage DataBox DSFR autour du graphique :
cadre editorial avec titre, source, date, switch chart/tableau integre, screenshot PNG,
téléchargement CSV, plein écran, tendance. Le tableau intégré rend ses nombres en fr-FR
(« 2,27 », au plus 2 décimales ; une valeur non nulle inférieure à 0,01 garde deux chiffres
significatifs, 0,00123 → « 0,0012 », jamais « 0 »), comme celui de dsfr-data-a11y ; sa colonne de libellé porte
ce que l'axe affiche (\`empty-label\` compris) et son en-tête l'alias de \`label-field\`.

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| databox | Boolean | \`false\` | Active l'habillage DataBox DSFR |
| databox-title | String | \`""\` | Titre affiche dans l'en-tete (ex: "Population par region") |
| heading-level | Number | \`3\` | Niveau de titre HTML du titre DataBox (2 à 6, borné) — \`heading-level="2"\` rend un h2, à caler sur la hiérarchie de la page (RGAA 9.1) |
| databox-source | String | \`""\` | Source des données (ex: "INSEE, RP 2021") |
| databox-date | String | \`""\` | Date des données (ex: "Mars 2024"). Prime sur databox-date-field |
| databox-date-field | String | \`""\` | Colonne de dates ISO (AAAA-MM-JJ) : la plus récente est affichée comme date, formatée JJ/MM/AAAA (ex: \`databox-date-field="gazole_maj"\`) |
| databox-download | Boolean | \`false\` | Bouton téléchargement CSV |
| databox-screenshot | Boolean | \`false\` | Bouton screenshot PNG |
| databox-fullscreen | Boolean | \`false\` | Bouton qui ouvre la fenêtre d'information. N'apparaît qu'AVEC databox-modal-title : seul, il ne rend rien (avertissement console). Le graphique n'est pas agrandi |
| databox-trend | String | \`""\` | Tendance (ex: "+5.2" ou "-3.1") |
| databox-tooltip-title | String | \`""\` | Titre du tooltip info (texte) |
| databox-tooltip-content | String | \`""\` | Contenu du tooltip info (texte, aucune balise) |
| databox-modal-title | String | \`""\` | Titre de la fenêtre d'information (texte). Exige databox-fullscreen : sans lui, aucune fenêtre |
| databox-modal-content | String | \`""\` | Contenu de la fenêtre, en HTML SIMPLE : p, strong, em, a, ul/li, table, img. Script, iframe, style, attribut on*, URL javascript: et data: sont retirés avant affichage |
| databox-default-source | String | \`""\` | SANS EFFET avec dsfr-data-chart (une seule source, aucun sélecteur) : ne pas l'écrire |
| databox-actions | String | \`""\` | Entrées ajoutées au menu « Plus d'actions » : tableau JSON de libellés, ex. \`'["Source officielle","Méthode"]'\`. Une entrée n'a AUCUN comportement : la page la branche par \`data-action\` |

Trois règles du cadre (#1289) :

- **Le menu « Plus d'actions », l'infobulle et la fenêtre ne s'ouvrent qu'avec le JavaScript du DSFR**
  (\`dsfr.module.min.js\`, chargé par la page). Sans lui, le téléchargement CSV et la capture du cadre sont
  hors d'atteinte ; le composant le dit dans la console. Le basculement graphique / tableau, lui, marche sans.
- **Une action de \`databox-actions\` est un bouton sans comportement.** Il porte \`data-action\` (le libellé
  en minuscules, sans accents, tout autre caractère en tiret : « Source officielle » → \`source-officielle\`)
  et \`data-id\` (l'id du cadre). La page écoute le clic :
  \`document.addEventListener('click', (e) => { if (e.target.closest('[data-action="source-officielle"]')) … })\`.
  Une valeur mal formée (JSON invalide, pas un tableau, entrée qui n'est pas une chaîne) est une erreur de
  configuration (\`data-dsfr-config-error\`) : les entrées fautives sont écartées, le cadre reste affiché.
- **Deux attributs reçoivent du HTML**, \`databox-modal-content\` et \`unit-tooltip\` (\`unit-tooltip-bar\`) ;
  tous les autres (titre, source, date, tendance, infobulle, noms de séries, libellés) sont rendus comme du
  texte. Le HTML est nettoyé — le contenu actif est retiré — mais une valeur lue dans les DONNÉES s'échappe
  quand même avant d'y être écrite.

Quand \`databox\` est active, dsfr-data-a11y ne doit PAS inclure \`table\` ni \`download\`
(DataBox les fournit déjà). Conserver uniquement \`description\` sur dsfr-data-a11y.

La vue tableau de la DataBox reprend ce que le graphique trace : une colonne par champ de valeur
(\`value-field\`, \`value-field-2\`, \`value-fields\`, en-tête = libellé de légende) ; au format long
(\`series-field\`), une ligne par libellé et une colonne par série. Elle montre 100 lignes au plus
et l'annonce sous le tableau (« Affichage limité aux 100 premières lignes sur N. »).

\`\`\`html
<!-- Graphique avec habillage DataBox -->
<dsfr-data-chart source="data" type="bar"
  label-field="region" value-field="total"
  databox
  databox-title="Population par region"
  databox-source="INSEE, RP 2021"
  databox-date="Mars 2024"
  databox-download>
</dsfr-data-chart>
<dsfr-data-a11y for="chart" source="data"
  description="L'Ile-de-France concentre la majorite de la population.">
</dsfr-data-a11y>
\`\`\`` + reference('dsfr-data-chart'),
  },

  dsfrDataList: {
    id: 'dsfrDataList',
    name: 'dsfr-data-list',
    description: 'Tableau de données avec recherche, filtres, tri, pagination et export CSV/HTML',
    trigger: [
      'tableau',
      'table',
      'liste',
      'colonnes',
      'pagination',
      'exporter',
      'csv',
      'html',
      'recherche',
      'datalist',
    ],
    content:
      `## <dsfr-data-list> - Tableau de données

Affiche un tableau DSFR filtrable, triable, paginable avec export CSV et/ou HTML.
Se connecte a une dsfr-data-source ou dsfr-data-query via l'attribut \`source\`.

### Format des données
Attend un tableau d'objets plats. Les colonnes sont définies par l'attribut \`columns\`
au format \`"cle_json:Label affiche, cle2:Label2"\`. Si \`columns\` est omis, toutes
les clés présentes dans les données deviennent colonnes (ordre d'apparition, libellé = clé) :
le tableau suit un schéma dynamique — c'est le consommateur naturel d'un \`dsfr-data-pivot\`
dont les colonnes suivent une facette (#255, #640). \`columns-auto\` combine les deux :
les colonnes déclarées (libellées, en tête) puis celles des données.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | ID de la source ou query |
| columns | String | \`""\` | non | Definition des colonnes : \`"key:Label, key2:Label2"\`. Omis : toutes les clés des données (ordre d'apparition). Alias deprecie : \`colonnes\` |
| columns-auto | Boolean | \`false\` | non | Complète \`columns\` avec les clés des données absentes de la liste (libellé = clé) : colonnes figées en tête, dynamiques ensuite (#640) |
| search | Boolean | \`false\` | non | Afficher la barre de recherche full-text (desactivee en pagination serveur, #304). Recherche TOLERANTE, la meme que \`dsfr-data-search\` : sous-chaine dans tous les champs de la ligne (hors champs \`_...\`), casse ET accents ignores — « beziers » trouve « Béziers » (#1285). Alias deprecie : \`recherche\` |
| filters | String | \`""\` | non | Colonnes filtrables (dropdown) : \`"col1,col2"\`. Alias deprecie : \`filtres\` |
| sort | String | \`""\` | non | Tri par défaut : \`"col:asc"\` ou \`"col:desc"\`. Alias deprecie : \`tri\` |
| pagination | Number | \`0\` | non | Lignes par page (0 = tout afficher sans pagination) |
| caption | String | \`""\` | non | Titre du tableau (RGAA 5.4), rendu dans \`caption\` masqué visuellement ; à défaut dérivé de \`aria-label\` (#669) |
| decimals | Number | — | non | Nombre de décimales des cellules numériques ; absent : au plus 2, format fr-FR (#666) |
| export | String | \`""\` | non | Formats d'export : \`"csv"\`, \`"html"\` ou \`"csv,html"\` |
| url-sync | Boolean | \`false\` | non | Synchronise le numero de page dans l'URL (?page=N) via replaceState |
| url-page-param | String | \`"page"\` | non | Nom du parametre URL pour la page |
| server-sort | Boolean | \`false\` | non | Delegue le tri au serveur (retour page 1 automatique, #304). Alias deprecie : \`server-tri\` |
| refine-on-click | String | \`""\` | non | Champ dont la valeur de la ligne cliquee devient un filtre \`eq\` (#734) : premier clic = filtre, second clic sur la meme ligne = retrait, autre ligne = remplacement. Avec \`context\` (recommande) : filtre du dsfr-data-context (tag, URL, dialecte de chaque cible). Sans \`context\` : commande directe a \`source\` (whereKey \`list-select-ID\`) |
| context | String | \`""\` | non | Id du dsfr-data-context auquel s'enregistrer en \`refine-on-click\` (#734, ADR-104). Peut etre declare apres le tableau |
| label | String | \`""\` | non | Libelle du tag du contexte en \`refine-on-click\` (defaut : le libelle de la colonne filtree, sinon le nom du champ) |
| cell-class | String | \`""\` | non | Classe CSS d'une cellule pilotee par une colonne calculee (#740) : \`"colonne:colonne_classe"\`, plusieurs paires separees par des virgules ; \`"colonne"\` seul classe la cellule par sa propre valeur |

### Colorer une cellule selon un seuil (cell-class, #740)
Il n'y a pas de \`threshold-*\` par colonne sur le tableau : la voie est **colonne calculee →
classe**. Le \`compute\` de \`dsfr-data-normalize\` sait deja produire une tranche (#671) ;
\`cell-class\` en fait la classe de la cellule. Une seule mecanique, et le critere RGAA 1.4.1
satisfait par construction : la valeur textuelle existe deja dans une colonne. Quand cette
colonne n'est PAS affichee, le tableau la restitue dans la cellule en texte masque
visuellement — l'information n'est jamais portee par la seule couleur.

La valeur de la colonne de classe devient la classe (plusieurs classes separees par des
espaces) ; seuls les identifiants CSS sont retenus, le reste est ignore.
**Elle peut donc etre une phrase, pas seulement un slug** : une colonne qui vaut « occupation
saturée » produit les deux classes \`occupation\` et \`saturée\` (accents acceptes), ET le texte
restitue aux lecteurs d'ecran est la valeur entiere, telle quelle. Inutile de fabriquer un code
technique a cote du libelle : cibler \`.saturée\` dans la feuille de style suffit.

\`\`\`html
<dsfr-data-normalize id="avec-seuil" source="brut"
  compute="alerte = when taux_reponse >= 50 then 'seuil-ok' else 'seuil-bas'"></dsfr-data-normalize>

<dsfr-data-list source="avec-seuil"
  columns="service:Service, taux_reponse:Taux de reponse, alerte:Seuil"
  cell-class="taux_reponse:alerte"></dsfr-data-list>

<style>
  .seuil-bas { background: var(--background-contrast-error); font-weight: 700; }
  .seuil-ok  { background: var(--background-contrast-success); }
</style>
\`\`\`

### Le clic sur une ligne filtre les autres vues (refine-on-click, #734)
Meme mecanique que \`dsfr-data-map-layer refine-on-click\` (#681), meme mixin : le tableau
devient un filtre du \`dsfr-data-context\`. Une colonne de selection est ajoutee en tete du
tableau, avec un vrai \`<button>\` par ligne : atteignable au clavier, annonce comme un bouton,
etat porte par \`aria-pressed\` et par le libelle (« Filtrer sur Paris » / « Retirer le filtre
Paris »), jamais par la seule couleur. La ligne selectionnee porte aussi \`aria-current="true"\`.
Le clic n'importe ou sur la ligne fait la meme bascule (confort a la souris) sans voler le clic
d'un lien rendu dans une cellule. L'evenement \`dsfr-data-select\` \`{ record, elementId, selected }\`
est emis a chaque bascule (bubbles, composed). Meme chose sur \`dsfr-data-display\`.

\`\`\`html
<dsfr-data-context id="ctx" sources="details" url-sync></dsfr-data-context>
<dsfr-data-list source="communes" columns="commune:Commune, population:Population"
  refine-on-click="commune" context="ctx"></dsfr-data-list>
<dsfr-data-context-tags for="ctx"></dsfr-data-context-tags>
<dsfr-data-chart source="details" type="bar" label-field="annee" value-field="valeur"></dsfr-data-chart>
\`\`\`

### Tri serveur
Avec \`server-sort\`, le clic sur un en-tete de colonne envoie une commande \`{ orderBy }\`
au source upstream (relais automatique du dsfr-data-query) au lieu de trier localement. Les données
reviennent déjà triees du serveur.

### Pagination serveur
Quand la source est un \`dsfr-data-source\` avec \`paginate\`, dsfr-data-list détecté automatiquement
la pagination serveur via les metadonnees (\`meta.total\`, \`meta.page_size\`).
Chaque changement de page declenche un nouvel appel API (pas de pagination client).
Le total affiche vient de \`meta.total\`. La recherche et le tri ne s'appliquent qu'a la page courante.

### Pagination et format des cellules
La pagination suit le motif DSFR : première/dernière page, ellipses (\`1 2 3 … 115\`), et
« Page N sur M » affiché et annoncé aux lecteurs d'écran (\`aria-current="page"\` sur la page
courante). M vient de \`meta.total\` en mode serveur, sinon du nombre de lignes filtrées.
Les cellules numériques (\`typeof number\`) sont rendues en fr-FR : \`2.27\` → « 2,27 », au plus
2 décimales, ou exactement \`decimals\` décimales. Sans \`decimals\`, une valeur non nulle
inférieure à 0,01 en valeur absolue garde deux chiffres significatifs (0,00123 → « 0,0012 ») :
une cellule n'affiche jamais « 0 » pour une valeur qui ne l'est pas. Les chaînes ne sont JAMAIS reformatées
(codes INSEE, SIREN, années en texte restent intacts) et l'export CSV/HTML reste brut.
Pour arrondir la donnée elle-même (et pas seulement l'affichage), \`normalize round="champ:2"\`
reste disponible.

### Synchronisation URL
Avec \`url-sync\`, le numero de page est synchronise dans l'URL via \`replaceState\`.
L'attribut \`url-page-param\` permet de personnaliser le nom du parametre (défaut: "page").
Quand la page est 1, le parametre est supprime de l'URL pour des URLs plus propres.
Fonctionne avec la pagination client et serveur. Compatible avec les autres params URL (facettes, recherche).

### Exemples
\`\`\`html
<!-- Tableau simple -->
<dsfr-data-list source="data"
  columns="nom:Nom, email:Email, ville:Ville">
</dsfr-data-list>

<!-- Tableau complet avec toutes les fonctionnalites -->
<dsfr-data-list source="sites"
  columns="nom:Nom du site, ministere:Ministere, score_rgaa:Score RGAA"
  search
  filters="ministere"
  sort="score_rgaa:desc"
  pagination="20"
  export="csv,html">
</dsfr-data-list>
\`\`\`` + reference('dsfr-data-list'),
  },

  dsfrDataDisplay: {
    id: 'dsfrDataDisplay',
    name: 'dsfr-data-display',
    description: 'Affichage dynamique de données via template HTML (cartes, tuiles, listes)',
    trigger: [
      'cartes',
      'carte',
      'tuiles',
      'tuile',
      'cards',
      'tiles',
      'display',
      'template',
      'affichage',
      'liste de resultats',
      'motif repetitif',
      'un graphique par ligne',
      'un kpi par ligne',
      'composant par ligne',
      'repeter',
      'ng-repeat',
    ],
    content:
      `## <dsfr-data-display> - Affichage dynamique via template

Généré des elements HTML repetitifs (cartes DSFR, tuiles, callouts, etc.) a partir
d'un template et d'une source de données. Chaque element du tableau de données produit
une instance du template avec les valeurs injectees.

### Syntaxe du template
Le template est défini dans un element \`<template>\` enfant du composant.
Les placeholders sont remplaces pour chaque element de données :

Grammaire d'un placeholder : \`{{chemin[:format[:arg]][|défaut]}}\` — l'argument du format vient
après un second \`:\` ; il ne peut pas contenir \`|\` (qui ouvre le défaut).

| Syntaxe | Description |
|---------|-------------|
| \`{{champ}}\` | Valeur echappee (HTML-safe) |
| \`{{{champ}}}\` | Valeur brute (non echappee — utiliser avec precaution) |
| \`{{champ\\|défaut}}\` | Valeur avec fallback si null/undefined |
| \`{{champ:number}}\` | Valeur avec separateur de milliers (ex: 32073247 → 32 073 247) |
| \`{{champ:number:2}}\` | Nombre fr-FR avec 2 décimales fixes |
| \`{{champ:number\\|0}}\` | Format number + fallback si null |
| \`{{champ:date}}\` | Date JJ/MM/AAAA depuis une ISO (\`2026-09-09T10:00:00Z\` → \`09/09/2026\`), « — » si invalide |
| \`{{champ:datetime}}\` | Date et heure JJ/MM/AAAA HH:MM |
| \`{{tags}}\` | Un tableau (champ multivalué ODS/Grist) est joint par \`, \` |
| \`{{tags:join: / }}\` | Tableau joint par le séparateur donné, espaces compris |
| \`{{lien:url}}\` | URL filtrée : seuls \`http:\`, \`https:\`, \`mailto:\`, \`tel:\` et les URL relatives passent, sinon chaîne vide. **À utiliser dans tout \`href\`** |
| \`{{champ.sous.clé}}\` | Acces aux proprietes imbriquees (dot notation) |
| \`{{$index}}\` | Index de l'element dans le tableau (0-based) |
| \`{{$uid}}\` | Identifiant unique de l'element (base sur uid-field ou index) |

### Blocs conditionnels
\`{{#if champ}}…{{/if}}\` affiche son contenu si la valeur existe (ni null, undefined, chaîne vide,
tableau vide ni false) ; \`{{#unless champ}}…{{/unless}}\` est le complément. Les blocs ne s'imbriquent
pas. Le bloc doit englober du texte, des éléments complets ou la valeur d'un attribut : placé entre
deux attributs d'une balise, il est découpé par l'analyse HTML du \`<template>\` et ignoré.

\`\`\`html
<!-- Lien optionnel : rien si le champ est vide, lien filtré sinon -->
{{#if site_web}}<a class="fr-link" href="{{site_web:url}}">Site web</a>{{/if}}
{{#unless site_web}}<span class="fr-text--mention-grey">Pas de site</span>{{/unless}}
\`\`\`

### Bloc de répétition (#737)
\`{{#each champ}}…{{/each}}\` répète son contenu pour chaque élément d'un champ tableau —
la seule façon de rendre un champ multivalué en liste structurée (sinon il est aplati par
\`{{tags}}\` ou \`{{tags:join: / }}\`). Dans le bloc :

- \`{{.}}\` = l'élément courant, toujours échappé, et les formats de la grammaire s'y
  appliquent (\`{{.:number}}\`, \`{{.:date}}\`, \`{{.:url}}\`) ;
- \`{{$index}}\` = le rang de l'élément (0-based), qui masque l'index de ligne ;
- les autres placeholders désignent toujours les champs de l'enregistrement.

Un tableau vide, un \`null\` ou un champ absent ne rendent RIEN (pas de \`<li>\` vide) ; les
éléments vides sont ignorés ; une valeur scalaire vaut un élément unique. Comme \`{{#if}}\`,
le bloc ne s'imbrique pas (un \`{{#each}}\` dans un \`{{#if}}\` n'est pas développé).

Il n'existe PAS de pipe qui rendrait du balisage (\`:tags\` et compagnie) : le moteur échappe
toujours, un pipe produisant du HTML ouvrirait une surface d'injection.

\`\`\`html
<ul class="fr-tags-group">
  {{#each besoins}}<li><p class="fr-tag">{{.}}</p></li>{{/each}}
</ul>
\`\`\`

Recette de transition (versions antérieures à 0.22, sans bloc) : rendre le lien toujours et le
masquer en CSS quand l'attribut est vide — \`a[href=""] { display: none; }\`.

### Un composant dsfr-data par ligne : le gabarit peut contenir des composants

Le gabarit n'est pas limite a du HTML inerte : il est rendu par \`innerHTML\`, donc les
composants \`dsfr-data-*\` qu'il contient sont rehausses comme n'importe quel element de la
page. C'est **la voie native pour repeter un graphique, un KPI ou une liste sur les lignes
d'une source** — l'equivalent d'un \`ng-repeat\` autour d'un \`<ods-chart>\` — et elle tient en
trois idees :

1. **Repeter** : le \`<template>\` du display contient le ou les composants.
2. **Scoper** : une \`dsfr-data-query\` par ligne, dont l'\`id\` et le \`where\` sont interpoles
   (\`id="q-{{code}}" where="code:eq:{{code}}"\`), filtre pour cette ligne une source
   **deja chargee en entier**. Les composants de la ligne consomment cet id.
3. **Choisir le type depuis un champ** : \`type="{{champ}}"\` — un recodage prealable par
   \`dsfr-data-normalize compute="type_graphique = when … then 'line' else 'bar'"\` si le
   jeu ne porte pas directement un type DSFR Chart.

\`\`\`html
<!-- La table des questions : une ligne par question -->
<dsfr-data-source id="questions" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr" dataset-id="bfn-table-de-correspondance"
  fetch-mode="export" max-records="200"></dsfr-data-source>
<!-- Les scores : UNE requete, chargee une fois — les queries du gabarit filtrent en local -->
<dsfr-data-source id="scores" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr" dataset-id="questions-reponses"
  select="code_unifie, annee, score" where="region = 'Toutes régions'"
  fetch-mode="export" max-records="5000"></dsfr-data-source>

<dsfr-data-display source="questions" per-row="1 md:2">
  <template>
    <h4>{{libelle_unifie}}</h4>
    <dsfr-data-query id="q-{{code_unifie}}" source="scores"
      where="code_unifie:eq:{{code_unifie}}"
      group-by="annee" aggregate="score:sum" order-by="annee:asc"></dsfr-data-query>
    <dsfr-data-chart source="q-{{code_unifie}}" type="bar"
      label-field="annee" value-field="score__sum" name="{{libelle_unifie}}"></dsfr-data-chart>
  </template>
</dsfr-data-display>
\`\`\`

Mesure (0.30.0, Chromium headless, sources inline) : 119 lignes × (query + graphique) rendues
en **410 ms** jusqu'au 119e canvas ; une re-emission de la source des scores — ce que fait un
filtre de \`dsfr-data-context\` — fait re-emettre les 119 queries en **29 ms** ; aucune erreur.
Chaque ligne coute deux abonnes au bus (≈ 250 ecouteurs \`document\` par type d'evenement).

**Les limites, ecrites :**

- **Pas d'imbrication.** Un \`dsfr-data-display\` dans le gabarit d'un autre ne marche pas : la
  passe de substitution consomme aussi les \`{{…}}\` du \`<template>\` interieur avec la ligne
  exterieure (champ inconnu → chaine vide), et il n'existe pas d'echappement de \`{{\`. Le
  niveau exterieur s'ecrit en HTML statique (un accordeon par chapitre, un display par accordeon).
- **Re-creation totale.** Chaque emission de la source *repetee* reecrit tout l'\`innerHTML\` :
  les composants sont detruits et recrees (119 graphiques : ≈ 640 ms, remontage Vue/Chart.js).
  Garder la source repetee stable (une table de reference) ; le filtre transverse doit viser la
  source *scopee* (\`scores\`), dont la re-emission ne touche que les queries.
- **Pas de delegation serveur derriere un id scope.** La query du gabarit lit une source
  partagee par N lectrices : son \`where\` reste client, sans avertissement — c'est voulu (un
  fetch, N filtres). Les composants qui ont besoin d'un adaptateur (\`dsfr-data-facets\`,
  \`dsfr-data-search\`) ne fonctionnent pas branches sur \`q-{{…}}\`.
- **Un attribut booleen ne se conditionne pas** dans la balise (\`horizontal\`) : ecrire deux
  elements complets sous \`{{#if champ}}…{{/if}}\` et \`{{#unless champ}}…{{/unless}}\`.

**Deux limites levees en 0.31.0 :**

- **Un id reutilise ne purge plus le cache** (#893). A la re-creation, l'ancienne instance
  purgeait a sa deconnexion le cache de son \`id\`, que la nouvelle venait de remplir : un
  consommateur monte plus tard sur \`q-001\` lisait du vide. La purge n'a desormais lieu que si
  plus aucun element du document ne porte cet \`id\` (meme garde dans \`dsfr-data-source\`).
- **Le gabarit est recapture** (#894). Charge en \`<head>\` sans \`defer\`, le display capturait
  son \`<template>\` avant qu'il soit analyse et ne rendait rien ; une seconde capture a lieu a
  la fin de l'analyse du document. Charger le bundle **en fin de body** (ou en
  \`type="module"\`) reste la pose recommandee.

**Ce qui n'est pas leve, et n'a pas a l'etre ici :** l'identite des instances a la re-emission,
l'imbrication et les attributs booleens conditionnels sont le contrat de \`dsfr-data-repeat\`
(composant de structure, ADR-135). Regle d'usage : **\`display\` quand la ligne est du contenu,
\`repeat\` quand la ligne est un pipeline.** L'exemple ci-dessus reste valide tel quel.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | ID de la source, query ou normalize |
| per-row | String | \`""\` | non | Nombre d'éléments par ligne (1, 2, 3, 4, 6), prime sur \`cols\` (#790) |
| cols | Number | \`1\` | non | Ancien nom de \`per-row\`, même sens — toujours accepté |
| pagination | Number | \`0\` | non | Elements par page (0 = tout afficher) |
| empty | String | \`"Aucun resultat"\` | non | Message quand le tableau est vide |
| idle-message | String | \`"Choisissez un filtre pour afficher les données"\` | non | Message rendu quand l'amont attend un filtre (\`require-where\`, #690) — distinct de \`empty\`, qui répond à une requête revenue vide. |
| gap | String | \`"fr-grid-row--gutters"\` | non | Classe CSS de gap pour la grille |
| uid-field | String | \`""\` | non | Champ de données pour l'ID unique par item. Chaque item recoit un id="item-{valeur}" pour ancrage URL |
| url-sync | Boolean | \`false\` | non | Synchronise le numero de page dans l'URL (?page=N) via replaceState |
| url-page-param | String | \`"page"\` | non | Nom du parametre URL pour la page |
| refine-on-click | String | \`""\` | non | Champ dont la valeur de l'element clique devient un filtre \`eq\` (#734) : premier clic = filtre, second clic sur le meme element = retrait, autre element = remplacement. Avec \`context\` (recommande) : filtre du dsfr-data-context (tag, URL, dialecte de chaque cible). Sans \`context\` : commande directe a \`source\` (whereKey \`display-select-ID\`) |
| context | String | \`""\` | non | Id du dsfr-data-context auquel s'enregistrer en \`refine-on-click\` (#734, ADR-104). Peut etre declare apres le composant |
| label | String | \`""\` | non | Libelle du tag du contexte en \`refine-on-click\` (defaut : le nom du champ) |

### Le clic sur un element filtre les autres vues (refine-on-click, #734)
Meme mecanique et meme mixin que \`dsfr-data-list\` et \`dsfr-data-map-layer\`. Chaque element
recoit un vrai \`<button>\` « Filtrer sur … » : atteignable au clavier, annonce comme un bouton,
etat porte par \`aria-pressed\` et par son libelle (« Retirer le filtre … » une fois selectionne),
jamais par la seule couleur ; l'element selectionne porte \`aria-current="true"\`. Le clic
n'importe ou sur l'element fait la meme bascule, sans voler le clic d'un lien du template.
Evenement \`dsfr-data-select\` \`{ record, elementId, selected }\` (bubbles, composed).

### Pagination serveur
Quand la source est un \`dsfr-data-source\` avec \`paginate\`, dsfr-data-display détecté automatiquement
la pagination serveur via les metadonnees (\`meta.total\`, \`meta.page_size\`).
Chaque changement de page declenche un nouvel appel API. Les données recues sont affichees
telles quelles (pas de slicing client). Le nombre total de pages vient de \`meta.total / meta.page_size\`.

### Synchronisation URL
Avec \`url-sync\`, le numero de page est synchronise dans l'URL via \`replaceState\`.
L'attribut \`url-page-param\` permet de personnaliser le nom du parametre (défaut: "page").
Quand la page est 1, le parametre est supprime de l'URL. Compatible avec les autres params URL.

### Exemples
\`\`\`html
<!-- Cartes DSFR en grille 3 colonnes avec pagination -->
<dsfr-data-display source="data" per-row="3" pagination="12">
  <template>
    <div class="fr-card">
      <div class="fr-card__body">
        <div class="fr-card__content">
          <h3 class="fr-card__title">{{titre}}</h3>
          <p class="fr-card__desc">{{description}}</p>
        </div>
        <div class="fr-card__footer">
          <p class="fr-badge fr-badge--sm">{{catégorie}}</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>

<!-- Tuiles DSFR simples -->
<dsfr-data-display source="data" per-row="4">
  <template>
    <div class="fr-tile">
      <div class="fr-tile__body">
        <div class="fr-tile__content">
          <h3 class="fr-tile__title">{{nom}}</h3>
          <p class="fr-tile__desc">{{description|Pas de description}}</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>

<!-- Montants avec separateurs de milliers -->
<dsfr-data-display source="data" per-row="3" pagination="12">
  <template>
    <div class="fr-card">
      <div class="fr-card__body">
        <div class="fr-card__content">
          <h3 class="fr-card__title">{{nom}}</h3>
          <p class="fr-card__desc">Budget : {{montant:number}} \u20ac</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>

<!-- Cartes avec identifiants uniques et ancrage URL (ex: page.html#item-42) -->
<dsfr-data-display source="data" per-row="3" pagination="12" uid-field="id">
  <template>
    <div class="fr-card">
      <div class="fr-card__body">
        <div class="fr-card__content">
          <h3 class="fr-card__title">
            <a href="#{{$uid}}">{{titre}}</a>
          </h3>
          <p class="fr-card__desc">{{description}}</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>
\`\`\`` + reference('dsfr-data-display'),
  },

  // ---------------------------------------------------------------------------
  // Composants DSFR Chart natifs
  // ---------------------------------------------------------------------------

  dsfrChartNative: {
    id: 'dsfrChartNative',
    name: 'Composants DSFR Chart natifs',
    description: 'Attributs detailles des composants line-chart, bar-chart, pie-chart, etc.',
    trigger: [
      'dsfr',
      'natif',
      'officiel',
      'accessibilité',
      'rgaa',
      'bar-chart',
      'line-chart',
      'pie-chart',
      'map-chart',
      'gauge-chart',
    ],
    content: `## Composants DSFR Chart natifs

Les composants DSFR Chart sont des Web Components Vue utilises en interne par dsfr-data-chart.
En usage direct (sans dsfr-data-chart), ils acceptent des données au format JSON stringifie.

NOTE : preferer dsfr-data-chart qui gere automatiquement le format de données.
N'utiliser les composants natifs que pour des cas avances.

### Format des données
\`\`\`html
x='[["Jan","Fev","Mar"]]'     <!-- Labels (tableau imbrique) -->
y='[[100, 200, 150]]'         <!-- Valeurs (tableau imbrique) -->
<!-- Multi-séries -->
x='[["Jan","Fev"],["Jan","Fev"]]'
y='[[100, 200],[150, 180]]'
name='["Série A","Série B"]'
\`\`\`

### <bar-chart>
- horizontal : barres horizontales
- stacked : barres empilees
- highlight-index='[3]' : mettre en avant une barre — avec selected-palette="neutral" seulement

### <line-chart>
- x-min, x-max, y-min, y-max : bornes SUGGEREES des axes (elles ne font qu'elargir l'axe, et sont arrondies a la graduation voisine). Via dsfr-data-chart, les bornes sont posees exactement — voir « Bornes d'axe »

### <pie-chart>
- fill="true" : camembert plein (défaut: anneau/donut)

### <gauge-chart>
- percent : valeur actuelle (0-100)
- init : valeur de depart
- target : valeur cible

### <scatter-chart>
- x, y : coordonnees des points

### <radar-chart>
- Multi-séries pour comparer des profils
- scale-min, scale-max : bornes de l'echelle radiale (via y-min/y-max de dsfr-data-chart)

### <map-chart> (cartes choroplethes — API unifiee DSFR Chart 2.1)
- level : decoupage — "dep" (défaut), "reg", "aca", "monde"
- data : JSON code -> valeur, selon le level :
  - level="dep" : data='{"75": 95, "69": 78, "2A": 60}' (codes 01-95, 2A, 2B, 971-976)
  - level="reg" : data='{"11": 95, "84": 78}' (codes region INSEE)
  - level="aca" : data='{"PARIS": 95, "LYON": 78}' (noms d'academie majuscules)
  - level="monde" : data='{"FR": 95, "US": 78}' (ISO 3166-1 alpha-2)
- name : nom de l'indicateur
- value-nat : valeur nationale de reference
- selected-palette : palette de couleurs

### <map-chart-reg region="..."> (zoom sur UNE region)
- Zoome sur une region donnee, data par departement de cette region
- Ex : region="11" data='{"75": 95, "92": 78}'

### Attributs communs
- selected-palette : categorical, sequentialAscending, sequentialDescending, divergentAscending, divergentDescending, neutral, default
- unit-tooltip : unite dans les info-bulles
- name : noms des séries en JSON`,
  },

  // ---------------------------------------------------------------------------
  // Patterns de composition
  // ---------------------------------------------------------------------------

  compositionPatterns: {
    id: 'compositionPatterns',
    name: 'Patterns de composition',
    description: 'Assembler source, query et visualisations en dashboards',
    trigger: [
      'dashboard',
      'tableau de bord',
      'assembler',
      'combiner',
      'pipeline',
      'plusieurs',
      'ensemble',
      'complet',
      'page',
      'embarquer',
      'integrer',
    ],
    content: `## Patterns de composition dsfr-data

### REGLE IMPORTANTE : privilegier les sources dynamiques
1. **Source API dynamique** (ODS, Tabular, INSEE) = premier choix. Les données se mettent a jour automatiquement, la pagination serveur est geree, les agrégations et filtres sont delegues au serveur.
2. **Grist** = excellent choix pour les données collaboratives (tableaux partages). Suggerer a l'utilisateur de publier ses données sur grist.numerique.gouv.fr s'il n'a pas d'API.
3. **Données embarquees** (data='[...]') = dernier recours uniquement. Les données sont figees et alourdissent le HTML.

### REGLE IMPORTANTE : deleguer le travail au serveur
Preferer 3 \`dsfr-data-source\` bien cibles (avec select, where, group-by cote serveur) plutot qu'un seul source qui fetch tout sans filtre. Chainer les \`dsfr-data-query\` pour affiner :
- \`dsfr-data-source\` avec \`select\`, \`where\`, \`group-by\` cote serveur → reduit le volume transfere
- \`dsfr-data-query\` en chaine pour transformer/filtrer/agréger le resultat
- Chaque visualisation peut avoir sa propre query pointant vers la même source

### Architecture : composants freres lies par ID
Les composants dsfr-data sont des elements HTML freres (pas imbriques).
Ils communiquent via un bus evenementiel interne : \`source="id-de-la-source"\`.
\`\`\`
<dsfr-data-source id="X">   --dispatch-->   <dsfr-data-query source="X">   --dispatch-->   <dsfr-data-chart source="...">
\`\`\`

**Plusieurs graphiques sur une meme page : un identifiant par graphique.** Les composants
s'abonnent aux donnees PAR ID DE SOURCE : deux extraits qui declarent le meme \`id="chart-src"\`
font recevoir au second les donnees du premier (ou rien). Des que la page porte plusieurs
graphiques, accoler un identifiant propre a chaque id declare ET a chaque reference
(\`source\`, \`for\`, \`databox-id\`, ancres, \`getElementById\`) : \`chart-src--budget\`,
\`query-data--budget\`, \`chart--budget\`, \`for="chart--budget"\`. C'est ce que fait le Builder
(champ « Identifiant ») et l'export du tableau de bord ; \`diagnose_widget_code\` signale les id
dupliques dans un extrait, pas entre deux extraits colles a la main.

### Pipeline standard : Source -> Query -> Visualisation
\`\`\`html
<dsfr-data-source id="data"
  url="https://api.exemple.fr/records"
  transform="results">
</dsfr-data-source>

<dsfr-data-query id="top10" source="data"
  group-by="region"
  aggregate="population:sum"
  order-by="population__sum:desc"
  limit="10">
</dsfr-data-query>

<dsfr-data-chart source="top10" type="bar"
  label-field="region" value-field="population__sum"
  selected-palette="categorical">
</dsfr-data-chart>
\`\`\`

### Accessibilité : ajouter dsfr-data-a11y
Pour ameliorer l'accessibilité, ajoutez \`dsfr-data-a11y\` apres chaque visualisation :
\`\`\`html
<dsfr-data-chart id="mon-graph" source="top10" type="bar"
  label-field="region" value-field="population__sum">
</dsfr-data-chart>
<dsfr-data-a11y for="mon-graph" source="top10" table download></dsfr-data-a11y>
\`\`\`
L'attribut \`for\` injecte un skip link et pose \`aria-describedby\` + \`aria-details\` sur le graphique cible.

**Une seule région live par chaîne** : le compte de résultats est annoncé (\`aria-live\`) par le
seul composant terminal (\`dsfr-data-list\`, \`dsfr-data-display\`). \`dsfr-data-search\` se tait
quand l'un d'eux est en aval (même via facets) et n'annonce que s'il est seul. Ne jamais
empiler une région live de page par-dessus (#654).

### Pipeline simplifie : Source -> Visualisation (sans transformation)
\`\`\`html
<dsfr-data-source id="data" url="https://api.fr/records" transform="results"></dsfr-data-source>
<dsfr-data-chart source="data" type="line" label-field="date" value-field="valeur"></dsfr-data-chart>
\`\`\`

### Multi-consommation : 1 source -> N visualisations
\`\`\`html
<dsfr-data-source id="sites" url="https://api.fr/sites" transform="results"></dsfr-data-source>

<!-- KPIs -->
<dsfr-data-kpi source="sites" valeur="count:status:active" label="Sites actifs" couleur="vert"></dsfr-data-kpi>
<dsfr-data-kpi source="sites" valeur="avg:score_rgaa" label="Score RGAA moyen" format="pourcentage" seuil-vert="80" seuil-orange="50"></dsfr-data-kpi>

<!-- Graphique -->
<dsfr-data-chart source="sites" type="bar" label-field="ministere" value-field="score_rgaa" selected-palette="categorical"></dsfr-data-chart>

<!-- Tableau -->
<dsfr-data-list source="sites" columns="nom:Nom, ministere:Ministere, score_rgaa:Score" search filters="ministere" sort="score_rgaa:desc" pagination="20" export="csv"></dsfr-data-list>
\`\`\`

### Un composant par ligne : le display comme repeteur

Pour **N graphiques (ou KPI) depuis N lignes**, ne pas generer N blocs HTML ni de script : le
gabarit d'un \`dsfr-data-display\` peut contenir des composants \`dsfr-data-*\`, avec une
\`dsfr-data-query id="q-{{cle}}" where="cle:eq:{{cle}}"\` par ligne pour scoper une source
chargee une fois, et \`type="{{champ}}"\` pour choisir le type. Grammaire, mesures et limites
(pas d'imbrication, re-creation a chaque emission de la source repetee) dans
\`attributeGrammars\` § « Un graphique par ligne » et dans la reference \`dsfr-data-display\`.

### Strategie de chargement : \`server-side\` ou tout charger (ADR-109)

Une balise de source est emise UNE FOIS et partagee par tous ses consommateurs. La strategie se
choisit donc **par source**, selon qui la lit :

| La source est lue par… | Strategie | Attributs |
|---|---|---|
| un seul tableau pagine, sans agregation ni limite | pagination serveur | \`server-side\` + \`page-size\` sur la source, \`server-sort\` sur la liste |
| plusieurs blocs (source partagee) | tout charger | rien — et \`fetch-mode="export"\` si le jeu est gros |
| un seul bloc qui agrege (graphique, KPI, carte, podium) | tout charger | rien |
| un \`dsfr-data-context\` (filtres partages, filtrage client) | tout charger | rien |

**Ne JAMAIS poser \`server-side\` sur une source partagee.** Le graphique ou le KPI d'a cote ne
recevrait plus qu'une page de dix lignes et afficherait une agregation FAUSSE, sans erreur, sur un
HTML parfaitement bien forme. Pour un gros jeu partage, la reponse est \`fetch-mode="export"\` : une
requete au lieu de trente, et le jeu entier. Les deux ne se combinent jamais — \`server-side\` ignore
\`fetch-mode\` et le signale en console.

Seule une \`dsfr-data-query\` se refuse d'elle-meme (#1242) : quand son regroupement ou son agregat
reste cote client (part, cumul, \`explode\`, agregat sans \`group-by\`, source partagee…) derriere
une source en \`server-side\`, elle passe en erreur de configuration (\`data-dsfr-config-error\`)
au lieu d'emettre le chiffre d'une page. Un KPI ou un graphique branche DIRECTEMENT sur la source
paginee, lui, calcule toujours sur la page recue. Pour un total a cote d'un tableau pagine :
\`value="meta:total"\` pour un compte, ou une source dediee sans \`server-side\` qui porte
l'agregat (\`group-by\` + \`aggregate\`, ou un \`select\` agrege).

En pagination serveur, ne pas mettre \`search\` ni \`filters\` sur la liste : ils n'opereraient que sur
la page chargee (compteurs faux), et le composant les desactive avec un avertissement. Utiliser
\`dsfr-data-search server-search\` ou \`dsfr-data-facets server-facets\` en amont.

\`\`\`html
<!-- Une source, un seul tableau : la page ne charge que ses dix lignes -->
<dsfr-data-source id="marches" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr" dataset-id="decp_augmente"
  server-side page-size="10">
</dsfr-data-source>
<dsfr-data-list source="marches" columns="acheteur:Acheteur, montant:Montant"
  server-sort pagination="10" export="csv"></dsfr-data-list>
\`\`\`

C'est aussi le critere qu'applique l'export HTML d'un document du Studio : deux documents
visuellement identiques peuvent charger differemment selon qu'une source y est partagee ou non.

**Ce que \`dsfr-data-query\` delegue toute seule.** Quand sa source a un adaptateur (ODS, Tabular,
Grist, INSEE) et que la query est **seule lectrice de sa chaine**, elle fait calculer par le serveur
son \`group-by\`, son \`aggregate\`, son \`order-by\` et son \`where\` — le \`where\` **avec ou sans
group-by** (#856), et c'est lui qui leve l'attente d'une source \`require-where\`. La delegation
traverse un relais (\`dsfr-data-normalize\`, \`search\`, \`facets\`, \`unpivot\`, \`pivot\`, la gauche
d'un \`join\`) jusqu'a la source qui fetch.

Des qu'un AUTRE composant lit la meme chaine — un KPI, une liste, un graphique, une seconde query,
meme ajoute apres coup — la query repasse tout cote client et le dit en console (#765) : la source
n'a qu'UN regroupement serveur et sert ses lignes a tout le monde. Rien a poser dans le balisage
pour cela ; pour GARDER l'agregation serveur d'un bloc, lui donner sa propre \`dsfr-data-source\`
(meme jeu, id distinct). Restent aussi cote client : un transformateur amont qui renomme des
colonnes (\`rename\`, \`compute\`, \`flatten\`, \`fold\`), une clause intraduisible, un agregat cumule,
\`explode\`.

### Chainabilite des queries
\`\`\`html
<dsfr-data-source id="raw" url="..." transform="data"></dsfr-data-source>
<dsfr-data-query id="actifs" source="raw" where="status:eq:active"></dsfr-data-query>
<dsfr-data-query id="top5" source="actifs" group-by="region" aggregate="montant:sum" order-by="montant__sum:desc" limit="5"></dsfr-data-query>
<dsfr-data-chart source="top5" type="pie" label-field="region" value-field="montant__sum"></dsfr-data-chart>
\`\`\`

### Pipeline Grist : Source(api-type=grist) -> Query -> Visualisation

dsfr-data-source avec \`api-type="grist"\` fetch et aplatit automatiquement \`records[].fields\`.
L'adapter choisit entre mode Records (filter/sort/pagination) et mode SQL (group-by, aggregation, facettes).

\`\`\`html
<dsfr-data-source id="src" api-type="grist"
  base-url="${PROXY_BASE_URL_EMBED}/grist-gouv-proxy/api/docs/DOC_ID/tables/TABLE/records"
  headers='{"Authorization":"Bearer API_KEY"}'>
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="region"
  aggregate="population:sum"
  order-by="population__sum:desc"
  limit="10">
</dsfr-data-query>

<dsfr-data-chart source="data" type="bar"
  label-field="region" value-field="population__sum"
  selected-palette="categorical">
</dsfr-data-chart>
\`\`\`

### Pipeline Grist avec facettes :
\`\`\`html
<dsfr-data-source id="src" api-type="grist"
  base-url="${PROXY_BASE_URL_EMBED}/grist-gouv-proxy/api/docs/DOC_ID/tables/TABLE/records"
  headers='{"Authorization":"Bearer API_KEY"}'>
</dsfr-data-source>

<dsfr-data-facets id="filtered" source="src"
  fields="catégorie, region"
  labels="catégorie:Catégorie | region:Region">
</dsfr-data-facets>

<dsfr-data-display source="filtered" per-row="3" pagination="12">
  <template>
    <div class="fr-card">
      <div class="fr-card__body">
        <div class="fr-card__content">
          <h3 class="fr-card__title">{{nom}}</h3>
          <p class="fr-badge fr-badge--sm">{{catégorie}}</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>
\`\`\`

### IMPORTANT : Source ODS v1 ou Airtable (données imbriquees)
Si la source utilise \`transform="records"\` et que les données sont sous \`fields\`,
ajouter \`<dsfr-data-normalize flatten="fields" trim numeric-auto>\` apres la source.
Les noms de champs doivent etre les noms APLATIS (ex: \`Departement\`) et non les chemins imbriques (\`fields.Departement\`).

### Pipeline avec recherche : Source -> Search -> Facets -> Visualisation
\`\`\`html
<dsfr-data-source id="data" url="https://api.exemple.fr/records" transform="results"></dsfr-data-source>
<dsfr-data-normalize id="clean" source="data" trim></dsfr-data-normalize>

<dsfr-data-search id="searched" source="clean"
  fields="nom, description"
  placeholder="Rechercher..."
  operator="words" count>
</dsfr-data-search>

<dsfr-data-facets id="filtered" source="searched"
  fields="catégorie, region">
</dsfr-data-facets>

<dsfr-data-display source="filtered" per-row="3" pagination="12">
  <template>
    <div class="fr-card">
      <div class="fr-card__body">
        <div class="fr-card__content">
          <h3 class="fr-card__title">{{nom}}</h3>
          <p class="fr-badge fr-badge--sm">{{catégorie}}</p>
        </div>
      </div>
    </div>
  </template>
</dsfr-data-display>
\`\`\`

La recherche et les facettes se combinent : la recherche reduit le jeu,
les facettes affinent. Les KPI et graphiques en aval se mettent a jour en temps reel.

### Format de sortie : snippet embarquable (PAS une page HTML complete)
Le code généré doit etre un **snippet** pret a copier-coller dans une page existante.
- **NE PAS** générer \`<!DOCTYPE html>\`, \`<html>\`, \`<head>\`, \`<body>\` ni \`<meta>\`.
- Générer uniquement : les dependances CDN (liens CSS + scripts) puis les composants HTML.
- L'utilisateur collera ce snippet dans sa propre page.

### Dependances CDN requises
Toujours inclure ces 5 dependances dans cet ordre exact :
\`\`\`html
<!-- CSS DSFR (obligatoire) -->
<link rel="stylesheet" href="${CDN_URLS.dsfrCss}">
<link rel="stylesheet" href="${CDN_URLS.dsfrUtilityCss}">

<!-- DSFR Chart (obligatoire pour les graphiques) -->
<link rel="stylesheet" href="${CDN_URLS.dsfrChartCss}">
<script type="module" src="${CDN_URLS.dsfrChartJs}"></script>

<!-- dsfr-data (obligatoire) -->
<script src="${LIB_URL}/dsfr-data.core.umd.js"></script>
\`\`\`
**Ne jamais charger Chart.js a part** (\`chart.umd.min.js\` ou equivalent) : DSFR Chart embarque
sa propre copie de Chart.js dans \`DSFRChart.js\`. Un second script a cote pese ~200 Ko pour rien.

### Exemple de snippet complet
\`\`\`html
<link rel="stylesheet" href="${CDN_URLS.dsfrCss}">
<link rel="stylesheet" href="${CDN_URLS.dsfrUtilityCss}">
<link rel="stylesheet" href="${CDN_URLS.dsfrChartCss}">
<script type="module" src="${CDN_URLS.dsfrChartJs}"></script>
<script src="${LIB_URL}/dsfr-data.core.umd.js"></script>

<dsfr-data-source id="data" url="VOTRE_URL_API" transform="results"></dsfr-data-source>
<dsfr-data-chart source="data" type="bar" label-field="CHAMP_LABEL" value-field="CHAMP_VALEUR"></dsfr-data-chart>
\`\`\`

### Pattern avec habillage DataBox

Utiliser ce pattern quand l'utilisateur demande un graphique "presentable", "publiable",
"avec un titre", un export CSV/screenshot, un mode plein écran, ou un cadre editorial.

\`\`\`html
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr"
  dataset-id="population-dept">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="region" aggregate="population:sum:total"
  order-by="total:desc">
</dsfr-data-query>
<dsfr-data-chart id="chart" source="data" type="bar"
  label-field="region" value-field="total"
  databox databox-title="Population par region"
  databox-source="INSEE via data.economie.gouv.fr"
  databox-date="2024"
  databox-download databox-screenshot>
</dsfr-data-chart>
<dsfr-data-a11y for="chart" source="data"
  description="L'Ile-de-France domine largement.">
</dsfr-data-a11y>
\`\`\``,
  },

  // ---------------------------------------------------------------------------
  // ODSQL et APIs
  // ---------------------------------------------------------------------------

  odsql: {
    id: 'odsql',
    name: 'ODSQL (OpenDataSoft Query Language)',
    description: 'Syntaxe de requêtes pour les APIs OpenDataSoft',
    trigger: ['odsql', 'opendatasoft'],
    content: `## ODSQL - OpenDataSoft Query Language

Syntaxe de requêtes utilisee par les APIs OpenDataSoft (mode \`api-type="opendatasoft"\` de dsfr-data-query).

### Parametres de requête
| Parametre | Description | Exemple |
|-----------|-------------|---------|
| select | Champs a retourner (avec aliases) | \`select=nom,population\` ou \`select=avg(prix) as prix_moyen\` |
| where | Condition de filtrage | \`where=population>10000\` ou \`where=nom like "Paris%"\` |
| group_by | Champ de groupement, ou expression **avec alias obligatoire** (\`as\`) | \`group_by=region\` ou \`group_by=year(date) as annee\` |
| order_by | Tri | \`order_by=population DESC\` |
| limit | Max resultats (défaut: 10, max: 100 par requête) | \`limit=100\` |
| offset | Pagination | \`offset=100\` |

IMPORTANT : \`limit\` est plafonne a 100 par requête par l'API ODS.
dsfr-data-query gere automatiquement la pagination via offset quand la limite demandee > 100
(ex: cartes departementales avec 101 departements). Max 10 pages (1000 resultats).
\`offset\` ne garantit AUCUN ordre d'une page a l'autre sans un \`order_by\` total : la source
complete donc le tri de toutes les colonnes triables du jeu des qu'elle lit plus d'une page (#1274).
\`offset + limit\` doit rester sous 10 000 : au-dela, \`fetch-mode="export"\`.

### Fonctions d'agrégation ODSQL
- count(*), count(champ)
- sum(champ), avg(champ), min(champ), max(champ)
- percentile(champ, 50) pour la mediane

### Operateurs WHERE (syntaxe SQL)
| Operateur | Exemple |
|-----------|---------|
| =, !=, <, >, <=, >= | \`population > 10000\` |
| like, not like | \`nom like "Paris%"\` (% = wildcard) |
| in, not in | \`region in ("IDF","PACA")\` |
| is null, is not null | \`email is not null\` |
| and, or, not | \`population > 10000 and region = "IDF"\` |

### Fonctions sur les dates
- year(date), month(date), day(date)
- date_format(date, "YYYY-MM")

Grouper par une expression de date : \`group-by="year(date) as annee"\` — l'alias \`as\` est
OBLIGATOIRE cote ODS pour une expression (sans alias : HTTP 400). L'expression est transmise
telle quelle (pas de backquotes), seuls les noms de champs a espaces sont echappes.
NE PAS contourner avec "champ brut dans group-by, fonction dans select" : cela ne groupe pas par annee.

### Exemple complet
\`?select=region,avg(prix) as prix_moyen&where=annee>=2020&group_by=region&order_by=prix_moyen DESC&limit=10\`

NOTE : ne pas confondre la syntaxe ODSQL (SQL-like) avec la syntaxe de filtre
dsfr-data-query mode generic (\`"champ:operateur:valeur"\`). Ce sont deux systemes distincts.`,
  },

  odsApiVersions: {
    id: 'odsApiVersions',
    name: 'Versions API OpenDataSoft',
    description: 'Differences entre v1, v2 et v2.1',
    trigger: ['version', 'v1', 'v2', 'v2.1', 'migration'],
    content: `## Versions des APIs OpenDataSoft

### API v2.1 (recommandee)
- URL: \`/api/explore/v2.1/catalog/datasets/{dataset_id}/records\`
- Reponse: \`{ results: [...], total_count: N }\`
- \`transform="results"\` pour dsfr-data-source
- ODSQL complet supporte
- Pagination: limit + offset

### API v2.0
- URL: \`/api/v2/catalog/datasets/{dataset_id}/records\`
- Similaire a v2.1, quelques fonctions ODSQL manquantes
- Deprecie, preferer v2.1

### API v1 (legacy)
- URL: \`/api/records/1.0/search/?dataset={dataset_id}\`
- Reponse: \`{ records: [{ fields: {...}, recordid: "..." }] }\`
- \`transform="records"\` puis les données sont dans \`record.fields\`
- Parametres differents: q (recherche), refine, exclude, rows, start

### Detection automatique
- URL contient \`/v2.1/\` -> v2.1
- URL contient \`/v2/\` -> v2
- URL contient \`/1.0/\` ou \`rows=\` -> v1
- Par défaut essayer v2.1

### Migration v1 -> v2.1
| v1 | v2.1 |
|---|---|
| rows=N | limit=N |
| start=N | offset=N |
| q=texte | where=search(champ,"texte") |
| refine.champ=val | where=champ="val" |
| record.fields.X | record.X |

### API v1 avec dsfr-data
L'API v1 renvoie \`records[].fields\`. Utiliser \`transform="records"\` sur dsfr-data-source
puis \`flatten="fields"\` sur dsfr-data-normalize :
\`\`\`html
<dsfr-data-source id="raw" url="…/1.0/search/?dataset=X&rows=100" transform="records"></dsfr-data-source>
<dsfr-data-normalize id="clean" source="raw" flatten="fields" trim></dsfr-data-normalize>
\`\`\``,
  },

  // ---------------------------------------------------------------------------
  // Guides de choix
  // ---------------------------------------------------------------------------

  chartTypes: {
    id: 'chartTypes',
    name: 'Types de graphiques',
    description: 'Quand utiliser quel type de graphique',
    trigger: ['quel graphique', 'quel type', 'quel chart', 'recommand'],
    content: `## Choix du type de graphique

Guide pour choisir le type de visualisation adapte aux données.

### Barres verticales (bar)
- **Quand** : comparer des catégories (5-15 ideal)
- **Champs** : label-field (catégories), value-field (valeurs)
- **Options** : \`horizontal\` (barres horizontales), \`stacked\` (empile)
- **Supporte** : value-field-2 ou value-fields pour N séries, highlight-index, y-min/y-max (axe des valeurs, y compris en \`horizontal\` ; des barres partent de zero : un minimum positif est ignore et signale)

### Lignes (line)
- **Quand** : evolution temporelle, tendances
- **Champs** : label-field (dates/temps), value-field (valeurs)
- **Supporte** : value-field-2 ou value-fields pour comparaison, y-min/y-max (axe des valeurs, poses exactement), x-min/x-max (seulement si les etiquettes sont numeriques, ex. des annees)

### Combine barres + ligne (bar-line)
- **Quand** : comparer 2 metriques differentes (ex: CA en barres + objectif en ligne)
- **Champs** : label-field, value-field (barres), value-field-2 (ligne)
- **Options** : unit-tooltip (ligne), unit-tooltip-bar (barres), y-min/y-max (axe des barres, a gauche)

### Camembert / Anneau (pie)
- **Quand** : parts d'un tout (100%), max 5-7 segments
- **Champs** : label-field (catégories), value-field (valeurs)
- **Options** : \`fill\` (true = camembert plein, false = anneau par défaut)

### Radar
- **Quand** : profils multicriteres, comparaison de dimensions
- **Champs** : label-field (criteres), value-field (scores)
- **Supporte** : value-field-2 ou value-fields pour comparer plusieurs profils, y-min/y-max pour fixer l'echelle radiale (recommande : sans bornes, le centre du radar = minimum des donnees, ce qui est trompeur)

### Nuage de points (scatter)
- **Quand** : correlation entre deux variables numériques
- **Champs** : label-field (axe X numérique), value-field (axe Y)
- **Supporte** : x-min/x-max et y-min/y-max (les deux axes sont numeriques)

### Jauge (gauge)
- **Quand** : progression vers un objectif (0-100%)
- **Champs** : gauge-value uniquement (PAS de label-field ni source obligatoire)

### KPI (kpi - composant dsfr-data-kpi)
- **Quand** : afficher UNE valeur clé (total, moyenne, comptage)
- **Champs** : valeur (expression d'agrégation), PAS de label-field
- **Options** : format (nombre, pourcentage, euro), couleur, seuils

### Carte departements (map)
- **Quand** : données geographiques par departement francais
- **Champs** : code-field (code INSEE: 01-95, 2A, 2B, 971-976), value-field
- **Palette recommandee** : sequentialAscending

### Carte regions (map-reg)
- **Quand** : données geographiques par region francaise
- **Champs** : code-field (code INSEE 11/84/94, cle DSFR Chart IDF/20R/971 ou nom de region), value-field

### Carte academies (map-aca)
- **Quand** : données education par academie
- **Champs** : code-field (nom d'academie, accentue ou non, avec ou sans « Academie de » : « Academie de Besancon », BESANCON, Orleans-Tours), value-field
- **Hors decoupage DSFR Chart** : Polynesie, Wallis-et-Futuna, Saint-Pierre-et-Miquelon, AEFE — lignes comptees comme ignorees

### Carte mondiale (map-monde)
- **Quand** : données internationales par pays
- **Champs** : code-field (code pays ISO 3166-1 : alpha-2 "FR", alpha-3 "FRA" ou numerique "250" — convertis automatiquement en alpha-2), value-field
- **Nom de pays en francais accepte** : "Allemagne", "allemagne", "l'Allemagne", "Pays-Bas", "Etats-Unis", "Cote d'Ivoire" valent leur code (insensible a la casse, aux accents, aux traits d'union et a l'article). Formes longues courantes reconnues ("Republique federale d'Allemagne", "Republique tcheque"/"Tchequie", "Birmanie"/"Myanmar")
- **Liste blanche** : un nom hors referentiel (ex. "Angleterre", qui n'est pas le Royaume-Uni) est ignore ET compte (console + volet Diagnostic), jamais devine
- **Palette recommandee** : sequentialAscending

### Séries multiples (bar, line, bar-line, radar)
Utiliser \`value-field-2\` pour une seconde série, ou \`value-fields\` pour plusieurs séries supplementaires (separees par virgules).
Definir les noms avec \`name='["Série 1","Série 2","Série 3"]'\`.
Exemple multi-séries : \`value-field="ca" value-fields="budget,objectif" name='["CA","Budget","Objectif"]'\``,
  },

  dsfrColors: {
    id: 'dsfrColors',
    name: 'Couleurs DSFR',
    description: "Palette officielle du Design System de l'État",
    trigger: ['couleur', 'color', 'palette', 'style'],
    content: `## Couleurs et palettes DSFR

### Couleurs hex du DSFR (tokens du design system)
- **Bleu France**: #000091
- **Emeraude**: #009081 (succes)
- **Marianne**: #C9191E (erreur)
- **Orange**: #FF9940 (avertissement)
- **Violet**: #A558A0
- **Bleu ciel**: #417DC4
- **Vert foret**: #18753C

Ce sont les couleurs du DSFR, pas celles des graphiques : DSFR Chart applique
ses propres palettes (ci-dessous), et \`dsfr-data-chart\` les lui transmet sans
les modifier. Pour imposer une couleur a une serie, utiliser \`color-map\`
(\`color-map="Realise:#000091,Objectif:#C9191E"\`).

### Palettes DSFR Chart (attribut selected-palette, defaut categorical) — version 2.1.1, theme clair
| Palette | Ce que DSFR Chart fait vraiment |
|---------|-----------------|
| categorical | 8 couleurs (#5C68E5 #82B5F2 #29598F #31A7AE #81EEF5 #B478F1 #CFB1F5 #CECECE), UNE PAR SERIE : une serie unique est entierement #5C68E5. Camembert : une couleur par part. Surtout des bleus et violets, trois tons tres clairs : contraste faible sur des courbes multiples |
| default | Une seule couleur, #5C68E5 (ce n'est PAS le Bleu France #000091) |
| sequentialAscending | 10 tons #DBDAFF -> #00005F, la couleur suit la VALEUR (bar, pie) : la plus grande valeur est la plus CLAIRE. Sur une carte : du plus petit (clair) au plus grand (fonce) |
| sequentialDescending | Memes 10 tons inverses : la plus grande valeur est la plus foncee ; carte du plus petit (fonce) au plus grand (clair) |
| divergentAscending | 4 tons vert -> jaune -> orange -> rouge (#298641 #ADA816 #ED8308 #E91719), une couleur PAR SERIE. Pas de centre, pas de notion d'ecart. Camembert : une seule couleur |
| divergentDescending | Memes 4 tons, du rouge au vert |
| neutral | Un seul gris #B1B1B1. Avec highlight-index (bar) : les barres citees en #5C68E5, les autres grises |

Un nom inconnu retombe sur categorical. Le theme sombre a ses propres valeurs.

### Bonnes pratiques
- Plusieurs series (courbes, barres groupees) : \`categorical\`, ou \`color-map\` quand le contraste entre series ne suffit pas
- Une serie unique : \`default\` ou \`categorical\` rendent pareil ; \`sequentialDescending\` pour colorer selon la valeur (grande = foncee)
- Camembert : \`categorical\` (une couleur par part)
- Cartes (map, map-reg, map-aca, map-monde) : \`sequentialAscending\` ; jamais categorical, default ni neutral (echelle de la premiere a la derniere couleur)
- Mettre une barre en avant : \`neutral\` + \`highlight-index\`, les deux ensemble
- Les divergentes sont un vert -> rouge : a eviter seules (daltonisme), preferer \`color-map\``,
  },

  // ---------------------------------------------------------------------------
  // Providers API
  // ---------------------------------------------------------------------------

  apiProviders: {
    id: 'apiProviders',
    name: 'Providers API',
    description: 'Fournisseurs de données supportes et leurs capacites',
    trigger: [
      'provider',
      'fournisseur',
      'opendatasoft',
      'tabular',
      'data.gouv',
      'grist',
      'insee',
      'melodi',
      'api-type',
      'source de données',
      'quel api',
      'quelle source',
    ],
    content: `## Providers API supportes

dsfr-data détecté automatiquement le provider a partir de l'URL de l'API.
Chaque provider a des capacites differentes pour la pagination, l'agrégation et les facettes.

### Matrice des capacites
| Capacite | OpenDataSoft | Tabular (data.gouv.fr) | Grist | INSEE (Melodi) | Generique |
|----------|:---:|:---:|:---:|:---:|:---:|
| Fetch serveur | oui | oui | oui | oui | non (dsfr-data-source) |
| Pagination auto | oui (offset, 10 pages) | oui (page, 125 pages, max 200/page) | oui (offset, 100/page) | oui (page, 1000/page, 100k max) | non |
| Chargement en une requete | oui (\`fetch-mode="export"\`) | oui (\`fetch-mode="export"\`, export Parquet, sans clause deleguee) | oui (natif) | non | non |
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
| OpenDataSoft | \`/api/explore/v2.1/catalog/datasets/{datasetId}\` |
| Tabular | \`tabular-api.data.gouv.fr/api/resources/{resourceId}\` |
| Grist | \`/api/docs/{documentId}/tables/{tableId}\` |
| INSEE (Melodi) | \`melodi/data/{datasetId}\` |
| Generique | Tout autre URL (fallback) |

### Usage dans dsfr-data-source (attribut api-type)
| api-type | Provider | Attributs requis |
|----------|---------|-----------------|
| \`"opendatasoft"\` | OpenDataSoft | \`base-url\` + \`dataset-id\` |
| \`"tabular"\` | Tabular | \`base-url\` + \`resource\` |
| \`"grist"\` | Grist | \`base-url\` (URL \`records\` de la table ; proxy seulement pour un document a cle) |
| \`"insee"\` | INSEE (Melodi) | \`base-url\` + \`dataset-id\` |
| \`"generic"\` (défaut) | Generique | \`url\` + \`transform\` |

### Pipeline par provider

**OpenDataSoft** (tout serveur, le plus puissant) :
\`\`\`html
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr"
  dataset-id="rappelconso">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  select="categorie_de_produit, count(*) as total"
  group-by="categorie_de_produit"
  order-by="total:desc" limit="10">
</dsfr-data-query>
\`\`\`

Au-dela d'une page, la source pagine sur un ORDRE TOTAL (#1274) : l'API ne garantit aucun ordre d'une
page a l'autre (lignes en double, lignes perdues, compte juste), elle relit donc le jeu trie sur le
tri demande puis sur toutes ses colonnes triables — deux requetes de plus, et sans \`order-by\` des
lignes livrees dans l'ordre des colonnes du jeu. Rien a ecrire dans la page ; pour un ordre precis,
poser \`order-by\`.

OpenDataSoft pagine par 100 : un jeu de 3 000 lignes coute 30 requetes. \`fetch-mode="export"\`
(#689) le charge en UNE requete sur \`/exports/json\`, memes clauses ODSQL. A activer pour une page
« un fetch, N agregations client », un jeu de plus de 1 000 lignes, ou un group-by a beaucoup de
groupes (l'export les rend tous, la pagination s'arrete au plafond). A ne PAS activer avec
\`server-side\`. En mode export le total serveur est inconnu : le KPI \`meta:total\` retombe sur le
nombre de lignes recues, et la troncature est detectee via \`max-records\` (lot tronque : « — »).
\`\`\`html
<dsfr-data-source id="src" api-type="opendatasoft"
  base-url="https://data.economie.gouv.fr" dataset-id="decp_augmente"
  fetch-mode="export" max-records="20000"
  select="count(*) as nb" group-by="source">
</dsfr-data-source>
\`\`\`

**Tabular** (fetch serveur + agrégation serveur) :
\`\`\`html
<dsfr-data-source id="src" api-type="tabular"
  base-url="https://tabular-api.data.gouv.fr"
  resource="RESOURCE_ID">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="departement"
  aggregate="population:sum"
  order-by="population__sum:desc">
</dsfr-data-query>
\`\`\`

Tabular pagine par 200 : 25 000 lignes coutent 125 requetes (et data.gouv a deja bloque une IP a
~250 requetes en 15 s). \`fetch-mode="export"\` (#1055) lit a la place l'export PARQUET de data.gouv,
par plages, colonnes projetees depuis \`select\` : le jeu IRVE entier (223 174 lignes) en 17 requetes.
Lignes BRUTES seulement : un \`where\`, \`group-by\`, \`aggregate\` ou \`order-by\` delegue a la source
garde la pagination (avertissement console). A activer pour une carte ou une page qui veut le jeu
entier (plus de 2 000 lignes), avec des calculs cote client ; \`max-records\` borne les lignes lues.
\`\`\`html
<dsfr-data-source id="bornes" api-type="tabular"
  resource="eb76d20a-8501-400e-b336-d85724de5435"
  select="nom_station, consolidated_latitude, consolidated_longitude"
  fetch-mode="export" max-records="250000">
</dsfr-data-source>
\`\`\`

**Grist** (fetch serveur + auto-flatten, aggregation via SQL) :
\`\`\`html
<dsfr-data-source id="src" api-type="grist"
  base-url="${PROXY_BASE_URL_EMBED}/grist-gouv-proxy/api/docs/DOC_ID/tables/TABLE/records"
  headers='{"Authorization":"Bearer API_KEY"}'>
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="region"
  aggregate="population:sum">
</dsfr-data-query>
\`\`\`
L'adapter Grist aplatit automatiquement \`records[].fields\` — pas besoin de dsfr-data-normalize.
L'adapter choisit automatiquement entre mode Records (filter/sort/pagination) et mode SQL (group-by, aggregation, facettes).

**INSEE Melodi** (fetch serveur + filtrage par dimensions, tout le reste client-side) :
\`\`\`html
<dsfr-data-source id="src" api-type="insee"
  base-url="https://api.insee.fr/melodi"
  dataset-id="DS_POPULATIONS_REFERENCE"
  where="POPREF_MEASURE:eq:PMUN, TIME_PERIOD:eq:2023">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  filter="GEO:contains:DEP"
  order-by="OBS_VALUE:desc" limit="20">
</dsfr-data-query>
\`\`\`
L'adapter INSEE aplatit automatiquement les observations (dimensions + measures + attributes) en objets plats.
\`OBS_VALUE_NIVEAU.value\` devient \`OBS_VALUE\`. Pas de proxy necessaire (CORS actif). 30 req/min max.

**Generique** (dsfr-data-source obligatoire) :
\`\`\`html
<dsfr-data-source id="raw" url="https://api.exemple.fr/data" transform="results"></dsfr-data-source>
<dsfr-data-query id="data" source="raw"
  group-by="region"
  aggregate="montant:sum">
</dsfr-data-query>
\`\`\`

### Authentification par provider
| Provider | Méthode | Header/Param |
|----------|---------|-------------|
| OpenDataSoft | API Key | \`api-key-ref="k"\` + \`window.DSFR_DATA_KEYS = { k: 'Apikey KEY' }\`, ou \`headers='{"Authorization":"Apikey KEY"}'\` |
| Tabular | Aucune | Acces public uniquement |
| Grist | Bearer token | \`headers='{"Authorization":"Bearer KEY"}'\` |
| INSEE (Melodi) | Aucune | Acces anonyme (30 req/min) |
| Generique | Variable | Via \`headers\` sur dsfr-data-source |

ODS n'accepte la clé QUE dans \`Authorization: Apikey <clé>\` (seul en-tête autorisé en
preflight CORS) : un en-tête \`apikey\` nu échoue. Le composant réécrit \`apikey\` / \`x-api-key\`
en \`Authorization: Apikey\` (#655), mais écrire directement la forme \`Authorization\`.

### Proxy CORS
Un proxy CORS n'est necessaire que la ou le navigateur ne peut pas lire l'API en
direct. La voie recommandee est alors l'attribut **\`proxy-url\` par source** : on
declare l'URL reelle de l'API + le domaine du proxy, l'integrateur peut remplacer ce
domaine par le sien.

**Grist : cela depend du document.** \`grist.numerique.gouv.fr\` repond
\`access-control-allow-origin: *\` a la requete comme a la preflight \`OPTIONS\`
(verifie le 2026-12-04 sur un document public, endpoint \`records\`).
- Document **public, sans cle** : lecture en direct, sans \`proxy-url\` — une balise
  \`api-type="grist"\` avec l'URL reelle en \`base-url\` suffit sur un site tiers.
- Document **a cle** (\`Authorization: Bearer\`) : le proxy reste necessaire. Grist
  n'autorise en preflight que les en-tetes \`Content-Type\` et \`X-Requested-With\` :
  une requete portant \`Authorization\` est refusee par le navigateur. Et une cle ne
  s'ecrit pas dans une page publique : preferer la source publiee de l'app Sources.
- Grist SaaS (\`docs.getgrist.com\`) : non mesure, garder \`proxy-url\`.

Tabular n'en fait PAS partie : \`tabular-api.data.gouv.fr\` repond
\`access-control-allow-origin: *\` a la requete comme a la preflight \`OPTIONS\`
(verifie le 2026-10-03). Une page statique lit data.gouv.fr avec une balise et un
CDN, sans proxy, sans cle : ne pas poser \`proxy-url\` sur une source Tabular.

\`\`\`html
<!-- Grist gouv, document a cle, via proxy declaratif : URL reelle + proxy-url -->
<dsfr-data-source id="src"
  url="https://grist.numerique.gouv.fr/api/docs/DOC_ID/tables/TABLE/records"
  proxy-url="https://mon-proxy.fr"
  transform="records">
</dsfr-data-source>
\`\`\`

\`proxy-url\` reecrit automatiquement les hotes connus vers leur endpoint dedie
(\`/grist-gouv-proxy\`, \`/grist-proxy\`, \`/tabular-proxy\`, \`/insee-proxy\`). Il est
prioritaire sur le global \`window.DSFR_DATA_PROXY\` et la config build. Sans
\`proxy-url\` ni global, l'URL est fetchee en direct (ce qui suffit pour un document
Grist gouv public, et echoue en CORS des qu'un en-tete \`Authorization\` est pose).

Les endpoints \`/tabular-proxy\` et \`/insee-proxy\` existent pour d'autres raisons que
le CORS — un cache ou un quota tenus par l'operateur du proxy — et ne sont jamais une
necessite pour lire ces deux APIs depuis un navigateur.

**\`proxy-url\` ne relaie QUE ces hotes.** Sur tout autre hote — un portail
Opendatasoft en mode adaptateur (\`api-type="opendatasoft"\`), ou une URL quelconque
sans \`use-proxy\` — l'attribut est sans effet : la requete part en direct, et la source
l'ecrit une fois en console (« proxy-url est sans effet »), repris par le volet
Diagnostic. \`use-proxy\` (relais generique \`/cors-proxy\`, cible passee dans l'en-tete
\`X-Target-URL\`) ne vaut qu'en mode URL : deux jeux y ont la meme URL, un cache ne
peut pas les distinguer. Pour servir les donnees depuis le cache du site, c'est
\`relay-url\` (ci-dessous).

### Relais cachable du site hote (\`relay-url\`)
Un site qui a du cache (Varnish, CDN, cache de son CMS) peut faire passer les donnees
d'une dataviz par SON domaine, sous une URL qui identifie la donnee. Il monte une route
de relais (contrat \`docs/RELAY.md\` du depot, relais Node de reference
\`proxy/relay/node/\`) et la declare sur la source, ou une fois pour la page :

\`\`\`html
<!-- La requete part vers
     /donnees-relais/data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/rappelconso/records?... -->
<dsfr-data-source id="src" api-type="opendatasoft" relay-url="/donnees-relais"
  base-url="https://data.economie.gouv.fr" dataset-id="rappelconso">
</dsfr-data-source>

<script>
  window.DSFR_DATA_RELAY = '/donnees-relais';
</script>
\`\`\`

- La source reste en mode adaptateur : \`where\`, \`group-by\`, \`order-by\`, pagination,
  \`server-side\` et \`fetch-mode="export"\` (ODS) vivent dans l'URL, que le relais transmet
  telle quelle. Deux cibles donnent deux URL ; une meme requete donne la meme URL au
  caractere pres.
- Tous les hotes y passent (Opendatasoft, Tabular, Grist en lecture, INSEE, URL quelconque),
  pour les requetes GET vers une autre origine. Une URL relative ou de meme origine n'est
  jamais reecrite.
- AUCUN en-tete n'est envoye au relais : \`headers\` et \`api-key-ref\` sont ignores sur une
  requete relayee (la source l'ecrit une fois en console). Si le portail exige une cle,
  c'est le relais qui l'ajoute.
- Hors relais, sur le chemin habituel (direct ou \`proxy-url\`) : les requetes POST (mode
  SQL de Grist, \`method="POST"\`) ; une cible hors https, sur un port explicite ou avec
  identifiants ; un chemin que le relais refuserait (\`%2f\`, \`//\`...). Sur Tabular,
  \`fetch-mode="export"\` (Parquet) retombe sur la pagination, relayee.
- \`relay-url\` n'est PAS \`proxy-url\` (proxy CORS, cible dans un en-tete, non cachable) et
  n'a aucun rapport avec \`cache-ttl\` (repli hors ligne du navigateur).
- Le relais est fourni par le site hote. Aucune instance publique n'en expose : ne jamais
  ecrire \`relay-url\` dans un code genere sans que l'integrateur ait dit avoir un relais.

APIs avec CORS natif (pas de proxy necessaire) :
- OpenDataSoft (\`*.opendatasoft.com\` et portails publics)
- Tabular data.gouv.fr (\`tabular-api.data.gouv.fr\`)
- INSEE Melodi (\`api.insee.fr\`)`,
  },

  // ---------------------------------------------------------------------------
  // dsfr-data-a11y : companion d'accessibilité unifie
  // ---------------------------------------------------------------------------

  dsfrDataA11y: {
    id: 'dsfrDataA11y',
    name: 'dsfr-data-a11y',
    description:
      'Composant accessibilité unifie : tableau de données, téléchargement CSV et description textuelle',
    trigger: [
      'raw-data',
      'télécharger',
      'download',
      'csv',
      'accessibilité',
      'a11y',
      'lecteur écran',
      'screen reader',
      'aria',
      'tableau accessible',
      'table',
      'description graphique',
      'chart-a11y',
    ],
    content:
      `## dsfr-data-a11y — Companion d'accessibilité unifie

Composant companion qui ameliore l'accessibilité d'une visualisation en offrant
trois alternatives activables independamment :
1. **Tableau accessible** (\`table\`) : table HTML avec les données du graphique
2. **Téléchargement CSV** (\`download\`) : bouton pour exporter les données brutes
3. **Description textuelle** (\`description\`) : transcription libre du contenu du graphique

Le contenu est replie dans un accordeon DSFR par défaut.

### Attributs

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| source | String | \`""\` | ID du dsfr-data-source ou dsfr-data-query |
| for | String | \`""\` | ID de l'element cible pour la liaison ARIA + skip link |
| table | Boolean | \`false\` | Active l'affichage du tableau de données |
| download | Boolean | \`false\` | Active le bouton de téléchargement CSV |
| filename | String | \`"données.csv"\` | Nom du fichier CSV téléchargé |
| description | String | \`""\` | Description textuelle du graphique |
| label-field | String | \`""\` | Colonne pour les labels du tableau |
| value-field | String | \`""\` | Colonne(s) pour les valeurs du tableau (separees par virgules) |
| label | String | \`""\` | Libelle personnalise de la section accessible |
| no-auto-aria | Boolean | \`false\` | Desactive ARIA automatique et skip link |
| decimals | Number | — | Nombre de décimales des cellules numériques du tableau ; absent : au plus 2, format fr-FR (#666). Le CSV reste brut |

Si ni \`table\`, ni \`download\`, ni \`description\` ne sont définis, les trois sont affiches par défaut.

### Fonctionnement ARIA (attribut \`for\`)

Quand \`for="mon-graph"\` est défini :
1. Un **skip link** est injecte dans le graphique cible (visible au focus clavier)
2. \`aria-describedby\` pointe vers un resume concis dans le composant
3. \`aria-details\` pointe vers le tableau de données (si \`table\` est active), seulement quand il est affiché (retiré pendant le chargement et une panne)
4. A la deconnexion, tout est nettoye automatiquement

### Exemple basique
\`\`\`html
<dsfr-data-chart id="mon-graph" source="data" type="bar"
  label-field="region" value-field="total">
</dsfr-data-chart>
<dsfr-data-a11y for="mon-graph" source="data" table download></dsfr-data-a11y>
\`\`\`

### Avec description textuelle
\`\`\`html
<dsfr-data-a11y for="mon-graph" source="data"
  table download
  description="Ce graphique montre la repartition par region. L'Ile-de-France est en tete.">
</dsfr-data-a11y>
\`\`\`

### Avec colonnes personnalisees
\`\`\`html
<dsfr-data-a11y for="mon-graph" source="data"
  table download
  label-field="region" value-field="population,budget"
  filename="export-regions.csv">
</dsfr-data-a11y>
\`\`\`

### En-têtes lisibles : la même grammaire que le graphique
\`label-field\` et \`value-field\` acceptent l'alias inline \`champ:Libellé\` de
\`dsfr-data-chart\` : la colonne lue est \`champ\`, le libellé va en en-tête du tableau
et du CSV. On recopie donc les champs du graphique tels quels (\`value-field\` et
\`value-fields\` du graphique se réunissent, séparés par des virgules, dans le
\`value-field\` de dsfr-data-a11y).
\`\`\`html
<dsfr-data-chart id="g" source="data" type="line" label-field="annee"
  value-field="v_fede:Fédération sélectionnée"
  value-fields="v_all:Ensemble des fédérations">
</dsfr-data-chart>
<dsfr-data-a11y for="g" source="data" table download
  label-field="annee:Année"
  value-field="v_fede:Fédération sélectionnée, v_all:Ensemble des fédérations">
</dsfr-data-a11y>
\`\`\`
Sans deux-points, l'en-tête reste le nom de la colonne. Une colonne nommée qui
n'existe pas dans les données est signalée en console (« colonne … introuvable ») :
sa colonne du tableau serait vide.
Les colonnes se lisent par chemin pointé, comme sur le graphique : sur des lignes
imbriquées, \`value-field="fields.total"\` se recopie tel quel (et \`fields.total:Total\`
lui donne un en-tête).

### Mode manuel (sans ARIA automatique)
\`\`\`html
<dsfr-data-a11y source="data" no-auto-aria table download></dsfr-data-a11y>
\`\`\`

### Cohabitation avec DataBox
Si le graphique cible utilise l'attribut \`databox\`, ne PAS ajouter les attributs
\`table\` et \`download\` sur dsfr-data-a11y (DataBox les fournit déjà avec un meilleur
rendu : switch chart/tableau integre, CSV natif). Conserver uniquement :
- \`for\` + \`source\` (obligatoires)
- \`description\` (texte accessible pour lecteurs d'écran)

\`\`\`html
<!-- Avec DataBox : pas de table ni download sur a11y -->
<dsfr-data-chart id="chart" source="data" type="bar"
  label-field="region" value-field="total"
  databox databox-title="Population" databox-download>
</dsfr-data-chart>
<dsfr-data-a11y for="chart" source="data"
  description="L'Ile-de-France concentre la majorite.">
</dsfr-data-a11y>
\`\`\`

### Notes
- Le contenu est dans un accordeon DSFR (replie par défaut)
- Le CSV utilise le separateur \`;\` (standard francais)
- Le tableau est limite a 100 lignes ; le CSV contient toutes les données
- Les cellules numériques du tableau sont en fr-FR (\`2.27\` → « 2,27 », au plus 2 décimales
  ou \`decimals\`) ; les chaînes (codes INSEE, SIREN) restent intactes, le CSV reste brut (#666)
- Un petit ratio ne s'affiche jamais « 0 » : sans \`decimals\`, une valeur non nulle inférieure à
  0,01 en valeur absolue garde deux chiffres significatifs (0,00123 → « 0,0012 », #1282). Le CSV
  porte toujours la valeur brute (\`0.00123\`), pas l'arrondi d'affichage
- Compatible avec tous les composants de rendu (chart, datalist, display, kpi)` +
      reference('dsfr-data-a11y'),
  },

  // ---------------------------------------------------------------------------
  // dsfr-data-map + dsfr-data-map-layer
  // ---------------------------------------------------------------------------

  dsfrDataMap: {
    id: 'dsfrDataMap',
    name: 'dsfr-data-map',
    description:
      'Carte interactive Leaflet multi-couches avec POI, geoshape, cercles, clustering et chargement par viewport',
    trigger: [
      'carte',
      'map',
      'leaflet',
      'poi',
      'marker',
      'geoshape',
      'geojson',
      'clustering',
      'bbox',
      'viewport',
      'tuiles',
      'ign',
      'geoplateforme',
      'cercles proportionnels',
      'heatmap',
      'carte interactive',
      'geo_point',
      'geo_shape',
      'choropleth carte',
      'map layer',
      'timeline',
      'animation temporelle',
      'carte animee',
      'evolution temporelle',
      'color-map',
      'couleur catégorielle',
      'couleur par valeur',
      'souverainete',
      'sovereign-only',
      'osm-fr',
      'tiles-attribution',
      'fond de carte',
      'clé api tuiles',
      'légende',
      'legende carte',
      'map-legend',
      'classes',
      'bornes',
      'fond atténué',
      'tiles-style',
      'tiles-switcher',
      'changer de fond',
      'selecteur de fond',
      'vue aérienne',
      'fit-zone',
      'contours',
      'fonds administratifs',
      'geo/regions',
      'geo/departements',
      'refine-on-click',
      'map-select',
      'clic sur la carte',
      'carte comme filtre',
      'annuaire',
      'group-field',
      'un marqueur par',
      'format long',
      'données longues',
    ],
    content:
      `## dsfr-data-map + dsfr-data-map-layer — Carte interactive multi-couches

Deux composants complementaires :
- \`dsfr-data-map\` : conteneur carte (init Leaflet, tuiles, viewport). **Ne consomme pas de données.**
- \`dsfr-data-map-layer\` : couche de données (markers, geoshape, circle, heatmap). Utilise \`SourceSubscriberMixin\`.

Cela permet le **multi-source** naturellement : chaque layer a sa propre source.

### Chargement du bundle

\`\`\`html
<script src="\${'${LIB_URL}'}/dsfr-data.map.umd.js"></script>
\`\`\`

Ou via le bundle complet \`dsfr-data.esm.js\` / \`dsfr-data.umd.js\`.
Leaflet est charge dynamiquement (pas inclus dans le bundle).

### Attributs dsfr-data-map (conteneur)

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| center | String | \`"46.603,2.888"\` | Centre initial \`"lat,lon"\` |
| zoom | Number | \`6\` | Zoom initial (1-18) |
| min-zoom | Number | \`2\` | Zoom minimum |
| max-zoom | Number | \`18\` | Zoom maximum |
| height | String | \`"500px"\` | Hauteur CSS (px, vh, rem). Un \`%\` est un ratio de la largeur (ex: \`"60%"\` = 60% de la largeur) |
| tiles | String | \`"ign-plan"\` | Fond de carte : \`ign-plan\`, \`ign-ortho\`, \`ign-cadastre\`, \`osm-fr\` (alias : \`osm\`), \`osm-standard\`, \`opentopomap\`, ou URL template. Deprecies (redirigent vers \`ign-plan\` avec warning) : \`ign-topo\`, \`carto-positron\`, \`carto-dark\` |
| tiles-attribution | String | \`""\` | Mention d'attribution quand \`tiles\` est une URL custom. Obligatoire (ODbL + CGU du fournisseur) ; ignore sur un preset connu |
| tiles-style | String | \`""\` | Fond attenue pour une carte thematique : \`muted\` (gris + 55 % d'opacite) ou \`grey\` (niveaux de gris). Fond « neutre » = \`ign-plan\` + \`tiles-style="muted"\`. Les encarts heritent du reglage |
| tiles-switcher | String | \`""\` | Fonds proposes au LECTEUR, separes par des virgules (\`"ign-plan,ign-ortho"\`). Rend un menu deroulant « Fond de carte » en haut a droite, utilisable au clavier ; les encarts suivent. Au moins deux presets connus, sinon rien ne s'affiche. Sans effet avec \`locked\` ou \`no-controls\` |
| sovereign-only | Boolean | \`false\` | Restreint \`tiles\` aux presets IGN souverains. Tout autre preset (\`osm-fr\`, \`osm-standard\`, \`opentopomap\`...) ou URL custom est refuse avec \`console.warn\` et remplace par \`ign-plan\`. |
| no-controls | Boolean | \`false\` | Masque les controles de zoom |
| locked | Boolean | \`false\` | Carte verrouillee : aucune interaction (pan/zoom/clavier) — encarts, vignettes |
| insets | String | \`""\` | Raccourci encarts territoriaux : groupe et/ou territoires nommes (\`"drom"\`, \`"drom,corse"\`) |
| fit-bounds | Boolean | \`false\` | Ajuste le viewport aux données a chaque mise a jour (combine a max-bounds : emprise clippee a la zone — les DROM ne dezooment pas la vue, un filtre regional zoome dessus) |
| max-bounds | String | \`""\` | Limites du deplacement \`"latSW,lonSW,latNE,lonNE"\` (clippe aussi le fit si fit-zone est vide) |
| fit-zone | String | \`""\` | Zone de clip du fit \`"latSW,lonSW,latNE,lonNE"\`, pan libre. Défaut : max-bounds, sinon la metropole (\`41,-5.5,51.5,10\`) des qu'un encart ultramarin est present (\`insets="drom"\`), sinon rien. \`none\` desactive |
| name | String | \`""\` | Titre (aria-label) |
| idle-message | String | \`"Choisissez un filtre pour afficher les données"\` | Message pose sur le fond de carte tant qu'une couche attend un filtre (\`require-where\` sur la source ou la query amont, #690). La couche est alors VIDE (formes, grappes, legende) : elle ne garde pas les points du dernier filtre retire. Les encarts ne repetent pas le message |

### Attributs dsfr-data-map-layer (couche)

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| source | String | \`""\` | ID de la source (requis) |
| type | String | \`"marker"\` | \`marker\`, \`geoshape\`, \`circle\`, \`heatmap\` |
| lat-field | String | \`""\` | Chemin vers latitude |
| lon-field | String | \`""\` | Chemin vers longitude |
| geo-field | String | \`""\` | Chemin vers GeoJSON (Point, Polygon) — objet ou chaine JSON serialisee (colonnes Text Grist/CSV) |
| shape-class | String | \`""\` | Classe CSS appliquee aux traces SVG (geoshape/circle) — motifs hachures via <pattern> defini par la page |
| no-interactive | Boolean | \`false\` | Couche decorative : aucun clic/tooltip/popup (contours administratifs, habillage) |
| label | String | \`""\` | Libellé de la couche — libellé du tag du contexte en \`refine-on-click\` (défaut : le nom du champ) |
| group-field | String | \`""\` | Regroupement (#1108) : un élément tracé par valeur distincte du champ ; au clic, popup / volet reçoivent TOUTES les lignes du groupe (une ligne de tableau par enregistrement, \`popup-template\` appliqué par ligne). Position, couleur, rayon, tooltip : ceux du premier enregistrement positionné. \`max-items\` compte des groupes. Sans effet sur \`heatmap\` |
| refine-on-click | String | \`""\` | Champ dont la valeur de l'objet clique devient un filtre \`eq\` (#681) : premier clic = filtre, second clic sur le même objet = retrait, autre objet = remplacement. Avec \`context\` (recommandé) : filtre du dsfr-data-context (tag, URL, dialecte de chaque cible). Sans \`context\` : commande directe a \`source\` (whereKey \`map-select-ID\`, sans tag ni URL) |
| context | String | \`""\` | Id du dsfr-data-context auquel s'enregistrer en \`refine-on-click\` (#681, ADR-104). Peut etre declare apres la couche |
| popup-template | String | \`""\` | Template : \`"{nom} — {val} kW"\` |
| popup-fields | String | \`""\` | Champs pour tableau auto : \`"nom,adresse"\` |
| tooltip-field | String | \`""\` | Champ affiche au survol |
| color | String | \`"#000091"\` | Couleur (DSFR blue-france). Fallback si color-map ne matche pas |
| color-field | String | \`""\` | Champ dont la valeur determine la couleur (mapping catégoriel) |
| color-map | String | \`""\` | Paires \`valeur:#couleur\` separees par virgule. Ex: \`"1:#00A95F,2:#FF9940,3:#E1000F"\`. Virgule ou deux-points dans une valeur : \`%2C\` / \`%3A\` (\`"Commerce%2C transport:#000091"\`). Meme grammaire sur dsfr-data-chart |
| color-other-label | String | \`"Autres valeurs"\` | Libelle, dans la legende, des valeurs de color-field ABSENTES de color-map (elles prennent la couleur de repli \`color\`). Ex: \`"Etat inconnu"\`. Ce n'est pas un \`empty-label\` : une valeur hors color-map peut etre renseignee — ne pas ecrire « Non renseigne » sur un champ ouvert |
| fill-field | String | \`""\` | Champ numérique pour choropleth (geoshape ET circle : cercles colorés par classes). Avec color-field, fill-field donne le remplissage et color-field le contour |
| fill-opacity | Number | \`0.6\` | Opacite remplissage |
| selected-palette | String | \`""\` | Palette choropleth : \`sequentialAscending\` (défaut), \`sequentialDescending\`, \`divergentAscending\`, \`divergentDescending\`, \`neutral\`, \`categorical\` |
| classes | Number | \`0\` | Nombre de classes de la choropleth ; \`0\` = autant que de couleurs dans l'echelle (9) |
| method | String | \`"quantile"\` | Discretisation : \`quantile\` (effectifs egaux), \`equal\` (intervalles egaux), \`manual\` (bornes de breaks) |
| breaks | String | \`""\` | Bornes superieures manuelles \`"10,50,100"\` (= 4 classes) ; implique \`method="manual"\` |
| radius | Number | \`8\` | Rayon fixe (circle) |
| radius-field | String | \`""\` | Champ rayon variable (circle). Echelle : voir \`radius-scale\` |
| radius-scale | String | \`"linear"\` | Echelle du rayon variable. \`linear\` (defaut) : le RAYON suit la valeur, de radius-min (plus petite valeur) a radius-max (plus grande). \`sqrt\` : l'AIRE suit la valeur, ancree a zero — rayon = radius-max × √(valeur / max) ; valeur ×4 = rayon ×2 ; 0, negatif ou absent = rayon nul (point d'1 px) ; radius-min sans effet. **Symboles proportionnels : toujours \`sqrt\`.** Sans effet avec radius-unit="m" |
| radius-unit | String | \`"px"\` | \`px\` ou \`m\` |
| radius-min | Number | \`4\` | Rayon de la plus petite valeur en echelle lineaire (px). Sans effet en \`sqrt\` |
| radius-max | Number | \`30\` | Rayon de la plus grande valeur (px), les deux echelles |
| heat-radius | Number | \`25\` | Rayon heatmap (px) |
| heat-blur | Number | \`15\` | Flou heatmap (px) |
| heat-field | String | \`""\` | Champ ponderation heatmap |
| cluster | Boolean | \`false\` | Active le clustering |
| cluster-radius | Number | \`80\` | Rayon clustering pixels |
| min-zoom | Number | \`0\` | Zoom min pour cette couche |
| max-zoom | Number | \`18\` | Zoom max pour cette couche |
| bbox | Boolean | \`false\` | Chargement par viewport |
| bbox-debounce | Number | \`300\` | Delai re-fetch (ms) |
| bbox-field | String | \`""\` | Champ geo pour bbox (auto-détecté si vide) |
| max-items | Number | \`5000\` | Limite elements rendus |
| time-field | String | \`""\` | Champ date/heure pour animation temporelle |
| time-bucket | String | \`"none"\` | Granularite : \`none\`, \`hour\`, \`day\`, \`month\`, \`year\` |
| time-mode | String | \`"snapshot"\` | \`snapshot\` (pas courant) ou \`cumulative\` (tout jusqu'au pas courant) |

### Resolution des coordonnees (3 modes)

1. \`lat-field\` + \`lon-field\` : coordonnees separees
2. \`geo-field\` vers GeoJSON Point : \`{ type: "Point", coordinates: [lon, lat] }\`
3. \`geo-field\` vers ODS : \`{ lat: N, lon: N }\`
4. Auto-detection sans \`geo-field\` : les points (marker, circle, heatmap) cherchent
   \`geo_point_2d\`, \`geopoint\`, \`geo_point\` ; une couche \`geoshape\` prend la premiere
   colonne \`geo_shape\`, \`geometry\` ou \`geom\` qui porte du GeoJSON (objet ou chaine).
   Si aucune ne convient, la couche le dit en console et ne trace rien : poser alors
   \`geo-field\`.

### Fonds de carte predefinis (sans clé API)

- \`ign-plan\` : Plan IGN (Geoplateforme) — defaut
- \`ign-ortho\` : Vue aerienne IGN
- \`ign-cadastre\` : Parcelles cadastrales IGN
- \`osm\` / \`osm-fr\` : OpenStreetMap France — best effort ; la politique d'usage OSM France exige un site public sans login ni intranet, sans but lucratif et a trafic modere
- \`osm-standard\` : OpenStreetMap (tuiles osm.org) — best effort, sans SLA
- \`opentopomap\` : OpenTopoMap (carte topographique communautaire) — best effort

Presets deprecies (resolvent vers \`ign-plan\` avec un \`console.warn\`) :

- \`ign-topo\` : couche BDUNI quasi vide, couches SCAN topo soumises a clé API
- \`carto-positron\`, \`carto-dark\` : CARTO exige desormais une clé API et filigrane les tuiles anonymes ("API KEY REQUIRED") en HTTP 200

**Il n'y a pas de fond sombre souverain.** Ne pas proposer \`carto-dark\` : il ne fonctionne plus.

### Laisser le lecteur choisir son fond (tiles-switcher)

\`tiles\` fixe le fond pour toute la page ; \`tiles-switcher\` ouvre le choix au lecteur.

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6" tiles="ign-plan" tiles-switcher="ign-plan,ign-ortho">
  <dsfr-data-map-layer source="sites" type="marker" geo-field="geo"></dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

- Menu deroulant natif etiquete « Fond de carte », en haut a droite de la carte : atteint au clavier
  avant la carte (juste apres le lien d'evitement), valeur annoncee par les lecteurs d'ecran.
- Les entrees sont des **presets** (\`ign-plan\`, \`ign-ortho\`, \`ign-cadastre\`, \`osm-fr\`, \`osm-standard\`,
  \`opentopomap\`, alias compris) ; une URL custom ou un nom inconnu est ecarte avec un \`console.warn\`.
- Il faut au moins deux fonds differents apres resolution, sinon aucun selecteur n'est rendu.
  Avec \`sovereign-only\`, ne declarer que des presets IGN — les autres retombent tous sur \`ign-plan\`.
- Le fond courant est ajoute en tete s'il manque a la liste. Les encarts (\`insets\`) suivent le choix.
- Evenement \`dsfr-data-map-tiles-change\` \`{ tiles }\` (bubbles, composed) a chaque bascule du lecteur.
- Sans effet avec \`locked\` ou \`no-controls\`.

### Fond de carte custom (URL + clé API)

Toute valeur de \`tiles\` qui n'est pas un preset est traitee comme une URL template \`{z}/{x}/{y}\`.
Dans ce cas \`tiles-attribution\` est **obligatoire** (sans elle la carte s'affiche sans mention,
ce qui n'est conforme ni a l'ODbL ni aux CGU du fournisseur) :

\`\`\`html
<dsfr-data-map
  tiles="https://exemple.tld/tiles/{z}/{x}/{y}.png?key=VOTRE_CLE"
  tiles-attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, &copy; Fournisseur'>
</dsfr-data-map>
\`\`\`

La clé appartient a l'integrateur (domaine et quota nominatifs) : la bibliotheque n'en porte aucune.

### Exemple : POI avec clustering

\`\`\`html
<dsfr-data-source id="bornes" api-type="opendatasoft"
  base-url="https://odre.opendatasoft.com" dataset-id="bornes-irve"
  select="geo_point_2d,nom_station,puissance_nominale"
  limit="5000">
</dsfr-data-source>

<dsfr-data-map center="46.6,2.3" zoom="6" tiles="ign-plan" fit-bounds>
  <dsfr-data-map-layer source="bornes" type="marker"
    geo-field="geo_point_2d"
    popup-fields="nom_station,puissance_nominale"
    tooltip-field="nom_station"
    cluster cluster-radius="60">
  </dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

### Exemple : cercles proportionnels

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6">
  <dsfr-data-map-layer source="villes" type="circle"
    lat-field="latitude" lon-field="longitude"
    radius-field="population" radius-scale="sqrt" radius-max="30"
    color="#000091" fill-opacity="0.4"
    popup-fields="nom,population"
    tooltip-field="nom">
  </dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

**Toujours \`radius-scale="sqrt"\` pour des symboles proportionnels.** L'œil compare des AIRES :
avec l'echelle par defaut (\`linear\`), c'est le rayon qui suit la valeur, et une valeur dix fois
plus grande occupe jusqu'a cent fois plus de surface. En \`sqrt\`, l'aire est proportionnelle a la
valeur et l'echelle part de zero : une valeur nulle n'a pas de cercle (un point d'un pixel), la
plus grande prend \`radius-max\`. L'echelle lineaire reste le defaut pour ne pas deplacer les
cartes existantes ; elle convient a un indice ou un rang, pas a une quantite.

### Exemple : couleurs catégorielles (color-map)

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6">
  <dsfr-data-map-layer source="depts" type="geoshape"
    geo-field="geo_shape"
    color-field="statut"
    color-map="1:#00A95F,2:#FF9940,3:#E1000F,4:#000091"
    fill-opacity="0.6"
    popup-template="<b>{nom}</b><br>Statut : {statut_label}">
  </dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

### Exemple : choroplethe a 5 classes avec legende et fond attenue

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6" tiles="ign-plan" tiles-style="muted">
  <dsfr-data-map-layer id="couche-pop" source="departements" type="geoshape"
    geo-field="geo_shape" fill-field="population"
    selected-palette="sequentialAscending" classes="5" method="quantile"
    tooltip-field="nom">
  </dsfr-data-map-layer>
  <dsfr-data-map-legend for="couche-pop" label="Population"></dsfr-data-map-legend>
</dsfr-data-map>
\`\`\`

Bornes imposees : \`breaks="1000,5000,20000"\` (4 classes, method manual implicite).

### Exemple : multi-couches geoshape + POI

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6" tiles="ign-plan">
  <dsfr-data-map-layer source="departements" type="geoshape"
    geo-field="geo_shape" fill-field="population"
    selected-palette="sequentialAscending" fill-opacity="0.5"
    popup-template="<b>{nom}</b><br>Population : {population}">
  </dsfr-data-map-layer>
  <dsfr-data-map-layer source="prefectures" type="marker"
    geo-field="geo_point_2d"
    tooltip-field="nom" color="#C9191E">
  </dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

### dsfr-data-map-popup — Affichage au clic

Composant compagnon optionnel qui definit un template et un mode d'affichage pour le clic sur un element.

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| mode | String | \`"popup"\` | \`popup\`, \`modal\`, \`panel-right\`, \`panel-left\` |
| title-field | String | \`""\` | Champ pour le titre panneau/modale |
| width | String | \`"350px"\` | Largeur du panneau latéral, bornée à la largeur de la carte |
| for | String | \`""\` | ID du layer cible (vide = tous) |

Template avec \`<template>\` et interpolation \`{{champ}}\` (même moteur que dsfr-data-display,
toujours échappé, \`{{{champ}}}\` traité comme \`{{champ}}\`) : \`{{champ.sous.clé}}\`,
\`{{champ:number}}\`, \`{{champ:date}}\`, \`{{tags:join: / }}\`, \`{{lien:url}}\` (à utiliser
dans tout \`href\`), \`{{champ|défaut}}\`, blocs \`{{#if champ}}…{{/if}}\` / \`{{#unless}}\` et
\`{{#each champ}}…{{/each}}\` (répétition sur un champ tableau, \`{{.}}\` = l'élément, \`{{$index}}\`
= son rang). Sans template, tableau auto.

Le panneau latéral est ancré dans la carte, pas dans la fenêtre : sa largeur est bornée à
celle de la carte. Sur téléphone (viewport 375-393 px, gouttières DSFR : carte ~340 px) un
\`width\` de 350 à 400 px donne donc un panneau pleine largeur, sans rognage — inutile de
prévoir une largeur responsive.

\`\`\`html
<dsfr-data-map-popup mode="panel-right" title-field="nom" width="380px">
  <template>
    <h4>{{nom}}</h4>
    <p>{{adresse}}, {{code_postal}} {{commune}}</p>
    <p class="fr-text--bold">{{prix:number}} EUR</p>
    <p>Mis à jour le {{date_maj:date}}</p>
    {{#if site_web}}<a class="fr-link" href="{{site_web:url}}">Site web</a>{{/if}}
  </template>
</dsfr-data-map-popup>
\`\`\`

### Exemple : données longues — un marqueur par entité, la liste de ses éléments (group-field, #1108)

Données au format **long** : une ligne par couple entité × élément (ville × aide), coordonnées
répétées sur chaque ligne (Lille ×4, Amiens ×4…). Demande typique : **un seul marqueur par ville**
et, au clic, un **volet qui liste chaque aide** de la ville. Recette : \`group-field\` sur la couche
+ \`dsfr-data-map-popup mode="panel-right"\`. Les données restent telles quelles, sans query.

\`\`\`html
<!-- Une ligne par couple ville x aide ; toute source convient (Grist, Opendatasoft, CSV...) -->
<dsfr-data-source id="aides" data='[
  {"Ville":"Lille","Latitude":50.63,"Longitude":3.06,"Action / aide nationale":"Action cœur de ville","Domaine":"Urbanisme"},
  {"Ville":"Lille","Latitude":50.63,"Longitude":3.06,"Action / aide nationale":"Fonds vert","Domaine":"Transition écologique"},
  {"Ville":"Amiens","Latitude":49.89,"Longitude":2.30,"Action / aide nationale":"Action cœur de ville","Domaine":"Urbanisme"}
]'></dsfr-data-source>

<dsfr-data-map center="46.6,2.3" zoom="6" height="550px">
  <dsfr-data-map-layer source="aides" type="marker"
    lat-field="Latitude" lon-field="Longitude"
    group-field="Ville" tooltip-field="Ville"
    popup-fields="Action / aide nationale,Domaine">
  </dsfr-data-map-layer>
  <dsfr-data-map-popup mode="panel-right" title-field="Ville" width="380px"></dsfr-data-map-popup>
</dsfr-data-map>
\`\`\`

- Un marqueur par valeur distincte de \`Ville\` ; le volet a pour titre la ville, puis un tableau
  \`Action / aide nationale\` | \`Domaine\` avec **une ligne par aide** (borne : 200 lignes, puis
  « … et N autres »). Avec un \`<template>\` dans le compagnon, le gabarit est appliqué **par ligne**.
- Une colonne constante sur toutes les lignes d'une ville (« Nombre total d'actions » = 4 sur
  les 4 lignes de Lille) est un attribut de la ville, pas de l'aide : ne pas la mettre dans
  \`popup-fields\` (le volet afficherait « Chèque énergie | 4 »). Voir le piège du total répété
  (skill métier \`datavizMetier\`, référence \`echelles-honnetes\`).
- Alternatives et leurs limites :
  - \`dsfr-data-query group-by="Ville,Latitude,Longitude"\` : un marqueur par ville, mais **perd les
    lignes** (aucune agrégation ne collecte la liste des aides).
  - \`dsfr-data-pivot\` : une **colonne par élément**, vides comprises, avec un compte en cellule —
    pas une liste.
  - \`refine-on-click="Ville"\` + \`context\` + \`dsfr-data-list\` filtrée : la liste est **à côté** de
    la carte, pas dans le volet (utile quand la liste doit rester visible ou triable).

### Piège : clustering n'est pas regroupement

\`cluster\` rassemble des marqueurs **proches à l'écran**, selon le zoom : la grappe se défait en
zoomant, et les quatre lignes de Lille redeviennent quatre marqueurs empilés au même point. Il ne
dédoublonne pas une entité. Pour « un point par entité » : \`group-field\` (compatible avec
\`cluster\` : chaque groupe devient un point de la grappe).

### La carte comme filtre — dsfr-data-map-select et refine-on-click (#681, ADR-104)

Au clic sur un marqueur, un cercle ou une forme (jamais en \`no-interactive\`), la couche emet
\`dsfr-data-map-select\` \`{ record, layerId, selected }\` (bubbles, composed) en plus de la popup :
tout JS de page peut reagir. \`selected\` vaut \`true\` a la selection, \`false\` au retrait
(second clic sur le même objet).

Avec \`refine-on-click="champ"\` + \`context="ctx"\` (recommande), la couche s'enregistre comme
filtre \`eq\` du dsfr-data-context : premier clic = filtre diffuse a toutes les sources du contexte
(au dialecte de chacune), tag dans dsfr-data-context-tags (libelle = \`label\` de la couche ou le
champ), URL portee par le contexte (\`url-sync\`) ; second clic sur le même objet = retrait ; autre
objet = remplacement. Sans \`context\`, la clause part directement a \`source\` (whereKey
\`map-select-ID\`) : pas de tag, pas d'URL, pas de traduction de dialecte — chemin degrade.

Recette annuaire (la carte filtre la liste) :

\`\`\`html
<dsfr-data-source id="etablissements" api-type="opendatasoft" base-url="…" dataset-id="…"></dsfr-data-source>
<dsfr-data-source id="etablissements-carte" api-type="opendatasoft" base-url="…" dataset-id="…"></dsfr-data-source>

<!-- Le contexte ne cible que la liste : la carte garde tous ses points -->
<dsfr-data-context id="ctx" sources="etablissements" url-sync></dsfr-data-context>
<dsfr-data-context-tags for="ctx"></dsfr-data-context-tags>

<dsfr-data-map center="46.6,2.3" zoom="6" fit-bounds>
  <dsfr-data-map-layer source="etablissements-carte" type="marker" geo-field="geo_point_2d"
    tooltip-field="commune" refine-on-click="commune" context="ctx" label="Commune">
  </dsfr-data-map-layer>
</dsfr-data-map>
<dsfr-data-list source="etablissements" columns="nom,adresse,commune"></dsfr-data-list>
\`\`\`

Piege : si la source de la carte est AUSSI dans \`sources\` du contexte, la carte se filtre
elle-même au clic (seul l'objet clique reste, jusqu'au second clic). Pour garder tous les points,
donner a la carte sa propre source (deux dsfr-data-source sur le même jeu) et ne lister que la
liste dans \`sources\` — c'est \`sources\` du contexte qui regle les cibles, pas la couche.

### Exemple : zoom ranges (multi-resolution)

\`\`\`html
<dsfr-data-map center="46.6,2.3" zoom="6" height="600px">
  <!-- Zoom 1-9 : regions -->
  <dsfr-data-map-layer source="regions" type="geoshape"
    geo-field="geo_shape" fill-field="population"
    min-zoom="1" max-zoom="9">
  </dsfr-data-map-layer>
  <!-- Zoom 10+ : communes viewport -->
  <dsfr-data-map-layer source="communes" type="geoshape"
    geo-field="geo_shape" fill-field="population"
    min-zoom="10" bbox>
  </dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

### dsfr-data-map-legend — Legende d'une couche

Composant compagnon place comme enfant de \`dsfr-data-map\` (ou n'importe ou dans la page avec \`for\`).
Rend sous la carte une liste DSFR « pastille + texte » (pastille \`aria-hidden\`, le texte porte le sens — RGAA) :
- choroplethe (\`fill-field\`) : une entree par classe, bornes chiffrees fr-FR (« De 1 000 à 5 000 ») ;
- couche categorielle (\`color-field\` + \`color-map\`) : une entree par paire, plus « Autres valeurs » (repli \`color\`) si des valeurs n'ont pas matche — libelle modifiable par \`color-other-label\` sur la couche ;
- couche monochrome : une entree, libellee par \`label\`.
Se rafraichit a chaque rendu de la couche (filtre amont, timeline, bbox) : la couche expose \`getLegendEntries()\` et emet \`dsfr-data-map-layer-render\`.
Hors perimetre : \`dsfr-data-chart type="map"\` (echelle continue DSFR Chart, pas de classes).

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| for | String | \`""\` | Id (ou \`source\`) de la couche decrite. Vide = toutes les couches directes de la carte |
| label | String | \`""\` | Titre au-dessus de la liste ; libelle de l'entree unique d'une couche monochrome |

\`\`\`html
<dsfr-data-map-layer id="statuts" source="sites" type="marker" geo-field="geo_point_2d"
  color-field="statut" color-map="ouvert:#18753C,ferme:#C9191E" color="#929292">
</dsfr-data-map-layer>
<dsfr-data-map-legend for="statuts" label="Statut du site"></dsfr-data-map-legend>
\`\`\`

### Fonds administratifs livres dans le paquet (sans API)

Le paquet npm livre deux GeoJSON simplifies, hors bundle : \`dsfr-data/geo/regions.json\` (18 regions)
et \`dsfr-data/geo/departements.json\` (101 departements), proprietes \`code\` et \`nom\`
(Contours administratifs Etalab, Licence Ouverte 2.0). Servir par la page ou un CDN npm ; joindre
sur \`code\` (\`dsfr-data-join\`) pour une choroplethe sans referentiel geographique distant.

\`\`\`html
<dsfr-data-source id="contours" url="https://cdn.jsdelivr.net/npm/dsfr-data@0/geo/regions.json"
  transform="features"></dsfr-data-source>
<dsfr-data-map center="46.6,2.9" zoom="6" insets="drom" fit-bounds>
  <!-- Habillage decoratif : no-interactive, exclu du fit -->
  <dsfr-data-map-layer source="contours" type="geoshape" geo-field="geometry"
    no-interactive color="#666" fill-opacity="0"></dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

Avec \`insets="drom"\` et sans \`max-bounds\`, le fit se cale par défaut sur la metropole (\`fit-zone\`).

### dsfr-data-map-inset — Encarts territoriaux (DROM, Corse...)

Composant compagnon place comme enfant de \`dsfr-data-map\`. Rend une mini-carte verrouillee centree
sur un territoire, qui reutilise automatiquement les couches ET le popup de la carte hote : un clic
sur un element de l'encart ouvre le volet/la modale de la carte principale (un seul template).

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| territory | String | \`""\` | Territoire predefini : \`guadeloupe\`, \`martinique\`, \`guyane\`, \`la-reunion\`, \`mayotte\`, \`saint-pierre-et-miquelon\`, \`saint-martin\`, \`saint-barthelemy\`, \`nouvelle-caledonie\`, \`polynesie-francaise\`, \`wallis-et-futuna\`, \`corse\` |
| center | String | \`""\` | Centre \`"lat,lon"\` (requis sans territory ; prioritaire sur le preset) |
| zoom | Number | \`8\` | Zoom fixe (prioritaire sur le preset) |
| label | String | \`""\` | Libelle affiche au-dessus (et nom accessible) |
| height | String | \`"160px"\` | Hauteur de la mini-carte |

\`\`\`html
<dsfr-data-map center="46.5,2.6" zoom="6" tiles="ign-plan">
  <dsfr-data-map-layer source="territoires" type="geoshape" geo-field="geojson"></dsfr-data-map-layer>
  <dsfr-data-map-popup mode="panel-right" title-field="nom"><template>...</template></dsfr-data-map-popup>
  <dsfr-data-map-inset territory="guadeloupe"></dsfr-data-map-inset>
  <dsfr-data-map-inset territory="nouvelle-caledonie"></dsfr-data-map-inset>
  <dsfr-data-map-inset center="4.63,-52.45" zoom="8" label="CA du Centre Littoral"></dsfr-data-map-inset>
</dsfr-data-map>
<!-- Raccourci equivalent pour les 5 DROM : <dsfr-data-map insets="drom"> -->
\`\`\`

Chaque encart clone les couches de la carte hote : memes lignes, **aucune requete de plus**, mais il
ne trace que les entites de **son emprise** (classes de couleur, rayons et plafond \`max-items\`
calcules sur le jeu entier, comme sur la carte principale). Un filtre ou un pas de timeline
remplace ses entites. Limite : avec \`bbox\` sur la couche, la source ne charge que la zone visible
de la carte principale — les encarts restent vides ; pour des encarts renseignes, ne pas poser \`bbox\`.

Un preset \`territory\` cadre le territoire ENTIER dans l'encart par defaut (10rem x 160px) : ne
pas poser de \`zoom\` pour le voir en entier (un \`zoom\` pose prime, pour un cadrage resserre ou un
encart plus petit). Exception voulue : \`polynesie-francaise\` cadre Tahiti et Moorea (l'essentiel de
la population, des iles lisibles dans 160 px) — le territoire entier demanderait le zoom 3 ; pour
un autre archipel, poser \`center\` et \`zoom\`. Il est au zoom 7, le plus grand que sert le fond par
defaut : le Plan IGN (\`ign-plan\`) ne repond plus au-dela du zoom 7 sur la Polynesie, la
Nouvelle-Caledonie et Wallis-et-Futuna — un encart de ces territoires avec \`zoom="8"\` ou plus sort
GRIS, sauf a poser \`tiles="ign-ortho"\` ou \`tiles="osm"\` sur la carte.

### dsfr-data-map-timeline — Animation temporelle

Composant compagnon place comme enfant de \`dsfr-data-map\`. Decouvre automatiquement les layers ayant \`time-field\` et pilote leur affichage frame par frame.

| Attribut | Type | Défaut | Description |
|----------|------|--------|-------------|
| for | String | \`""\` | IDs des layers cibles (virgules). Vide = tous les layers avec time-field |
| speed | Number | \`1\` | Multiplicateur vitesse (0.5, 1, 2, 4) |
| interval | Number | \`1000\` | Intervalle de base entre frames (ms) |
| label | String | \`"auto"\` | Format du libelle du pas courant (\`auto\` = valeur brute du pas) |

Controles : play/pause, stop, pas-a-pas, slider, vitesse.
Clavier : Espace (play/pause), fleches (pas-a-pas), Home/End (debut/fin).
Accessibilité : pas d'auto-play, prefers-reduced-motion respecte, ARIA labels, aria-live.

\`\`\`html
<dsfr-data-source id="source-temps" data='[
  {"region":"Paris","lat":48.85,"lon":2.35,"valeur":120,"date":"2025-T1"},
  {"region":"Paris","lat":48.85,"lon":2.35,"valeur":250,"date":"2025-T2"},
  {"region":"Lyon","lat":45.76,"lon":4.83,"valeur":80,"date":"2025-T1"},
  {"region":"Lyon","lat":45.76,"lon":4.83,"valeur":160,"date":"2025-T2"}
]'></dsfr-data-source>

<dsfr-data-map center="46.6,2.3" zoom="6" height="550px">
  <dsfr-data-map-layer source="source-temps" type="circle"
    lat-field="lat" lon-field="lon"
    radius-field="valeur" radius-min="6" radius-max="35"
    color="#000091" fill-opacity="0.5"
    tooltip-field="region"
    time-field="date" time-mode="snapshot">
  </dsfr-data-map-layer>
  <dsfr-data-map-timeline speed="1" interval="1500">
  </dsfr-data-map-timeline>
</dsfr-data-map>
\`\`\`
` +
      reference(
        'dsfr-data-map',
        'dsfr-data-map-layer',
        'dsfr-data-map-popup',
        'dsfr-data-map-inset',
        'dsfr-data-map-timeline',
        'dsfr-data-map-legend'
      ),
  },

  // ---------------------------------------------------------------------------
  // Troubleshooting et pieges courants
  // ---------------------------------------------------------------------------

  troubleshooting: {
    id: 'troubleshooting',
    name: 'Troubleshooting',
    description: 'Pieges courants et erreurs frequentes',
    trigger: [
      'erreur',
      'bug',
      'marche pas',
      'probleme',
      'vide',
      'affiche pas',
      'ne fonctionne pas',
    ],
    content: `## Pieges courants et troubleshooting

### 0. Quand il n'y a pas de symptôme — les pieges muets
Les sections suivantes partent d'un symptôme visible. La famille la plus coûteuse n'en produit
aucun : la page rend un résultat plausible et faux. Ce qui reste muet aujourd'hui, une fois
déduits les correctifs de diagnostic (#641, #646, #653, #659, #727, #729, #730, #731) :
- **Grammaire d'attribut ignorée** : le séparateur d'entrées change d'un attribut à l'autre
  (\`|\` pour \`labels\`, \`display\`, \`span\` ; \`,\` pour \`split\`, \`round\`, \`fields\` ; \`;\` pour
  \`compute\`). Une entrée mal séparée est ignorée sans un mot — seul \`dsfr-data-facets\` avertit
  (#731). Vérifier la grammaire dans la skill \`attributeGrammars\`, jamais de mémoire.
- **Virgule ou deux-points DANS une valeur** (libellé métier, heure « 10:00 ») : la paire est
  coupée en silence. Échapper en \`%2C\` / \`%3A\` (\`%7C\`, \`%25\`) — grammaire par attribut dans
  \`attributeGrammars\`.
- **Modalité vide ou \`null\`** : barre sans libellé, part de camembert « Série 3 », comptes
  décalés. \`empty-label\` la nomme, \`where="champ:isnotnull"\` l'écarte. Aucun avertissement.
- **CSS de la page qui écrase le \`:host\`** : une règle large (\`section > * { display: block }\`)
  casse la mise en page interne d'un composant, sans erreur ni trace.
- **Troncature** : plus muette (avertissement console, \`meta.truncated\`, volet Diagnostic,
  bandeau sur la carte) mais toujours INVISIBLE DANS LA PAGE. Repasser du mode export au mode
  adaptateur réapplique le plafond \`max-records\` de 1 000. Ouvrir le volet avant de publier
  un chiffre.
- **Compte juste, lignes fausses** (pagination par décalage, #1274, #1233) : un jeu de plus d'une
  page dont un sous-total, un cumul ou un historique varie d'un chargement à l'autre alors que
  le total reste bon. La source le corrige seule sur OpenDataSoft, Tabular et Grist (ordre total) ;
  si le volet Diagnostic affiche « pagination sans ordre garanti » ou « tri serveur instable »,
  l'API a refusé la clé de départage : poser un \`order-by\` sur une colonne unique, ou charger
  en une requête (\`fetch-mode="export"\`). Sur INSEE Melodi, qui n'a pas de tri, la source ne
  peut que le constater : « lignes revenues d'une page à l'autre » (#1279) — resserrer le
  \`where\`. En mode URL \`paginate\`, rien ne le détecte : le tri total est à écrire dans l'URL.
- **Tableau Grist paginé qui montre toujours les mêmes lignes** (#1279) :
  \`api-type="grist"\` avec \`server-side\` affichait la première page à toutes les pages —
  l'API ignore \`offset\`. Corrigé ; sur une instance servie en retard, retirer \`server-side\`.
- **Instance servie en retard** : un attribut inconnu de la version CHARGÉE est signalé (#727),
  mais une instance publique peut servir une version antérieure — \`curl …/dist/skills-meta.json\`
  donne sa \`libVersion\`.
Méthode d'évaluation (les quatre verdicts, le chronométrage, le rendu différé) :
\`docs/EVALUER-UNE-REPRODUCTION.md\`.

### 0 ter. \`getData()\` rend \`null\` (ou \`[]\`) alors que la source avait chargé
La source est en PANNE (#1272). Un script qui lit \`element.getData()\` ou
\`DsfrData.getDataCache(id)\` ne reçoit plus les lignes d'avant la panne : elles sont gardées, mais
marquées périmées. Lire \`element.getError()\` pour la cause, \`element.isStale()\` pour savoir si
des lignes restent, et \`element.getLastKnownData()\` (\`{ data, loadedAt, stale }\`) pour les
obtenir AVEC leur date — à n'afficher que datées (« Données du … · mise à jour impossible »).
Une requête, une jointure ou un normalize en aval sont dans le même état : ils relaient l'erreur
et ne recalculent rien tant que la source n'a pas rechargé.

### 0 bis. « … est en pagination serveur (server-side) et ne livre qu'une page »
Erreur de configuration d'une \`dsfr-data-query\` (#1242) : elle regroupe ou agrège côté client
(part, cumul, \`explode\`, agrégat sans \`group-by\`, source partagée, transformateur amont qui
change les colonnes) alors que sa source est en \`server-side\` et ne lui livre qu'une page. Avant,
elle affichait le chiffre de cette page, sans rien dire. Deux corrections, au choix :
- **retirer \`server-side\`** de la source : le jeu est chargé en entier, dans la limite de
  \`max-records\` (à relever si le jeu est plus long) ;
- si le jeu dépasse ce plafond, ou si un tableau paginé lit la même source : **donner à la requête
  sa propre source**, sans \`server-side\`, qui porte le regroupement délégable
  (\`group-by="region" aggregate="population:sum"\`), et garder sur la requête la part ou le cumul
  (\`aggregate="population__sum:share_percent"\`) — il se calcule alors sur les groupes.
En mode URL (\`paginate\`), aucun attribut ne charge le jeu entier : la requête calcule sur la page
reçue et le dit (avertissement console, réserve « regroupement calculé sur une seule page » au
volet Diagnostic).

### 1. Le graphique est vide / ne s'affiche pas
- **Vérifier \`transform\`** : l'API retourne souvent un objet enveloppe (\`{results: [...]}\`).
  Si \`transform\` n'est pas défini ou pointe au mauvais endroit, les données seront vides.
  Exemples : \`transform="results"\` (ODS v2.1), \`transform="data"\` (Tabular), \`transform="records"\` (ODS v1)
- **Vérifier les noms de champs** : \`label-field\` et \`value-field\` doivent correspondre
  exactement aux clés des objets JSON retournes (sensible a la casse).
- **Vérifier \`source\`** : l'attribut \`source="xxx"\` doit correspondre exactement a l'\`id="xxx"\`
  de la dsfr-data-source ou dsfr-data-query (sensible a la casse).

### 2. La carte ne s'affiche pas correctement
- **Codes departements** : utiliser des codes INSEE (string) : "01" a "95", "2A", "2B", "971" a "976".
  Attention au zero initial ("01" et non 1).
- **Utiliser code-field** (pas label-field) pour les cartes.
- **Patience** : les composants DSFR Chart map sont des Web Components Vue qui ecrasent
  certains attributs au montage. dsfr-data-chart applique un delai de 500ms pour re-injecter
  les valeurs. Le graphique peut mettre ~1s a apparaitre.

### 3. Limite de 100 resultats (API ODS)
L'API OpenDataSoft retourne maximum 100 enregistrements par requête.
dsfr-data-query en mode \`opendatasoft\` gere automatiquement la pagination (max 10 pages = 1000 resultats).
Au-dela de 100 lignes, sans \`order-by\`, les lignes arrivent triees sur les colonnes du jeu (#1274) : la source
pagine sur un ordre total pour n'en perdre aucune. Poser \`order-by\` pour un autre ordre.
Pour une dsfr-data-source brute, ajouter \`limit=100\` dans l'URL ou utiliser dsfr-data-query.

### 4. Nommage des champs agrégé
Apres une agrégation dans dsfr-data-query, les champs sont renommes :
\`"champ__fonction"\` (double underscore). Exemple : \`aggregate="population:sum"\` produit
le champ \`population__sum\`. Utiliser ce nom dans \`value-field\` et \`order-by\`.

### 5. Confusion syntaxe filtre generic vs ODSQL
- **Mode generic** (dsfr-data-query avec source) : \`where="champ:operateur:valeur"\` (ex: \`"prix:gt:100"\`)
- **Mode opendatasoft** (dsfr-data-query serveur) : \`where="prix > 100"\` (syntaxe SQL)
Ne pas melanger les deux !

### 6. Attributs HTML en kebab-case
Les attributs HTML sont en kebab-case : \`label-field\`, \`value-field\`, \`api-type\`, \`code-field\`, etc.
Ne pas utiliser camelCase dans le HTML (\`labelField\` ne fonctionnera pas).
En revanche, les proprietes JavaScript sont en camelCase (\`element.labelField\`).

### 8. La recherche ne filtre rien / cherche dans les mauvais champs
- Vérifier que \`fields\` liste les bons noms de champs (sensible a la casse)
- Vérifier que \`source\` pointe vers une source avec des données aplaties
  (si Grist : s'assurer que flatten="fields" est actif sur le normalize)
- Si \`fields\` est vide, la recherche porte sur TOUS les champs, y compris
  les champs techniques (id, SIRET...). Preciser les champs pour plus de precision.

### 9. Un display dans le gabarit d'un display rend des champs vides

Les composants \`dsfr-data-*\` places dans le \`<template>\` d'un \`dsfr-data-display\`
fonctionnent (voie native « un graphique par ligne »), **sauf un second display** : la passe de
substitution remplace aussi les \`{{…}}\` de son \`<template>\` interieur avec la ligne
exterieure, et un champ inconnu devient une chaine vide — sans erreur ni avertissement. Ecrire
le niveau exterieur en HTML statique et ne repeter qu'un niveau.

### 7. Facettes / datalist vides avec Grist ou ODS v1
Les APIs Grist, ODS v1, et Airtable wrappent les données sous \`records[].fields\`.
Les composants dsfr-data-facets, dsfr-data-list, dsfr-data-query et dsfr-data-kpi attendent des
clés de premier niveau.

**Solution** : ajouter \`flatten="fields"\` sur dsfr-data-normalize :
\`\`\`html
<dsfr-data-normalize id="clean" source="raw" flatten="fields" trim></dsfr-data-normalize>
\`\`\``,
  },

  dsfrDataContext: {
    id: 'dsfrDataContext',
    name: 'dsfr-data-context',
    description: 'Filtres transverses multi-sources (dashboard a filtre commun)',
    trigger: [
      'context',
      'contexte',
      'filtre commun',
      'filtre partage',
      'filtre transverse',
      'dashboard filtre',
      'multi-vues',
      'fan-out',
      'orchestration',
    ],
    content:
      `## <dsfr-data-context> - Filtres transverses multi-sources

Chef d'orchestre OPT-IN (#229, ADR-031) : tient les filtres communs d'un dashboard
multi-vues et les diffuse a N sources nommees. Ne fait aucun fetch HTTP, ne transforme
aucune donnee — il emet des commandes where (un whereKey stable par filtre, combinaison
en AND par le merge multi-emetteurs des sources ; jamais « le dernier gagne »).
Sans contexte, chaque source reste autonome (defaut inchange).

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| sources | String | \`""\` | oui | Ids des sources cibles, separes par des espaces |
| url-sync | Boolean | \`false\` | non | Serialisation URL des filtres (#231, opt-in) : lecture au chargement (pre-remplit les UI), ecriture replaceState, parametres voisins preserves |
| url-param-map | String | \`""\` | non | Renommage des parametres URL : \`"param:field \\| param2:field2"\` |

### Pattern

\`\`\`html
<select id="ui-categorie" multiple>...</select>

<dsfr-data-context sources="src-a src-b src-c">
  <dsfr-data-context-filter field="categorie" operator="in" ui="ui-categorie">
  </dsfr-data-context-filter>
</dsfr-data-context>
\`\`\`

Les enfants <dsfr-data-context-filter> declarent chacun UN filtre. La clause est
construite en colon (dialecte pivot) puis traduite au whereFormat de chaque adapter
(ODSQL pour OpenDataSoft). Le disconnect du contexte libere tous ses filtres.

### Un seul bus de diffusion (#678, ADR-104)

Tout composant qui filtre peut etre un filtre du contexte via \`context="id"\` :
<dsfr-data-context-filter context="ctx"> (place n'importe ou, plus seulement enfant),
<dsfr-data-facets context="ctx"> (un filtre par champ, select peuple + cascade sans option
en dur), <dsfr-data-search context="ctx"> (une RECHERCHE sur un champ, que chaque source
cible traduit — moteur de son API ou calcul dans le navigateur, ADR-159) et
<dsfr-data-map-layer refine-on-click="champ" context="ctx"> (filtre eq au clic sur la carte, #681). Le contexte
diffuse, porte l'URL (un parametre par champ, url-sync unique) et alimente context-tags.
Dans l'URL, les valeurs d'un filtre a plusieurs valeurs (\`in\`, facette) sont jointes par des
virgules (?region=IDF,PACA) ; une virgule DANS une valeur s'ecrit %2C, un pourcent %25 (soit
%252C et %2525 dans un lien ecrit a la main). url-sync ecrit cet echappement lui-meme, pour tous
les filtres du contexte. Un filtre a valeur unique (eq, contains, recherche, clic) lit son
parametre en entier.
Le contexte peut etre declare APRES ces composants dans la page : ils s'enregistrent a sa
connexion. whereKey stable indexe sur \`uid + champ\` (insertion tardive sans decalage).
` + reference('dsfr-data-context'),
  },

  dsfrDataContextFilter: {
    id: 'dsfrDataContextFilter',
    name: 'dsfr-data-context-filter',
    description: "Un filtre d'un dsfr-data-context (ecoute un element d'UI)",
    trigger: ['context-filter', 'filtre contexte', 'filtre ui', 'apply-to'],
    content:
      `## <dsfr-data-context-filter> - Un filtre du contexte

Enfant de <dsfr-data-context>. Ecoute les change/input de l'element d'UI reference
par \`ui\` (select, input, select multiple) et confie sa clause au contexte parent.
La valeur vide RETIRE le filtre. Les valeurs sont percent-encodees (#271).

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| field | String | \`""\` | oui | Colonne filtree |
| ui | String | \`""\` | oui | Id de l'element d'UI ecoute — DEUX ids (min max) pour between |
| operator | String | \`"eq"\` | non | eq, in, lt, gte, between (between -> gte + lt), contains (sous-chaine, #678), et dates (#230) : month-of, year-of, lt-day-after, last-n-days, current-year, current-month (bornes dynamiques recalculees a chaque diffusion) |
| apply-to | String | \`"*"\` | non | \`*\` = toutes les sources du contexte, ou liste d'ids cibles separes par des espaces |
| label | String | \`""\` | non | Libelle naturel pour l'affichage (tags #232) — defaut : field |
| default | String | \`""\` | non | Valeur initiale (#682), appliquee APRES l'URL (l'URL gagne) : \`today\`, \`first-of-month\`, \`first-of-year\` (resolus dans le fuseau local, adaptes au controle) ou un litteral ; pour between/in, valeurs separees par une virgule |
| context | String | \`""\` | non | Id du dsfr-data-context cible (#678) — permet de placer le filtre hors du contexte, meme declare avant lui. Vide = contexte parent le plus proche |
| year-start-month | Number | \`1\` | non | Mois de debut de l'annee pour \`year-of\` et \`current-year\` (#735) : 1 = annee civile, 9 = annee scolaire, 4 = exercice comptable britannique, 10 = saison. La clause reste une plage \`gte\` + \`lt\` : elle se delegue au serveur, aucun adaptateur n'est concerne. Le tag affiche « 2024-2025 ». Sans effet sur les autres opérateurs (console.warn) |

### Operateurs

- \`eq\` : egalite — \`in\` : multi-valeurs (select multiple, valeurs jointes par | ou ,)
- \`contains\` : sous-chaine (input texte) — #678. Jamais confie a un portail Opendatasoft, dont
  le \`like\` compare des mots (#1285) : la source cible le calcule dans le navigateur, sur les
  lignes chargees (sous \`max-records\`), et une cible \`server-side\` passe en erreur de
  configuration
- \`lt\` / \`gte\` : comparaisons — \`between\` : deux UI (min puis max) -> gte + lt
- Dates (#230) : \`month-of\` (input type=month -> plage du mois), \`year-of\` (plage annuelle),
  \`lt-day-after\` (inclusif jusqu'au jour choisi), \`last-n-days\` (N derniers jours, borne
  dynamique), \`current-year\` (checkbox -> annee en cours), \`current-month\` (checkbox -> mois
  en cours, #682). Plages [debut, fin) en ISO, recalculees a chaque diffusion — l'URL serialise
  l'intention (« 30 », « on »), pas les dates resolues.
- Valeur initiale (#682) : \`default="today"\` sur un \`lt-day-after\` filtre « jusqu'a aujourd'hui »
  sans script ; \`default="first-of-year,today"\` sur un \`between\` donne « depuis le 1er janvier ».
  Un parametre d'URL present prime toujours sur \`default\`.
- Troncature (#646) : \`year-of\` et \`month-of\` acceptent une date plus precise et la tronquent
  ("2026-09-09" -> annee 2026 / mois 2026-09) : un input type=date peut nourrir les deux (il n'existe
  pas de type=year). Une valeur qui reste inexploitable retire le filtre et l'annonce par un
  console.warn (une fois par filtre).
- Annee non civile (#735) : \`year-start-month="9"\` sur \`year-of\` ou \`current-year\` donne une
  plage septembre -> aout (annee scolaire) ; \`4\` l'exercice comptable, \`10\` une saison. Le
  desucrage reste \`gte\` + \`lt\`, donc la plage se DELEGUE au serveur comme n'importe quelle
  autre — c'est la difference avec la voie client. Une annee nue ("2024") nomme l'annee qui
  COMMENCE en 2024 ; une date ("2025-03-10") designe l'annee qui la CONTIENT. Tag « 2024-2025 ».
- Codes a ZERO DE TETE (#924) : un controle rend toujours du TEXTE, le filtre emet \`reg = "01"\`.
  Sur une colonne que le jeu publie en ENTIER, le portail compare en texte et ne trouve rien, la
  ou son \`refine\` trouvait — « — » a l'ecran, sans erreur. Les codes metropolitains (« 75 »)
  passent, ce qui cache le defaut ; seuls la Guadeloupe (01), la Martinique, la Guyane, La
  Reunion, Mayotte et les departements 01 a 09 sont muets. Des que les lignes rendues par une
  source montrent la colonne numerique, un console.warn le dit (une fois par colonne et par
  source). Sur une source dont les lignes ne portent pas la colonne (KPI agrege cote serveur,
  \`select="sum(...)"\`, filtre delegue au portail, #980), c'est le type DECLARE par le jeu
  Opendatasoft qui decide, lu une fois par jeu. Le geste : alimenter le filtre avec la valeur sans
  zero de tete, ou reserver ce filtre aux sources qui publient le code en texte avec \`apply-to\`.

\`\`\`html
<dsfr-data-context-filter field="date_rentree" label="Année scolaire" operator="year-of"
  year-start-month="9" ui="ui-annee"></dsfr-data-context-filter>
\`\`\`

  Cote CLIENT seul, une colonne d'annee scolaire se derive aussi sans nouvel attribut, avec
  \`compute\` sur dsfr-data-normalize (#671) — pratique pour un \`group-by\`, mais le
  transformateur est client : sur un gros jeu il faut tout rapatrier.

\`\`\`html
<dsfr-data-normalize source="src"
  compute="annee_scolaire = when month(d) >= 9 then concat(year(d),'-',year(d)+1) else concat(year(d)-1,'-',year(d))">
</dsfr-data-normalize>
\`\`\`
` + reference('dsfr-data-context-filter'),
  },

  dsfrDataContextTags: {
    id: 'dsfrDataContextTags',
    name: 'dsfr-data-context-tags',
    description: "Tags DSFR recapitulant les filtres actifs d'un contexte (supprimables)",
    trigger: ['context-tags', 'tags filtres', 'filtres actifs', 'recap filtres', 'retirer filtre'],
    content:
      `## <dsfr-data-context-tags> - Recap des filtres actifs

Affiche des tags DSFR supprimables : un tag par filtre actif du contexte observe
(libelle naturel + valeur). La croix reinitialise le filtre en VIDANT son UI —
meme chemin qu'un utilisateur qui efface le champ : sources, URL et tags se
mettent a jour ensemble. Tout type de filtre confondu (#678) : context-filter,
champs d'une facets context="…", terme d'une search context="…" (tag « Recherche : terme »).
Une facette multi-valeurs (in) donne UN tag par valeur, chacune retirable seule (#679).

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| for | String | \`""\` | oui | Id du dsfr-data-context observe |
| clear-all | Boolean | \`false\` | non | Bouton unique « Tout effacer » (#679) apres les tags : vide tous les filtres actifs en une fois (une seule URL, une seule notification), annonce en region live, absent sans filtre actif. Poser \`no-reset\` sur les facets de la page pour ne pas doubler leur bouton local |

### Pattern

\`\`\`html
<dsfr-data-context id="ctx" sources="src-a src-b" url-sync>
  <dsfr-data-context-filter field="categorie" label="Catégorie" operator="in" ui="ui-cat">
  </dsfr-data-context-filter>
</dsfr-data-context>
<dsfr-data-facets context="ctx" source="src-a" server-facets fields="region" no-reset></dsfr-data-facets>
<dsfr-data-context-tags for="ctx" clear-all></dsfr-data-context-tags>
\`\`\`
` + reference('dsfr-data-context-tags'),
  },

  dsfrDataContextValue: {
    id: 'dsfrDataContextValue',
    name: 'dsfr-data-context-value',
    description: "Valeur courante d'un filtre du contexte, dans un titre ou une phrase",
    trigger: [
      'context-value',
      'valeur du filtre',
      'titre dynamique',
      'resultats pour',
      'interpoler filtre',
      'libelle du filtre',
    ],
    content:
      `## <dsfr-data-context-value> - La valeur d'un filtre dans une phrase

context-tags LISTE les filtres actifs ; il ne s'insere pas dans un titre.
Ce composant rend la valeur courante d'un ou plusieurs filtres du contexte
comme du TEXTE, interpolee dans un gabarit : « Résultats pour {{departement}} ».
Il lit le meme contrat que les tags (#678) : context-filter, champs d'une
facets context="…", terme d'une search context="…", refine-on-click d'une couche.

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| for | String | \`""\` | oui | Id du dsfr-data-context observe. Le contexte peut etre declare APRES dans la page |
| field | String | \`""\` | non | Champ dont la valeur est rendue — raccourci de \`template="{{champ}}"\`. Ignore si \`template\` est pose |
| template | String | \`""\` | non | Gabarit texte : chaque \`{{champ}}\` est remplace par la valeur courante du filtre de ce champ. Plusieurs champs acceptes |
| fallback | String | \`""\` | non | Texte de repli rendu tant qu'un champ cite n'a AUCUNE valeur (« Résultats pour toute la France »). Vide = le composant ne rend rien |
| live | Boolean | \`false\` | non | Region live polie (\`aria-live="polite"\`, \`role="status"\`) : le titre annonce le changement de contenu aux lecteurs d'écran. A poser sur UN seul element de la page — plusieurs libelles qui parlent en meme temps sont un bruit |

### Pattern

\`\`\`html
<dsfr-data-context id="ctx" sources="src" url-sync>
  <dsfr-data-context-filter field="departement" operator="eq" ui="ui-dep">
  </dsfr-data-context-filter>
</dsfr-data-context>

<h2>
  <dsfr-data-context-value for="ctx" template="Résultats pour {{departement}}"
    fallback="Résultats pour toute la France" live></dsfr-data-context-value>
</h2>
\`\`\`

Regles :
- Un seul champ cite sans valeur suffit a basculer sur \`fallback\` — « Résultats pour  »
  serait pire qu'une phrase de repli.
- Le rendu est du texte : la valeur d'un filtre ne traverse jamais l'analyseur HTML.
- Pour LISTER les filtres et les retirer un a un, c'est context-tags ; ce composant
  ne sert qu'a l'ecrire dans une phrase.
` + reference('dsfr-data-context-value'),
  },

  dsfrDataRepeat: {
    id: 'dsfrDataRepeat',
    name: 'dsfr-data-repeat',
    description:
      'Repeter des instances vivantes : un graphique, un KPI ou un pipeline par ligne, avec identite par cle et imbrication',
    trigger: [
      'repeat',
      'repeter',
      'repetition',
      'boucle',
      'ng-repeat',
      'un graphique par ligne',
      'un graphique par question',
      'un kpi par ligne',
      'un kpi par service',
      'n graphiques',
      'composant par ligne',
      'instances',
      'key-field',
      'petits multiples',
      'small multiples',
      'attribut conditionnel',
      'data-if',
      'scopes',
      'scoper une source',
      'partitionner une source',
      'un id par ligne',
      'lazy',
      'chargement paresseux',
      'a l approche du viewport',
    ],
    content:
      `## <dsfr-data-repeat> - Repeter des instances vivantes : une ligne, un pipeline

Composant de STRUCTURE (ADR-135). Pour chaque ligne de \`source\`, le \`<template>\` enfant est
CLONE en DOM et ses placeholders resolus noeud par noeud — texte, attributs, et donc les
composants \`dsfr-data-*\` qu'il contient, rehausses avec leurs attributs deja interpoles.
C'est la voie native pour « un graphique par question », « un KPI par service ».

**Regle d'usage : \`dsfr-data-display\` quand la ligne est du CONTENU ; \`dsfr-data-repeat\`
quand la ligne est un PIPELINE.** \`display\` est une liste de resultats (region nommee, compteur
annonce, pagination, selection). \`repeat\` est transparent : aucun \`role\`, aucun
\`aria-live\`, aucun compteur, aucune pagination — la structure vient des titres du gabarit.

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | Id de la source (ou du transformateur) : une ligne = une instance du gabarit. Absent : erreur de configuration |
| key-field | String | \`""\` | non | Champ qui identifie une ligne entre deux emissions (chemin \`a.b\` accepte). Une cle qui subsiste garde ses noeuds et ses instances. Vide : le rang. Absent des lignes ou en double : erreur nommee, repli sur le rang |
| per-row | String | \`""\` | non | Lignes par rangee a partir de 768 px : diviseur de 12 (\`1 2 3 4 6 12\`) ou echelle \`"1 md:2 lg:3"\` (grille \`fr-grid-row\` avec gouttieres). Vide : un bloc par ligne. Sans \`cols\` |
| empty | String | \`""\` | non | Texte rendu quand la source emet zero ligne, dans un \`<p>\` SANS \`role="status"\` (la balise n'annonce rien). Vide : rien |
| scopes | String | \`""\` | non | Partitionne une ou plusieurs sources par champ et emet UN id par ligne repetee : \`source:champ:alias\`, entrees separees par \`\\|\`, alias facultatif (defaut : l'id de la source). Exige \`key-field\`. Lu par \`{{$scope.alias}}\` |
| lazy | Boolean | \`false\` | non | N'estampe les composants \`dsfr-data-*\` d'une ligne qu'a son approche du viewport (200 px). Les titres et textes du gabarit sont rendus d'emblee |

Variables du gabarit : \`{{$index}}\` (rang, 0-based), \`{{$key}}\` (valeur de \`key-field\`, ou le
rang), \`{{$uid}}\` (id DOM unique derive de la cle : sur pour \`id=\` et \`aria-labelledby\`),
\`{{$scope.alias}}\` (l'id scope de la ligne, avec \`scopes\`) — \`{{$scope}}\` quand une seule
entree est declaree.

### Pattern — un graphique par question

\`\`\`html
<!-- La table des questions (une ligne par question) et les scores (UNE requete) -->
<dsfr-data-source id="questions" api-type="opendatasoft" base-url="https://data.economie.gouv.fr"
  dataset-id="bfn-table-de-correspondance" fetch-mode="export" max-records="200"></dsfr-data-source>
<dsfr-data-source id="scores" api-type="opendatasoft" base-url="https://data.economie.gouv.fr"
  dataset-id="questions-reponses" fetch-mode="export" max-records="5000"></dsfr-data-source>

<dsfr-data-repeat source="questions" key-field="code_unifie" per-row="1 md:2">
  <template>
    <h3 id="{{$uid}}">{{libelle_unifie}}</h3>
    <dsfr-data-query id="q-{{code_unifie}}" source="scores" where="code_unifie:eq:{{code_unifie}}"
      group-by="annee" aggregate="score:sum" order-by="annee:asc"></dsfr-data-query>
    <dsfr-data-chart source="q-{{code_unifie}}" type="{{type_graphique}}"
      label-field="annee" value-field="score__sum" name="{{libelle_unifie}}"
      data-if-horizontal="est_long"></dsfr-data-chart>
  </template>
</dsfr-data-repeat>
\`\`\`

### Pattern — le meme, avec \`scopes\` : aucune query dans le gabarit

\`scopes\` partitionne la source scopee UNE fois (une passe, une \`Map\`) et emet un id par
ligne, la ou N \`dsfr-data-query\` refiltraient chacune la source entiere. Le gabarit n'a plus
d'id a fabriquer, et le volet Diagnostic sait d'ou vient \`q-001\`.

\`\`\`html
<dsfr-data-repeat source="questions" key-field="code_unifie" per-row="1 md:2"
  scopes="scores:code_unifie:q" lazy>
  <template>
    <h3 id="{{$uid}}">{{libelle_unifie}}</h3>
    <dsfr-data-chart source="{{$scope.q}}" type="{{type_graphique}}"
      label-field="annee" value-field="score" name="{{libelle_unifie}}"></dsfr-data-chart>
  </template>
</dsfr-data-repeat>
\`\`\`

Mesure sur 119 lignes : le refiltre d'une re-emission de la source scopee passe de 13,8 ms
(119 queries) a **2,3 ms** (une partition), et les ecouteurs \`document\` de 2,03 a **1,03 par
ligne**. Avec \`lazy\`, 4 graphiques dessines sur 119 au chargement au lieu de 119.

- **Une cle sans lignes emet un TABLEAU VIDE**, jamais rien : la ligne existe, son graphique
  est vide, pas absent.
- **Les etats sont relayes** : \`loading\`, \`error\` et \`idle\` (\`require-where\`) de la
  source scopee portent sur chaque id scope — la ligne affiche le bon message.
- **La re-emission de la source scopee re-partitionne sans toucher aux lignes** : les instances
  sont les memes objets (0 recreee sur 119, mesure).
- **Purge** : un id scope disparait du cache avec sa ligne et a la deconnexion du repeteur.
- **Erreurs nommees** : nombre de termes, terme vide, alias en double, source introuvable,
  champ absent des lignes — rien de silencieux.
- \`lazy\` ne reserve pas de hauteur a votre place : donner au gabarit (ou a
  \`.dsfr-data-repeat__row\`) la hauteur qu'il aura une fois rendu, sinon les 119 conteneurs
  tiennent dans le viewport et s'estampent d'un coup.

### Ce que repeat promet (et que display ne promet pas)

- **Identite par cle.** A une nouvelle emission de \`source\`, une ligne dont la cle subsiste
  garde ses noeuds : les instances ne sont ni deconnectees ni recreees, leurs attributs sont
  mis a jour en place ; les cles disparues sont retirees, les nouvelles inserees a leur rang,
  l'ordre du DOM suit les donnees. Mesure : 119 graphiques re-emis en ~110 ms sans un canvas
  detruit (display : ~4,7 s, tout recree).
- **Imbrication.** Un \`<template>\` interieur n'est pas parcouru : un \`dsfr-data-display\`
  ou un second \`dsfr-data-repeat\` dans le gabarit rend SES propres placeholders.
- **Attribut booleen conditionnel.** \`data-if-databox="champ"\` pose \`databox\` quand
  \`champ\` est vrai (ni null, undefined, « », [] ni false) et le retire sinon ;
  \`data-unless-champ\` inverse. L'attribut de convention est retire du DOM.
- **Transparence.** \`grep role=\` sur le rendu = 0. C'est l'auteur qui structure (titres) et
  qui annonce (\`empty\` n'a pas de \`role="status"\`).

### Grammaire du gabarit : la meme, deux differences de sortie

Meme moteur que \`display\` et \`map-popup\` (\`{{chemin[:format[:arg]][|défaut]}}\`,
\`{{#if}}\`, \`{{#unless}}\`, \`{{#each}}\`), aucune syntaxe nouvelle. Parce que le rendu est
par noeuds :
- \`{{{brut}}}\` n'a pas de sens sur un noeud texte : rendu comme \`{{brut}}\` (texte, echappe),
  avec un avertissement une fois par gabarit. Pour injecter du HTML, c'est \`display\`.
- Un bloc \`{{#if}}…{{/if}}\` doit tenir dans UN noeud texte ou UNE valeur d'attribut
  (\`class="{{#if x}}actif{{/if}}"\` marche). Ouvert avant un element et ferme apres
  (« englober deux \`<p>\` »), il ne peut pas etre un bloc : **erreur de configuration**, et le
  contenu est rendu quelle que soit la condition. Choisir un sous-arbre entier viendra avec la
  conditionnelle structurelle (lot 3) ; d'ici la, un element par branche.

### Limites (vraies, dites d'avance)

- Pas de delegation serveur derriere un id scope : une source lue par N queries reste calculee
  dans le navigateur (regle #765) — la charger EN ENTIER (\`fetch-mode="export"\`,
  \`max-records\` au volume reel). Ni \`facets\` ni \`search\` ne se repetent.
- Le bus est plat : deux repeteurs qui fabriquent le meme id (\`q-001\`) se marchent dessus,
  comme deux auteurs qui ecriraient le meme id. Prefixer par repeteur.
- Une query par ligne coute N filtres et N renegociations a chaque inscription (#900) :
  preferer \`scopes\`, qui partitionne la source UNE fois. La query par ligne reste la voie
  quand la ligne a besoin d'un regroupement ou d'un agregat propre.
- \`scopes\` ne delegue rien au serveur non plus : c'est la meme regle #765, la partition est
  faite dans le navigateur sur une source chargee en entier.
- Ne pas poser \`display:block\` sur la balise depuis la page : les lignes sont des \`<div>\`
  enfants directs, la grille \`per-row\` porte ses classes DSFR.
` + reference('dsfr-data-repeat'),
  },

  dsfrDataJoin: {
    id: 'dsfrDataJoin',
    name: 'dsfr-data-join',
    description: "Jointure multi-sources autour d'une clé pivot",
    trigger: [
      'join',
      'jointure',
      'croiser',
      'fusionner',
      'enrichir',
      'merge',
      'left join',
      'inner join',
      'multi-source',
      'combiner',
    ],
    content:
      `## <dsfr-data-join> - Jointure multi-sources

Composant invisible qui joint deux sources de données sur une ou plusieurs clés pivot.
Ne fait aucun fetch HTTP — c'est un pur transformateur de données.
Il attend que les deux sources aient emis leurs données avant de calculer la jointure.
Si une source se recharge, le join est recalcule automatiquement.

### Position dans le pipeline
\`\`\`
dsfr-data-source (A)  ──────┐
                             ├──► dsfr-data-join ──► dsfr-data-query ──► dsfr-data-chart
dsfr-data-source (B)  ──────┘
\`\`\`

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique. Sans cet attribut, dsfr-data-join ne se monte pas (log \`console.error\` + attribut \`data-dsfr-config-error\` sur l'element). |
| left | String | "" | oui | ID de la source gauche (source principale) |
| right | String | "" | oui | ID de la source droite |
| on | String | "" | oui | Clé(s) de jointure (voir formats ci-dessous) |
| type | String | "left" | non | Type de jointure : inner, left, right, full |
| prefix-left | String | "" | non | Prefixe pour les champs gauche en cas de collision |
| prefix-right | String | "right_" | non | Prefixe pour les champs droite en cas de collision |

### Format de l'attribut \`on\`
- Clé commune : \`on="code_dept"\`
- Clé differente gauche/droite : \`on="dept_code=code"\`
- Multi-clé : \`on="annee,code_region"\`

### Types de jointure
- **inner** : seuls les enregistrements presents dans les deux sources
- **left** : tous les enregistrements de la source gauche, champs droite a null si absent
- **right** : tous les enregistrements de la source droite, champs gauche a null si absent
- **full** : union de tous les enregistrements, null pour les champs manquants

### Gestion des collisions
Si un champ existe dans les deux sources avec le même nom :
- Le \`prefix-right\` est applique au champ droit (défaut : \`right_\`)
- Le \`prefix-left\` est applique au champ gauche si défini
- La clé de jointure n'est jamais dupliquee

### Exemple 1 : enrichir un dataset population avec des budgets
\`\`\`html
<dsfr-data-source id="pop" api-type="opendatasoft"
  dataset-id="population-dept" base-url="https://data.economie.gouv.fr">
</dsfr-data-source>
<dsfr-data-source id="budget" api-type="tabular"
  resource="abc123-budget-dept">
</dsfr-data-source>
<dsfr-data-join id="enriched"
  left="pop" right="budget"
  on="code_dept" type="left"
  prefix-right="budget_">
</dsfr-data-join>
<dsfr-data-chart source="enriched" type="bar"
  label-field="nom_dept" value-field="budget_montant">
</dsfr-data-chart>
\`\`\`

### Exemple 2 : jointure avec transformation aval
\`\`\`html
<dsfr-data-join id="joined" left="src1" right="src2" on="code_region" type="inner">
</dsfr-data-join>
<dsfr-data-query id="q" source="joined"
  aggregate="population:sum:total,budget:sum:total_budget"
  group-by="nom_region" order-by="total:desc">
</dsfr-data-query>
<dsfr-data-chart source="q" type="horizontalBar"
  label-field="nom_region" value-field="total">
</dsfr-data-chart>
\`\`\`

### Exemple 3 : clés de nommage different
\`\`\`html
<!-- La source gauche a "dept_code", la droite a "code" -->
<dsfr-data-join id="merged"
  left="src-a" right="src-b"
  on="dept_code=code" type="inner">
</dsfr-data-join>
\`\`\`

### Pattern : ratio entre DEUX sources (agréger, joindre, diviser)
Le ratio de \`dsfr-data-kpi\` (\`value="a / b"\`) s'évalue sur l'UNIQUE source du KPI : \`source\` est
un scalaire. Un indicateur « par habitant » — donc toute comparaison entre territoires de tailles
différentes — croise deux jeux. Le motif qui marche aujourd'hui, à trois balises : **agréger avant
de joindre**. On ne joint pas 333 611 équipements à une table de population ; un \`group-by\` par
territoire ramène chaque source à UNE LIGNE PAR TERRITOIRE, la jointure les rapproche, et le ratio
mono-source s'applique à la ligne jointe.
\`\`\`html
<!-- 1. Agréger CHAQUE source par territoire -->
<dsfr-data-query id="equip-par-commune" source="equipements"
  group-by="code_insee" aggregate="code_insee:count:nb_equipements"></dsfr-data-query>
<dsfr-data-query id="pop-par-commune" source="communes"
  group-by="com_code" aggregate="population:sum:habitants"></dsfr-data-query>

<!-- 2. Rapprocher les deux agrégats sur la clé de maille commune -->
<dsfr-data-join id="par-commune" type="inner"
  left="equip-par-commune" right="pop-par-commune" on="code_insee=com_code"></dsfr-data-join>

<!-- 3. Le ratio mono-source s'applique à la ligne jointe -->
<dsfr-data-kpi source="par-commune" value="nb_equipements:sum / habitants:sum"
  format="decimal" decimals="3" label="Équipements par habitant"></dsfr-data-kpi>
\`\`\`
Pour un CLASSEMENT plutôt qu'un chiffre, intercaler un \`dsfr-data-normalize\` après la jointure :
\`compute="pour_mille = round(nb_equipements / habitants * 1000, 1)"\`, puis brancher un podium ou
un chart sur la colonne calculée.

**Limite à énoncer à l'utilisateur** : ce motif exige une CLÉ DE MAILLE COMMUNE aux deux sources —
même niveau territorial et même codage de la clé. Mailles différentes (adresse contre département) :
ramener d'abord la source fine à la maille grossière par \`group-by\`. Codages différents (code INSEE
contre nom, \`01\` contre \`1\`) : normaliser la clé avec \`dsfr-data-normalize\` AVANT la jointure.
**Le cas dangereux n'est pas la jointure vide, c'est la jointure PRESQUE pleine** : même nom de
colonne ne veut pas dire même graphie. Une source en \`1\`…\`9\`, l'autre en \`01\`…\`09\` : 98 lignes
sur 101 s'apparient, neuf départements tombent, et le ratio reste plausible (−1,5 % mesuré). La
jointure le signale (avertissement console citant les clés orphelines, alerte du volet Diagnostic
dès que les clés ne diffèrent qu'à la graphie près) — le lire avant de publier un chiffre. Si une
seule des deux sources connaît le territoire, le ratio n'est pas exprimable.

### Jointure-filtre : garder les lignes égales à une valeur calculée par l'API
Aucun opérateur de \`where\` ne sait dire « la dernière année publiée ». La voie : une source d'UNE
ligne qui fait calculer la valeur par le serveur, puis une jointure \`inner\` qui ne garde que les lignes
égales. Rien n'est écrit en dur : la page suit le jeu quand un nouveau millésime paraît.
\`\`\`html
<dsfr-data-source id="derniere" api-type="opendatasoft" base-url="…" dataset-id="clubs_dep"
  select="max(year(annee)) as an"></dsfr-data-source>
<dsfr-data-source id="toutes" api-type="opendatasoft" base-url="…" dataset-id="clubs_dep"
  select="year(annee) as an, dep, n_actifs"></dsfr-data-source>
<dsfr-data-join id="dernier-millesime" left="toutes" right="derniere" on="an" type="inner"></dsfr-data-join>
\`\`\`
Contre une source d'une ligne, écarter les autres lignes est le but : ni avertissement console ni alerte
au volet Diagnostic, qui la nomme « jointure-filtre ». Un écart de graphie (\`2024\` face à \`"2024 "\`)
reste signalé.

### Comparaison des clés : en chaîne, sans trim ni complétion
Les clés sont converties en chaîne avant comparaison — le type ne compte pas, la forme oui :
- \`201\` (nombre) et \`"201"\` (chaîne) **se joignent** ;
- \`"0201"\` et \`"201"\` **ne se joignent pas** (zéro initial) ; \`" 201"\` et \`"201"\` non plus (espace) ;
- \`null\` et \`""\` valent tous deux la clé vide et se joignent entre eux.
Harmoniser en amont : \`numeric="code"\` sur les deux sources pour un code numérique à zéro
initial, \`normalize trim\` pour les espaces, \`where="cle:isnotnull"\` pour écarter les lignes sans clé.

### Taux d'appariement (volet Diagnostic)
En \`left\`, le nombre de lignes ne change pas : une jointure qui n'apparie que 22 % des lignes
paraît saine. Le composant publie \`leftMatched / leftTotal\` et \`rightMatched / rightTotal\` dans sa
meta (\`getJoinStats()\`) ; le volet Diagnostic affiche « 237 / 1 065 lignes gauche appariées (22 %) »
et alerte sous 50 %. Pas d'attribut : ouvrir le volet quand les valeurs droites restent vides.

### Notes
- Le join est recalcule automatiquement quand l'une des sources emet de nouvelles données
- Relations 1-N : si plusieurs enregistrements droite matchent une clé gauche, autant de lignes sont generees
- Le composant emet \`dsfr-data-loading\` tant qu'une source n'a pas encore repondu
- Le composant emet \`dsfr-data-error\` si l'une des sources est en erreur` +
      reference('dsfr-data-join'),
  },
  dsfrDataConcat: {
    id: 'dsfrDataConcat',
    name: 'dsfr-data-concat',
    description: 'Empile les lignes de plusieurs sources de même schéma (union)',
    trigger: [
      'concat',
      'empiler',
      'union',
      'concatener',
      'concaténer',
      'plusieurs series',
      'plusieurs séries',
      'plusieurs annees',
      'plusieurs années',
      'meme schema',
      'même schéma',
    ],
    content:
      `## <dsfr-data-concat> - Empiler des sources de même schéma

L'opération inverse de \`dsfr-data-join\` : le join juxtapose des COLONNES (même clé, deux
tables), concat met des LIGNES bout à bout (mêmes colonnes, plusieurs tables). Cas type : une
source par millésime, par région ou par série, à rassembler dans un seul graphique.

\`\`\`html
<dsfr-data-source id="v2023" api-type="opendatasoft" base-url="…" dataset-id="ventes-2023"></dsfr-data-source>
<dsfr-data-source id="v2024" api-type="opendatasoft" base-url="…" dataset-id="ventes-2024"></dsfr-data-source>

<dsfr-data-concat id="ventes" sources="v2023, v2024"
  origin-field="millesime" origin-labels="v2023:2023 | v2024:2024">
</dsfr-data-concat>

<!-- Format long : une courbe par millésime, sans pivot ni jointure -->
<dsfr-data-chart source="ventes" type="line"
  label-field="mois" value-field="montant" series-field="millesime">
</dsfr-data-chart>
\`\`\`

### Règles
- **\`sources\`** : ids séparés par des virgules, au moins deux, dans l'ordre d'empilement.
  Émission quand TOUTES ont répondu.
- **\`origin-field\`** (facultatif) : colonne ajoutée à chaque ligne, qui dit de quelle source elle
  vient — l'id, ou le libellé d'\`origin-labels\` (\`"id:libellé | id2:libellé2"\`). C'est ce qui
  remplace les empilements par pivots et jointures : le résultat se branche tel quel sur
  \`series-field\`. Un nom de colonne déjà présent dans les données est refusé.
- **Schéma divergent = erreur de configuration** nommant, par source, les colonnes en trop et en
  moins, et RIEN n'est émis. Aligner en amont (\`dsfr-data-normalize rename\`, \`select\` de la
  source). Une source vide n'impose rien.
- **Aucune commande n'est relayée** (page, where, tri) : on ne saurait à quelle source l'adresser.
  Filtrer ou regrouper DERRIÈRE un concat se fait côté client (une \`dsfr-data-query\` aval ne
  délègue pas) ; pour filtrer côté serveur, poser le filtre sur CHAQUE source.
- Meta : \`total\` invalidé ; si UNE source est tronquée (\`max-records\`), le résultat est marqué
  tronqué au volet Diagnostic.
- Pas de \`type="union"\` sur \`dsfr-data-join\` : c'est ce composant.` +
      reference('dsfr-data-concat'),
  },

  dsfrDataUnpivot: {
    id: 'dsfrDataUnpivot',
    name: 'dsfr-data-unpivot',
    description: 'Bascule un tableau "wide" (temps dans les noms de colonnes) en "long/tidy"',
    trigger: [
      'unpivot',
      'depivot',
      'melt',
      'wide',
      'tableur',
      'colonnes en lignes',
      'transposer',
      'format large',
      'une colonne par mois',
    ],
    content:
      `## <dsfr-data-unpivot> - Bascule "wide" → "tidy"

Composant invisible, pur transformateur (aucun fetch HTTP), frère de dsfr-data-query / dsfr-data-join.

Un tableau "wide" encode une dimension (souvent le temps) dans les NOMS de colonnes
(\`c2023_01\`, \`c2023_02\`, …). Le pipeline dsfr-data suppose un format "tidy" :
une observation par ligne. dsfr-data-unpivot bascule les colonnes en lignes.
C'est l'inverse exact d'un pivot. La valeur est laissée brute — le typage est délégué
à dsfr-data-normalize (\`numeric-auto\`) en aval.

### Position dans le pipeline
\`\`\`
dsfr-data-source (wide) ──► dsfr-data-unpivot ──► dsfr-data-normalize ──► dsfr-data-query ──► dsfr-data-chart
\`\`\`

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique de la sortie. |
| source | String | "" | oui | ID de la source amont à déplier. |
| id-cols | String | "" | non | Colonnes conservées telles quelles sur chaque ligne (virgule-séparées). Ex: \`"Indicateurs, Sous_theme"\`. |
| value-cols | String | "" | non | Liste explicite des colonnes à déplier (virgule-séparée). Exclusif avec value-cols-pattern. Alias inline \`col:Libellé\` : \`"gazole_prix:Gazole, sp95_prix:SP95"\` émet « Gazole » / « SP95 » dans var-name (un \`:\` littéral s'échappe en \`%3A\`). |
| value-cols-pattern | String | "" | non | Motif des colonnes à déplier avec placeholders \`{TOKEN}\`. Ex: \`"c{YYYY}_{MM}"\`. |
| var-name | String | "variable" | non | Nom de la nouvelle colonne "variable" (clé dépliée). Ex: \`"mois"\`. |
| var-format | String | "" | non | Reformatage de la clé via les tokens du motif. Ex: \`"{YYYY}-{MM}"\` → \`2023-01\`. |
| value-name | String | "value" | non | Nom de la nouvelle colonne "valeur". Ex: \`"valeur"\`. |
| drop-empty | Boolean | false | non | Ne pas émettre de ligne quand la cellule dépliée est vide/null. |

### Tokens de motif (value-cols-pattern)
Largeur fixe : \`YYYY\` (4 chiffres), \`YY\`/\`MM\`/\`DD\`/\`HH\` (2 chiffres), \`Q\` (1 chiffre).
Tout autre \`{nom}\` matche un segment générique. Le motif est ancré (début à fin du nom de colonne).

### Exemple : tableur électromobilité wide → courbe temporelle
\`\`\`html
<dsfr-data-source id="grist_wide" api-type="grist"
  base-url="https://grist.numerique.gouv.fr" doc-id="..." table="Plan_Elec">
</dsfr-data-source>
<dsfr-data-unpivot id="tidy" source="grist_wide"
  id-cols="Indicateurs, Sous_theme"
  value-cols-pattern="c{YYYY}_{MM}"
  var-name="mois" var-format="{YYYY}-{MM}"
  value-name="valeur">
</dsfr-data-unpivot>
<dsfr-data-normalize id="prep" source="tidy" numeric-auto></dsfr-data-normalize>
<dsfr-data-chart source="prep" type="line"
  label-field="mois" value-field="valeur">
</dsfr-data-chart>
\`\`\`

### Notes
- Un nouveau mois (nouvelle colonne \`c2026_05\`) est déplié automatiquement, sans changer la config.
- Plusieurs id-cols sont portées sur chaque ligne émise.
- Recalcule automatiquement quand la source amont émet de nouvelles données.` +
      reference('dsfr-data-unpivot'),
  },

  dsfrDataPivot: {
    id: 'dsfrDataPivot',
    name: 'dsfr-data-pivot',
    description:
      'Replie un tableau "long" en "wide" (tableau croisé) : une colonne par valeur distincte d\'un champ',
    trigger: [
      'pivot',
      'tableau croisé',
      'tableau croise',
      'crosstab',
      'cross-tab',
      'lignes en colonnes',
      'une colonne par année',
      'une colonne par annee',
      'une colonne par valeur',
      'long vers wide',
      'écart entre deux séries',
      'ecart entre deux series',
      'différence entre deux années',
      'difference entre deux annees',
      'comparer deux années',
    ],
    content:
      `## <dsfr-data-pivot> - Repli "long" → "wide" (tableau croisé)

Composant invisible, pur transformateur (aucun fetch HTTP), symétrique exact de
dsfr-data-unpivot. Un jeu "long" porte une observation par ligne
(\`commune | annee | montant\`) ; le pivot en fait un tableau croisé : une ligne par
valeur de \`row\`, une colonne par valeur distincte de \`column\`, et dans chaque cellule
l'agrégat des valeurs de \`value\`.

### Position dans le pipeline
\`\`\`
dsfr-data-source (long) ──► [dsfr-data-query : filtre / facette] ──► dsfr-data-pivot ──► dsfr-data-list
                                                                              └──► dsfr-data-normalize (compute) ──► chart / kpi
\`\`\`

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| id | String | - | oui | Identifiant unique de la sortie. |
| source | String | "" | oui | ID de la source amont (format long). |
| row | String | "" | oui | Champs formant l'identité de ligne, virgule-séparés. Ex: \`"commune"\`, \`"etab, dep"\`. |
| column | String | "" | oui | Champ dont chaque valeur distincte devient une colonne. Ex: \`"annee"\`. |
| value | String | "" | oui | Champ dont les valeurs remplissent les cellules. Ex: \`"montant"\`. |
| aggregate | String | "sum" | non | Réduction quand plusieurs lignes tombent dans la même cellule : \`sum\`, \`count\`, \`avg\`, \`min\`, \`max\`, \`first\`, \`last\` (grammaire commune du pipeline). |
| column-order | String | "" | non | Ordre des colonnes générées : vide = ordre d'apparition, \`asc\` / \`desc\` (tri numérique si toutes les valeurs le sont). |
| column-format | String | "" | non | Gabarit des noms de colonnes, \`{value}\` = valeur brute. Ex: \`"annee_{value}"\` → \`annee_2023\` (identifiant sûr pour \`compute\`). |
| labels | String | "" | non | Libellés par valeur brute : \`"2022:Année 2022 \\| 2023:Année 2023"\` (prime sur column-format ; \`:\` et \`\\|\` littéraux échappés en \`%3A\` / \`%7C\`). |
| max-columns | Number | 50 | non | Plafond de colonnes générées. Au-delà : erreur de configuration explicite, pas un tableau. |

### Règles
- **Cellule sans observation = \`null\`**, jamais 0 (#301). \`sum\`/\`avg\` sans valeur numérique → \`null\` aussi.
- Toutes les lignes émises portent **toutes** les colonnes générées (schéma uniforme).
- Le **schéma de sortie dépend des données** : une nouvelle valeur de \`column\` dans la source
  crée une nouvelle colonne sans changer le HTML. Un \`dsfr-data-list\` sans \`columns\` (ou avec
  \`columns-auto\`) suit ce schéma ; un \`dsfr-data-chart\` en \`value-fields\` doit nommer les colonnes
  qu'il attend (utiliser \`column-format\` pour des noms prévisibles).
- Les lignes dont le champ \`column\` est vide/null sont ignorées (comptées dans la trace).
- Une valeur de \`column\` qui porte le nom d'un champ de \`row\` est une erreur (collision) :
  poser \`column-format\`.
- Plus de \`max-columns\` valeurs distinctes (50 par défaut) → \`data-dsfr-config-error\` : un pivot
  sur un identifiant (10 000 valeurs) est une erreur de page. Filtrer en amont ou changer de champ.
- La trace du volet Diagnostic (#604) affiche le nombre de colonnes générées et de cellules vides.

### Exemple 1 : tableau croisé dont les colonnes suivent une facette (#640)
\`\`\`html
<dsfr-data-source id="tarifs" api-type="tabular" resource="…"></dsfr-data-source>
<!-- la facette filtre les services ; les colonnes de la grille suivent la sélection -->
<dsfr-data-facets id="svc" source="tarifs" fields="service"></dsfr-data-facets>
<dsfr-data-pivot id="large" source="svc"
  row="etab, dep" column="service" value="tarif" aggregate="first">
</dsfr-data-pivot>
<dsfr-data-list source="large"
  columns="etab:Établissement, dep:Département" columns-auto
  sort="etab:asc" export="csv">
</dsfr-data-list>
\`\`\`

### Exemple 2 : écart entre deux séries (pivot puis compute)
\`\`\`html
<dsfr-data-source id="long" data='[
  {"commune":"Lyon","annee":2022,"montant":10},
  {"commune":"Lyon","annee":2023,"montant":12},
  {"commune":"Nice","annee":2022,"montant":7},
  {"commune":"Nice","annee":2023,"montant":9}
]'></dsfr-data-source>
<dsfr-data-pivot id="wide" source="long"
  row="commune" column="annee" value="montant" column-format="annee_{value}">
</dsfr-data-pivot>
<dsfr-data-normalize id="ecart" source="wide"
  compute="ecart = annee_2023 - annee_2022">
</dsfr-data-normalize>
<dsfr-data-chart source="ecart" type="bar" label-field="commune" value-field="ecart:Écart 2023 − 2022">
</dsfr-data-chart>
\`\`\`

### Pièges
- Sans \`column-format\`, les colonnes s'appellent \`2022\`, \`2023\` : un \`compute\` lit alors
  un nombre, pas un champ. Toujours \`column-format="annee_{value}"\` avant un calcul.
- \`aggregate\` par défaut = \`sum\` : pour des tarifs ou des libellés (une valeur par cellule),
  préférer \`first\`.
- Ne pas pivoter pour alimenter un graphique multi-séries : \`dsfr-data-chart series-field\`
  consomme le format long directement. Le pivot sert au **tableau croisé** et au **calcul
  entre colonnes**.` + reference('dsfr-data-pivot'),
  },

  dsfrDataPodium: {
    id: 'dsfrDataPodium',
    name: 'dsfr-data-podium',
    description: 'Classement visuel (top N) avec rang, barres proportionnelles et couleurs',
    trigger: [
      'podium',
      'classement',
      'ranking',
      'top',
      'palmares',
      'top 5',
      'top 10',
      'leaderboard',
    ],
    content:
      `## <dsfr-data-podium> - Classement visuel

Affiche un podium (top N) avec rang numerote, label, sous-titre, barre de progression proportionnelle et valeur formatee.
Se connecte au pipeline dsfr-data-source / dsfr-data-query via l'attribut \`source\`.

### Attributs
| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| source | String | \`""\` | oui | ID de la dsfr-data-source ou dsfr-data-query |
| label-field | String | \`""\` | oui | Chemin vers le champ label (supporte dot notation) |
| value-field | String | \`""\` | oui | Chemin vers le champ valeur numérique |
| subtitle | String | \`""\` | non | Texte fixe affiche sous chaque label |
| subtitle-field | String | \`""\` | non | Chemin vers un champ pour le sous-titre (prioritaire sur subtitle) |
| value-unit | String | \`""\` | non | Unité affichée après la valeur, séparée par une espace insécable comme subtitle-unit (ex: "hab.", "€", "%") |
| format | String | \`""\` | non | Format de la valeur, vocabulaire du KPI : nombre, pourcentage, euro, decimal, compact. Absent : entier arrondi à l'unité (rendu historique) |
| decimals | Number | - | non | Décimales de la valeur (0 à 20). Seul, vaut format="nombre" : \`decimals="2"\` distingue 9,98 de 10,41 |
| subtitle-format | String | \`""\` | non | Format du sous-titre lu dans subtitle-field : nombre, pourcentage, euro, decimal, compact, date. Absent : valeur brute |
| subtitle-decimals | Number | - | non | Décimales du sous-titre formaté. Seul, vaut subtitle-format="nombre" |
| subtitle-unit | String | \`""\` | non | Unité accolée au sous-titre lu dans subtitle-field (ex: "aides") |
| selected-palette | String | \`"sequentialDescending"\` | non | Palette de couleurs : sequentialDescending, sequentialAscending, categorical, neutral |
| max-items | Number | \`5\` | non | Nombre maximum d'items affiches |
| no-sort | Boolean | \`false\` | non | Desactive le tri automatique (desc par valeur) |
| bar-max | Number | - | non | Valeur max forcee pour les barres (ex: 100 pour des pourcentages) |

### Comportement
- **Tri automatique** : les items sont tries par valeur decroissante (sauf si \`no-sort\` est present)
- **Barres proportionnelles** : largeur relative au max des valeurs (ou \`bar-max\` si défini)
- **Couleurs** : chaque item recoit une couleur de la palette choisie (bordure gauche + barre)
- **Accessibilité** : \`<ol>\` semantique avec aria-label descriptif du classement complet
- **Format** : par défaut la valeur est un entier arrondi à l'unité — deux taux proches (9,98 et 10,41)
  s'affichent alors tous deux « 10 », ce que le composant signale en console. Poser \`decimals\` (ou
  \`format\`) dès que les valeurs ne sont pas des entiers. Le sous-titre lu dans \`subtitle-field\` est
  brut par défaut : \`subtitle-format="nombre" subtitle-unit="aides"\` rend « 5 164 aides ».
  Les décimales ne passent jamais par le format (\`euro:2\` est refusé) : même règle que le KPI.

### Exemples
\`\`\`html
<!-- Top 5 des regions par population -->
<dsfr-data-source id="src" api-type="opendatasoft"
  dataset-id="regions" base-url="https://data.gouv.fr">
</dsfr-data-source>
<dsfr-data-podium source="src"
  label-field="nom"
  value-field="population"
  subtitle="Region"
  value-unit="hab."
  selected-palette="sequentialDescending"
  max-items="5">
</dsfr-data-podium>

<!-- Podium avec données transformees par query -->
<dsfr-data-query id="top-villes" source="src"
  group-by="ville" aggregate="montant:sum:total"
  order-by="total:desc">
</dsfr-data-query>
<dsfr-data-podium source="top-villes"
  label-field="ville"
  value-field="total"
  value-unit="€"
  max-items="10"
  selected-palette="categorical">
</dsfr-data-podium>

<!-- Podium avec sous-titres dynamiques -->
<dsfr-data-podium source="data"
  label-field="nom"
  value-field="score"
  subtitle-field="catégorie"
  bar-max="100"
  max-items="3">
</dsfr-data-podium>

<!-- Taux proches : décimales sur la valeur, sous-titre chiffré avec son unité -->
<dsfr-data-podium source="data"
  label-field="departement"
  value-field="taux" decimals="2" value-unit="%"
  subtitle-field="nb" subtitle-format="nombre" subtitle-unit="aides"
  max-items="3">
</dsfr-data-podium>

<!-- Podium sans tri (ordre de la source) -->
<dsfr-data-podium source="data"
  label-field="etape"
  value-field="progression"
  value-unit="%"
  bar-max="100"
  no-sort>
</dsfr-data-podium>
\`\`\`` + reference('dsfr-data-podium'),
  },

  dsfrDataBeacon: {
    id: 'dsfrDataBeacon',
    name: 'dsfr-data-beacon',
    description: 'Cible telemetrie declarative (opt-in visible et retirable dans le HTML)',
    trigger: [
      'beacon',
      'telemetrie',
      'télémétrie',
      'tracking',
      'statistiques usage',
      'collecte',
      'suivi usage',
    ],
    content:
      `## <dsfr-data-beacon> - Cible telemetrie declarative (#345)

Pendant declaratif de \`proxy-url\` cote telemetrie. Par defaut le beacon d'usage
est **desactive**. Cet element rend la collecte VISIBLE et RETIRABLE dans le HTML
(au lieu d'un \`window.*\` opaque) : un integrateur voit qu'une telemetrie part,
et vers ou, et peut la retirer.

La presence d'un \`<dsfr-data-beacon url="...">\` avec un \`url\` non vide :
- fournit l'URL de collecte (prioritaire sur \`window.DSFR_DATA_BEACON_URL\` puis
  sur l'URL bakee au build) ;
- vaut **opt-in** (equivaut a \`window.DSFR_DATA_BEACON = true\`).

\`window.DSFR_DATA_BEACON = false\` reste un kill switch qui neutralise meme un
element present. L'element est invisible et n'emet aucun beacon lui-meme : il est
consulte en lookup paresseux au moment de l'envoi, donc son ordre dans le DOM ne
compte pas (peut etre place apres les composants).

### Attributs

| Attribut | Type | Défaut | Requis | Description |
|----------|------|--------|--------|-------------|
| url | String | \`""\` | non | Domaine de collecte du beacon. Présence avec valeur non vide = opt-in + cible. Vide = no-op. |

### Pattern

\`\`\`html
<!-- Telemetrie vers un collecteur souverain, visible et retirable -->
<dsfr-data-beacon url="https://collecte.ministere.fr"></dsfr-data-beacon>

<dsfr-data-chart ...></dsfr-data-chart>
<dsfr-data-kpi ...></dsfr-data-kpi>
\`\`\`
` + reference('dsfr-data-beacon'),
  },

  // ---------------------------------------------------------------------------
  // Grammaires d'attributs et voies natives (#657)
  // ---------------------------------------------------------------------------

  attributeGrammars: {
    id: 'attributeGrammars',
    name: 'Grammaires d’attributs et voies natives',
    description:
      'Par attribut, la grammaire exacte et la voie native a essayer AVANT d’ecrire un script : split, round, format compact, decimales et unite d’un KPI, format date, compteur de resultats, facettes radio/select/cascade, annee en cours, cles de jointure, valeurs nulles, colonne calculee et recodage (compute, when), fond de carte neutre ou administratif, nom de serie, treemap, un graphique par ligne (composants dans un gabarit de display)',
    trigger: [
      'grammaire',
      'voie native',
      'colonnes',
      'par ligne',
      'responsive',
      'mobile',
      'per-row',
      'span',
      'decouper',
      'separateur',
      'multivalu',
      'split',
      'arrondir',
      'arrondi',
      'decimales',
      'compact',
      'abrege',
      'unite',
      'date de mise a jour',
      'derniere mise a jour',
      'nombre de resultats',
      'compteur de resultats',
      'total serveur',
      'choix unique',
      'bouton radio',
      'boutons radio',
      'liste deroulante',
      'cascade',
      'facettes dependantes',
      'annee en cours',
      'annee courante',
      'cle de jointure',
      'cles de jointure',
      'zero initial',
      'non renseigne',
      'valeurs nulles',
      'valeur nulle',
      'is not null',
      'isnotnull',
      'colonne calculee',
      'compute',
      'when',
      'recoder',
      'tranche',
      'fond neutre',
      'fond gris',
      'niveaux de gris',
      'fond de carte',
      'fond administratif',
      'nom de serie',
      'nom de la serie',
      'treemap',
      'un graphique par ligne',
      'un graphique par',
      'un kpi par ligne',
      'n graphiques',
      'repeter',
      'repetition',
      'boucle',
      'ng-repeat',
      'par question',
      'composant par ligne',
    ],
    content: `## Grammaires d’attributs et voies natives

Douze demandes sur cinquante-quatre d’un banc d’essai ont fini en script ou en
composant custom alors qu’un attribut existant faisait le travail — presque toujours
faute d’avoir lu la grammaire exacte de l’attribut ou essaye un mode existant.
Cette fiche rappelle, par besoin, la grammaire et la voie native. La regle :
**chercher l’attribut avant d’ecrire du JavaScript**.

### Decouper une colonne multivaluee (split, separateur)

\`dsfr-data-normalize split\` : entrees separees par **virgule**, et dans chaque
entree le **premier \`:\`** separe le champ du separateur. Le separateur peut donc
etre n’importe quel caractere, y compris \`|\`, \`;\` ou \`/\` :

\`\`\`html
<!-- "risques" contient "inondation|seisme|feu" -> tableau de 3 valeurs -->
<dsfr-data-normalize id="clean" source="raw" split="risques:|, tags:;"></dsfr-data-normalize>
<dsfr-data-facets id="f" source="clean" fields="risques"></dsfr-data-facets>
\`\`\`

- Sans separateur (\`split="tags"\`), c’est la virgule.
- Chaque element est trime, les vides sont ecartes ; une chaine vide donne \`[]\`.
- Le decoupage s’applique **apres** \`replace\` (un « N/A » remplace par vide donne \`[]\`)
  et **avant** \`numeric\` / \`compute\`.
- \`dsfr-data-facets\` traite le tableau comme un champ multi-valeurs : une entree
  de facette par element, et une ligne matche des qu’un de ses elements est choisi.

### Arrondir un nombre (round, decimales)

\`dsfr-data-normalize round\` existe : \`"champ"\` arrondit a l’entier, \`"champ:2"\` a
2 decimales. Entrees separees par virgule :

\`\`\`html
<dsfr-data-normalize id="clean" source="raw" numeric="taux, montant" round="taux:2, montant"></dsfr-data-normalize>
\`\`\`

- \`round\` n’agit que sur des **nombres** : convertir d’abord avec \`numeric\` (ou
  \`numeric-auto\`) si le champ arrive en chaine.
- Il cible le **nom d’origine** du champ (\`rename\` s’applique apres).
- Inutile pour un KPI : \`dsfr-data-kpi format\` arrondit lui-meme a l’affichage.

### Abreger un grand nombre : format compact (14,8 M)

\`dsfr-data-kpi format="compact"\` existe : 14 785 684 -> « 14,8 M », 6 676 -> « 6,7 k »
(notation compacte fr-FR, 1 decimale max). Les six formats : \`nombre\` (defaut),
\`pourcentage\`, \`euro\`, \`decimal\`, \`compact\`, \`date\`.

\`\`\`html
<dsfr-data-kpi source="stats" value="population:sum" format="compact" label="Habitants"></dsfr-data-kpi>
<dsfr-data-kpi source="budget" value="montant:sum" format="compact" unit="€" label="Budget"></dsfr-data-kpi>
\`\`\`

### Decimales et unite d'un KPI (decimals, unit)

- \`decimals="3"\` fixe les decimales affichees : \`format="euro" decimals="3"\` -> « 1,749 € ».
  Ne PAS ecrire \`format="euro:3"\` (refuse, erreur de configuration).
- \`unit="€"\` accole une unite apres la valeur (espace insecable) : \`format="compact" unit="€"\`
  -> « 44,9 Md € ». Inutile avec \`euro\` et \`pourcentage\`, qui portent deja leur symbole.

\`\`\`html
<dsfr-data-kpi source="carburants" value="gazole_prix:avg" format="euro" decimals="3" label="Gazole"></dsfr-data-kpi>
\`\`\`

### Afficher une date (format date, min/max sur dates ISO)

\`format="date"\` rend une chaine ISO en JJ/MM/AAAA ; \`min\`/\`max\` acceptent une colonne de
dates ISO (la plus ancienne / la plus recente), \`first\`/\`last\` la chaine brute :

\`\`\`html
<dsfr-data-kpi source="carburants" value="maj:max" format="date" label="Derniere mise a jour"></dsfr-data-kpi>
\`\`\`

### Compteur de resultats et total serveur (count, server-search)

- \`dsfr-data-search count\` affiche « N resultats » sous le champ. Avec
  \`server-search\`, N est le **total serveur** (meta \`total\` de la source), pas la
  taille de la page recue.
- \`dsfr-data-list\` et \`dsfr-data-display\` affichent aussi « N resultats » avec le
  total serveur des que la source amont est en pagination serveur
  (\`dsfr-data-source server-side page-size="50"\`).

\`\`\`html
<dsfr-data-source id="src" api-type="opendatasoft" base-url="..." dataset-id="..." server-side page-size="50"></dsfr-data-source>
<dsfr-data-search id="q" source="src" server-search count></dsfr-data-search>
<dsfr-data-list source="q" columns="nom, ville"></dsfr-data-list>
\`\`\`

Pas de compteur a coder : ni \`document.querySelectorAll\`, ni ecoute manuelle
de \`dsfr-data-source-loaded\`.

### Facettes : choix unique, boutons radio, liste deroulante (display)

\`dsfr-data-facets display="champ:mode | champ2:mode"\` (entrees separees par \`|\`).
Les modes et ce qu’ils rendent :

| Mode | Rendu | Selection |
|------|-------|-----------|
| \`checkbox\` (defaut) | cases a cocher en ligne | multiple (OU intra-facette) |
| \`select\` | \`<select class="fr-select">\` natif, en ligne | **unique** |
| \`radio\` | **dropdown** repliable contenant des boutons radio + recherche | unique |
| \`radio-inline\` | boutons radio **visibles en ligne** (fieldset DSFR), option « Tous » en tete | unique |
| \`multiselect\` | dropdown repliable avec cases a cocher + « tout selectionner » | multiple |

Donc : « un choix unique visible directement » = \`champ:select\` (liste deroulante) ou
\`champ:radio-inline\` (boutons radio en ligne, « Tous » pour retirer le choix). \`radio\`
n’est pas une rangee de boutons radio en ligne mais un menu deroulant ; c’est documente,
pas un bug — il sera renomme \`radio-dropdown\` dans une version majeure. Une facette en
\`select\`, \`radio\` ou \`radio-inline\` est exclusive d’office, sans \`disjunctive\`.

### Facettes en cascade (server-facets)

Avec \`server-facets\` (adapters OpenDataSoft et Grist), les valeurs et compteurs de
chaque facette sont recalcules **cote serveur en tenant compte des selections des
autres facettes** : choisir une region reduit la liste des departements, avec les
bons compteurs. C’est la cascade native. Sans \`fields\`, le composant decouvre au
premier cycle les facettes declarees par le jeu (ODS : champs annotes « facet » des
metadonnees, avec leur libelle ; Grist : colonnes Choice / ChoiceList) et les affiche
toutes, cascade comprise (#680). \`fields\` reste le moyen d’en choisir un sous-ensemble
ou d’imposer l’ordre.

Une facette ODS de type **date** sert ses valeurs par annee (« 2022 ») ; le filtre emis
est alors un intervalle \`champ >= date'2022-01-01' AND champ < date'2023-01-01'\`, jamais
l’egalite \`champ = "2022"\` (refusee par ODS, #676). Rien a configurer : le type vient de
la decouverte, meme avec \`fields\` explicite.

\`\`\`html
<dsfr-data-source id="src" api-type="opendatasoft" base-url="..." dataset-id="..." server-side page-size="50"></dsfr-data-source>
<dsfr-data-facets id="f" source="src" server-facets fields="region, departement"
  display="region:select | departement:select"></dsfr-data-facets>

<!-- Toutes les facettes declarees par le jeu, sans les nommer -->
<dsfr-data-facets id="f2" source="src" server-facets></dsfr-data-facets>
\`\`\`

En mode local (sans \`server-facets\`), les compteurs se recalculent aussi selon
les autres selections — sur les donnees deja chargees. Sur Tabular ou generique,
\`static-values\` fournit les listes (sans compteurs).

### Filtrer sur l’annee en cours (current-year)

\`dsfr-data-context-filter operator="current-year"\` produit la plage
\`[1er janvier, 1er janvier suivant)\` de l’annee courante, recalculee a chaque
emission — sans \`new Date()\` dans la page. L’UI associee est une case a cocher :
cochee = filtre actif, decochee = filtre retire.

\`\`\`html
<input type="checkbox" id="cette-annee" checked>
<label for="cette-annee">Année en cours</label>
<dsfr-data-context sources="src">
  <dsfr-data-context-filter field="date_debut" operator="current-year" ui="cette-annee"></dsfr-data-context-filter>
</dsfr-data-context>
\`\`\`

Meme famille : \`current-month\` (case a cocher -> mois en cours, #682), \`year-of\` (annee
choisie dans un select), \`month-of\`, \`last-n-days\`, \`lt-day-after\` (borne haute inclusive).

### Filtrer jusqu’a aujourd’hui sans script (default="today")

\`default\` (#682) pre-remplit le controle d'UI au montage, APRES l'URL (un parametre d'URL
present gagne toujours), puis emet par le chemin normal : tags et URL suivent. Mots-cles
\`today\`, \`first-of-month\`, \`first-of-year\` (date calendaire locale, adaptee au controle :
input type=month -> AAAA-MM, \`year-of\` -> AAAA) ou un litteral.

\`\`\`html
<input type="date" id="jusqu-au">
<dsfr-data-context sources="src" url-sync>
  <dsfr-data-context-filter field="date_debut" operator="lt-day-after" ui="jusqu-au" default="today"></dsfr-data-context-filter>
</dsfr-data-context>
\`\`\`

### Cles de jointure : comparaison en chaine (join on)

\`dsfr-data-join on="cle"\` (ou \`on="cle_gauche=cle_droite"\`, multi-cle par virgule)
compare les cles **converties en chaine, sans trim ni completion** :

- \`201\` (nombre) et \`"201"\` (chaine) **se joignent** ;
- \`"0201"\` et \`"201"\` **ne se joignent pas** (zero initial) ;
- \`" 201"\` et \`"201"\` ne se joignent pas (espace) : passer par \`normalize trim\` en amont ;
- \`null\` et \`""\` valent tous deux la cle vide et se joignent **entre eux** —
  filtrer les lignes sans cle (\`where="cle:isnotnull"\`) avant de joindre.

Pour harmoniser un code numerique a zero initial des deux cotes, \`numeric="code"\`
sur les deux sources (\`"0201"\` -> \`201\`) suffit — sauf codes non numeriques
(\`2A\`, \`2B\`), a traiter avec \`replace-fields\`.

### Valeurs nulles, non renseignees : isnull / isnotnull

Deux dialectes selon l’endroit :

- \`dsfr-data-query where="champ:isnotnull"\` (syntaxe colon, sans valeur) ; inverse \`champ:isnull\`.
- \`dsfr-data-source where\` parle le dialecte du provider : ODSQL \`champ is not null\`
  sur OpenDataSoft ; sur Tabular, la syntaxe colon (\`champ:isnotnull\`) est traduite.

Un groupe « (vide) » dans un graphique vient presque toujours de lignes a valeur
nulle : filtrer avec \`isnotnull\` plutot que de post-traiter les donnees.
Pour **remplacer** la valeur nulle par un libelle plutot que l'exclure :
\`dsfr-data-normalize compute="type = coalesce(type, 'Non renseigné')"\`.

### Colonne derivee, recodage par ligne : compute (when / then / else, fonctions)

\`dsfr-data-normalize compute\` : \`"cible = expression; cible2 = expression2"\`, par ligne,
en dernier. Arithmetique, concatenation, fonctions en liste blanche (\`year month day
round abs floor ceil sqrt lower upper trim len left substr concat replace coalesce
is_null is_empty join contains element_at array_min array_max\`) et conditions \`when COND then EXPR … else EXPR\` (\`else\` obligatoire ;
comparaisons \`= != < <= > >=\`, \`and or not\`). Meme egalite lache que \`where\` : la
condition \`when dept = 75\` garde les memes lignes que \`where="dept:eq:75"\`.

\`\`\`html
<dsfr-data-normalize id="calc" source="raw" numeric="montant"
  compute="tranche = when montant >= 1000000 then 'Grand' when montant >= 100000 then 'Moyen' else 'Petit';
           annee = year(date_notification); solde = actif - passif">
</dsfr-data-normalize>
\`\`\`

Pas de script pour « une colonne annee », « une tranche selon un seuil », « un solde »,
« null → Non renseigné » : c'est \`compute\`. Une fonction hors liste ou un \`when\` sans
\`else\` est une erreur de configuration visible (console + \`data-dsfr-config-error\`).
Les agregats (somme, distinct, part) restent dans \`dsfr-data-query\` / \`dsfr-data-kpi\` ;
l'affichage conditionnel d'un fragment, dans les templates (\`{{#if}}\`).

### Fond de carte neutre, grise, niveaux de gris

Il n’existe **pas** de « plan IGN clair » en raster libre : les presets sont
\`ign-plan\`, \`ign-ortho\`, \`ign-cadastre\`, \`osm-fr\`, \`osm-standard\`, \`opentopomap\`
(les fonds CARTO Positron/Dark exigent desormais une cle API et sont retires).
\`dsfr-data-map\` rend en **light DOM** : un filtre CSS de la page sur le calque des
tuiles suffit pour un fond neutre, sans changer de fournisseur.

\`\`\`html
<style>
  dsfr-data-map .leaflet-tile-pane { filter: grayscale(1) opacity(0.65); }
</style>
<dsfr-data-map center="46.6,2.3" zoom="6" tiles="ign-plan">...</dsfr-data-map>
\`\`\`

### Fond administratif (contours) sans tuiles

Pour des contours de regions/departements en habillage, ne pas chercher un fond
raster : un **GeoJSON simplifie statique** (fichier hebergé avec la page) charge par
une source avec \`transform="features"\`, rendu en couche \`geoshape\` **\`no-interactive\`**
(pas de clic, tooltip ni popup, et sans effet sur le cadrage automatique) :

\`\`\`html
<dsfr-data-source id="contours" url="/geo/departements-simplifies.geojson" transform="features"></dsfr-data-source>
<dsfr-data-map center="46.6,2.3" zoom="6">
  <dsfr-data-map-layer source="contours" type="geoshape" no-interactive
    color="#666" fill-opacity="0.05"></dsfr-data-map-layer>
  <dsfr-data-map-layer source="points" type="marker" lat-field="lat" lon-field="lon"></dsfr-data-map-layer>
</dsfr-data-map>
\`\`\`

Chaque \`Feature\` porte sa \`geometry\`, detectee automatiquement (pas de \`geo-field\`
a poser). Les proprietes sont sous \`properties.*\`.

### Nom de serie dans un graphique (name)

\`dsfr-data-chart name="Effectif"\` : une **chaine simple** suffit partout (graphiques
et cartes). Pour les graphiques, le composant l’enveloppe lui-meme dans le tableau
JSON attendu par DSFR Chart (\`["Effectif"]\`) ; un tableau JSON explicite
(\`name='["2023", "2024"]'\`) reste possible pour nommer plusieurs series.
Sans \`name\`, les series prennent l’alias inline \`champ:Libellé\` de \`value-field(s)\`
(\`value-field="Panier_moyen:Panier moyen"\` → légende « Panier moyen »), sinon le nom
des champs, ou les valeurs de \`series-field\`. Même grammaire sur \`value-cols\` de
\`dsfr-data-unpivot\` pour renommer les variables dépliées à la source.

### Treemap : la voie native est le barres horizontales

DSFR Chart n’a **pas** de treemap (ni sunburst). Pour une repartition par
categorie, le substitut conforme est le graphique en barres horizontales, trie :

\`\`\`html
<dsfr-data-query id="rep" source="src" group-by="categorie" aggregate="montant:sum" order-by="montant__sum:desc"></dsfr-data-query>
<dsfr-data-chart source="rep" type="bar" horizontal label-field="categorie" value-field="montant__sum"></dsfr-data-chart>
\`\`\`

Ne pas importer une bibliotheque tierce pour un treemap dans une page DSFR.

### Colonnage : per-row (nombre par ligne) et span (largeur sur 12)

Deux attributs, deux grandeurs (#790) — ne pas les confondre :
- \`per-row\` = **nombre** d'elements par ligne (1, 2, 3, 4, 6, 12 : les diviseurs de 12), sur
  \`dsfr-data-display\`, \`dsfr-data-kpi-group\` et \`dsfr-data-facets\` ;
- \`span\` = **largeur** sur la grille de 12, sur \`dsfr-data-facets\` (\`"6"\` ou
  \`"annee:3 | type:6"\`) et sur un \`dsfr-data-kpi\` dans un groupe.
\`cols\` / \`col\` sont les anciens noms, toujours acceptes — mais \`cols\` est une largeur sur les
facettes et un nombre ailleurs : ne plus les generer.

**Echelle responsive, mobile-first** (#789), termes separes par des espaces, sur \`per-row\` et
\`span\` seulement :
\`\`\`html
<dsfr-data-kpi-group per-row="2 md:4">…</dsfr-data-kpi-group>     <!-- 2 × 2 sur telephone, 4 a partir de 768 px -->
<dsfr-data-display source="d" per-row="1 sm:2 lg:3">…</dsfr-data-display>
<dsfr-data-facets source="d" span="annee:12 md:3 | type:12 md:6"></dsfr-data-facets>
\`\`\`
- Premier terme nu : sous le premier point de rupture ; puis \`bp:valeur\` a partir de \`sm\` (576 px),
  \`md\` (768), \`lg\` (992), \`xl\` (1248).
- Une valeur **nue** garde le sens historique : pleine largeur sous 768 px, la valeur a partir de \`md\`.
- Separateurs : \`|\` entre facettes, espace entre points de rupture. Point de rupture inconnu
  (\`xxl\`) ou valeur hors grille : erreur de configuration nommee.
- Sur un \`dsfr-data-kpi\`, \`span\` reste une largeur unique (pas d'echelle par enfant).
- Meme grammaire sur la **largeur des encarts** de carte, en longueurs CSS :
  \`<dsfr-data-map-inset width="50% md:20%">\` (deux encarts par ligne sur telephone, cinq en bureau).
  Une regle de page \`dsfr-data-map-inset { width: … }\` prime toujours.

### Un graphique par ligne : repeter des composants (display + query par ligne)

Le besoin « N graphiques depuis N lignes » (un \`ng-repeat\` autour d'un \`<ods-chart>\` sur
Opendatasoft) n'a besoin ni de script ni de composant custom : **le gabarit d'un
\`dsfr-data-display\` peut contenir des composants \`dsfr-data-*\`**, rehausses comme le reste de
la page. Le scope de chaque instance est une \`dsfr-data-query\` par ligne dont l'\`id\` et le
\`where\` sont interpoles, sur une source chargee une fois ; le type se lit dans un champ.

\`\`\`html
<dsfr-data-display source="questions">
  <template>
    <h4>{{libelle}}</h4>
    <dsfr-data-query id="q-{{code}}" source="scores" where="code:eq:{{code}}"></dsfr-data-query>
    <dsfr-data-chart source="q-{{code}}" type="{{type_graphique}}"
      label-field="annee" value-field="score" name="{{libelle}}"></dsfr-data-chart>
  </template>
</dsfr-data-display>
\`\`\`

- \`type="{{champ}}"\` attend un type DSFR Chart (\`bar\`, \`line\`, \`pie\`…) : recoder avant avec
  \`dsfr-data-normalize compute="type_graphique = when presentation = 'Courbe' then 'line' else 'bar'"\`.
- La source scopee (\`scores\`) doit etre **chargee en entier** (\`fetch-mode="export"\`,
  \`max-records\` releve) : les N \`where\` sont calcules dans le navigateur, jamais delegues.
- Mesure en 0.30.0 : 119 lignes × (query + graphique) en 410 ms, refiltre des 119 en 29 ms.
- Limites : pas de display dans un display (les \`{{…}}\` interieurs sont consommes par la ligne
  exterieure) ; une emission de la source *repetee* detruit et recree toutes les instances
  (≈ 640 ms pour 119) ; pas de \`facets\` ni \`search\` sur un id scope (pas d'adaptateur
  derriere) ; un attribut booleen (\`horizontal\`) ne se conditionne pas — deux elements sous
  \`{{#if}}\` / \`{{#unless}}\`. Detail dans la reference \`dsfr-data-display\`.
- Corrige en 0.31.0 : l'ancienne instance ne purge plus le cache de l'id que la nouvelle
  reutilise (#893), et le gabarit est recapture quand le bundle est charge dans le \`<head>\`
  (#894).
- **Quand la ligne est un pipeline** (identite des instances entre deux emissions, imbrication,
  attribut booleen conditionnel, aucun compteur ni region), c'est \`dsfr-data-repeat\` :
  meme gabarit, meme grammaire, rendu par clonage DOM — reference \`dsfr-data-repeat\`.
  Regle : \`display\` quand la ligne est du contenu, \`repeat\` quand la ligne est un pipeline.

### Regle generale

Avant tout script : (1) lire la grammaire de l’attribut dans la reference du
composant (\`get_skill(id, "reference")\`), (2) essayer le mode existant
(\`display\`, \`format\`, \`operator\`, \`transform\`), (3) seulement ensuite envisager
du JavaScript. Une virgule ou un \`:\` mal place est la premiere cause de « ca ne
marche pas ».`,
  },

  // ---------------------------------------------------------------------------
  // Mise en page : grille DSFR, espacements, gabarits editoriaux (#784)
  // ---------------------------------------------------------------------------

  dsfrLayout: {
    id: 'dsfrLayout',
    name: 'Mise en page DSFR',
    description:
      "Grille 12 colonnes, points de rupture, alignements, espacements et classes utilitaires du DSFR pour composer la page complete d'un tableau de bord",
    trigger: [
      'grille',
      'grid',
      'colonnage',
      'mise en page',
      'layout',
      'gabarit',
      'maquette',
      'template',
      'edito',
      'aligne',
      'centrer',
      'hauteur',
      'espacement',
      'marge externe',
      'gouttiere',
      'responsive',
      'mobile',
      'breakpoint',
      'point de rupture',
      'deux colonnes',
      'trois colonnes',
      'cote a cote',
      'encadre',
      'utilitaire',
      'dsfr-utils',
      'fr-grid-row',
      'fr-col',
      'fr-container',
      'tableau de bord',
      'dashboard',
    ],
    content: `## Mise en page DSFR d'un tableau de bord

Les autres fiches disent quoi mettre dans la page (source, transformation, graphique) et
\`pagePatterns\` dit **quel gabarit** choisir selon la question que pose la page.
Celle-ci dit **où le poser** : la grille 12 colonnes du DSFR, ses points de rupture, ses
gouttières, ses espacements, et les classes utilitaires qui permettent de fabriquer un
encadré quand aucun composant DSFR ne correspond.

Un tableau de bord n'est pas une suite de graphiques empilés : c'est une page éditoriale
(un titre, un chapô, des sections, des indicateurs, des visualisations, des sources) qui
doit rester lisible de 320 px à 1440 px. Tout ce qui suit est vérifié sur DSFR 1.14.

### La structure obligatoire : container → row → col

Trois niveaux, jamais deux, jamais quatre :

\`\`\`html
<div class="fr-container">                         <!-- marges externes + largeur max -->
  <div class="fr-grid-row fr-grid-row--gutters">   <!-- une ligne -->
    <div class="fr-col-12 fr-col-md-6">            <!-- une cellule -->
      <dsfr-data-chart ...></dsfr-data-chart>      <!-- le contenu -->
    </div>
  </div>
</div>
\`\`\`

La cellule \`fr-col-*\` est **obligatoire** entre la ligne et le contenu. Les gouttières sont
posées par la règle \`.fr-grid-row--gutters > [class^=fr-col-]\` : un \`<dsfr-data-chart>\`
placé en enfant direct de \`fr-grid-row\` ne reçoit aucun padding, et la marge négative de la
ligne (\`-0.5rem\`) déborde alors de chaque côté.

\`fr-container--fluid\` remplace \`fr-container\` quand la page doit occuper toute la largeur
(une carte pleine page, un bandeau de couleur). Il supprime les marges externes et la
largeur maximale.

### Points de rupture et largeurs

| Mise en page | Largeur écran | Gouttière | \`fr-container\` |
|---|---|---|---|
| XS | 0 à 575 px | 16 px | marges 16 px |
| SM | 576 à 767 px | 16 px | marges 16 px |
| MD | 768 à 991 px | 16 px | marges 16 px |
| LG | 992 à 1247 px | 24 px | marges 24 px |
| XL | 1248 px et plus | 24 px | marges 24 px, largeur max 1248 px |

Les classes de colonne : \`fr-col-N\` (N sur 12), \`fr-col-{sm,md,lg,xl}-N\` à partir du point
de rupture, \`fr-col\` sans chiffre (partage à parts égales l'espace restant).

Le DSFR est **mobile first** : \`fr-col-12 fr-col-md-6\` veut dire « pleine largeur, puis
moitié à partir de 768 px ». Toujours écrire la valeur mobile en premier, sinon le bloc
reste à sa largeur de bureau sur téléphone.

Largeurs conseillées pour un tableau de bord :

| Contenu | Cellule |
|---|---|
| Rangée de 4 indicateurs | \`fr-col-12 fr-col-sm-6 fr-col-lg-3\` |
| Deux graphiques côte à côte | \`fr-col-12 fr-col-md-6\` |
| Graphique + commentaire éditorial | \`fr-col-12 fr-col-lg-8\` puis \`fr-col-12 fr-col-lg-4\` |
| Tableau (\`dsfr-data-list\`) | \`fr-col-12\` — les colonnes d'un tableau ne se réduisent pas |
| Carte Leaflet | \`fr-col-12\` ou \`fr-col-12 fr-col-lg-8\` |
| Corps de texte | 8 colonnes maximum (recommandation DSFR) |

### Gouttières et marges externes

Quatre combinaisons, et rien d'autre à écrire :

| Besoin | Classes |
|---|---|
| Marges externes, pas de gouttière (défaut) | \`fr-container\` + \`fr-grid-row\` |
| Marges externes et gouttières | \`fr-container\` + \`fr-grid-row fr-grid-row--gutters\` |
| Pleine largeur, pas de gouttière | \`fr-container--fluid\` + \`fr-grid-row\` |
| Pleine largeur avec gouttières | \`fr-container--fluid\` + \`fr-grid-row fr-grid-row--gutters\` |

Sur un tableau de bord, \`fr-grid-row--gutters\` est le défaut souhaitable : sans lui, deux
graphiques voisins se touchent. \`fr-grid-row--no-gutters\` annule les gouttières sur une
ligne précise ; les variantes \`fr-grid-row-{sm,md,lg,xl}--gutters\` ne les activent qu'à
partir d'un point de rupture.

### Alignement vertical et horizontal

Les cellules d'une même ligne **ont déjà la même hauteur** : \`fr-grid-row\` est un conteneur
flex et ses cellules s'étirent par défaut. Une carte courte et une carte longue posées côte
à côte se terminent à la même hauteur sans rien ajouter.

| Modificateur sur \`fr-grid-row\` | Effet |
|---|---|
| \`--top\` \`--middle\` \`--bottom\` | alignement vertical des cellules |
| \`--left\` \`--center\` \`--right\` | répartition horizontale quand la ligne ne fait pas 12 colonnes |

Et par cellule : \`fr-col--top\`, \`fr-col--middle\`, \`fr-col--bottom\`.

Poser \`fr-grid-row--middle\` **annule l'étirement** : chaque cellule reprend la hauteur de
son contenu et les blocs cessent de s'aligner en bas. Ne l'utiliser que pour centrer un
contenu court en face d'un contenu long (un intitulé en face d'un graphique), jamais sur
une rangée de cartes ou d'indicateurs.

\`--center\` sert quand la ligne ne remplit pas les 12 colonnes : une seule visualisation en
\`fr-col-lg-8\` dans une ligne \`fr-grid-row--center\` est centrée au lieu d'être collée à
gauche.

### Décalages

\`fr-col-offset-N\` laisse N colonnes vides à gauche du bloc, \`fr-col-offset-N--right\` à
droite, et les points de rupture s'appliquent comme aux colonnes
(\`fr-col-offset-1 fr-col-offset-md-3\`). Un chapô lisible se pose ainsi :

\`\`\`html
<div class="fr-grid-row">
  <div class="fr-col-12 fr-col-lg-8 fr-col-offset-lg-2">
    <p class="fr-text--lead">Ce que cette page montre, en deux phrases.</p>
  </div>
</div>
\`\`\`

### Espacements : l'échelle en v

Le DSFR espace en multiples de 4 px. Le suffixe \`v\` vaut 4 px : \`fr-mb-6v\` = 24 px.
La nomenclature \`w\` (multiples de 8 px, \`fr-mb-3w\` = 24 px) existe encore mais elle est
**dépréciée** par le DSFR : écrire les nouvelles valeurs en \`v\`.

| Repère | Classe | Valeur |
|---|---|---|
| 8 px | \`fr-mb-2v\` | 0.5 rem |
| 16 px | \`fr-mb-4v\` | 1 rem |
| 24 px | \`fr-mb-6v\` | 1.5 rem |
| 32 px | \`fr-mb-8v\` | 2 rem |
| 48 px | \`fr-mb-12v\` | 3 rem |
| 64 px | \`fr-mb-16v\` | 4 rem |

L'échelle va de \`1v\` à \`32v\` (128 px).

Grammaire : \`fr-\` + \`m\` (margin) ou \`p\` (padding) + direction + \`-\` + valeur.
Directions : rien (les quatre côtés), \`t\` haut, \`b\` bas, \`l\` gauche, \`r\` droite,
\`x\` gauche+droite, \`y\` haut+bas. Valeurs spéciales : \`0\` (\`fr-m-0\`), \`auto\`
(\`fr-mx-auto\`), et le préfixe \`n\` pour une marge négative (\`fr-mt-n2v\`).

**Un seul point de rupture existe pour les espacements : \`md\`** (\`fr-mt-md-8v\`).
Il n'y a ni \`fr-mt-lg-*\` ni \`fr-mt-sm-*\` — une classe inventée sur ce modèle ne fait
simplement rien.

Rythme vertical d'un tableau de bord :

- entre deux cellules d'une même ligne : rien, \`fr-grid-row--gutters\` s'en charge ;
- entre deux lignes de la grille : \`fr-mb-6v\` (24 px) ou \`fr-mb-8v\` (32 px) sur la ligne ;
- avant un titre de section : \`fr-mt-12v\` (48 px) ;
- les titres \`h1\`–\`h6\` et les paragraphes portent déjà 24 px de marge basse : ne pas
  ajouter de \`fr-mb-*\` sauf pour la réduire (\`fr-mb-2v\` sous un surtitre).

### Fabriquer une boîte absente du DSFR

Quand aucun composant ne correspond (un encadré de sources, une légende maison, un bandeau
de contexte), la composition se fait avec les classes utilitaires plutôt qu'avec du CSS
inventé :

\`\`\`html
<div class="fr-p-4v fr-background-alt--grey fr-border-default--grey">
  <p class="fr-text--sm fr-mb-0">Source : ministère X, données arrêtées au 31/12/2025.</p>
</div>
\`\`\`

Ce que fournit \`utility.css\` et qui sert à cela :

| Famille | Classes |
|---|---|
| Fonds | \`fr-background-default--grey\`, \`fr-background-alt--grey\`, \`fr-background-contrast--grey\`, et les mêmes en \`--blue-france\`, \`--green-emeraude\`… |
| Bordures | \`fr-border-default--grey\`, \`fr-border-plain--info\` / \`--success\` / \`--warning\` / \`--error\`, \`fr-border-width-0-5v\` / \`-1v\` / \`-2v\` |
| Texte | \`fr-text--xs\` \`--sm\` \`--lg\` \`--lead\`, \`fr-text-mention--grey\`, \`fr-text-title--blue-france\`, \`fr-h1\`…\`fr-h6\` (donner l'apparence d'un titre sans changer le niveau sémantique) |
| Visibilité | \`fr-hidden\`, \`fr-hidden-{sm,md,lg,xl}\`, \`fr-unhidden\`, \`fr-unhidden-{sm,md,lg,xl}\` |

**Ce que le DSFR ne fournit pas** : aucune classe utilitaire pour \`display\`, \`flex\`, \`gap\`,
\`width\`, \`height\`, \`position\`, \`order\`, \`border-radius\` ni \`box-shadow\`. \`fr-flex\`,
\`fr-align-items-center\`, \`fr-h-100\`, \`fr-shadow\` n'existent pas — les écrire ne produit
rien. Pour ces besoins, écrire une règle CSS nommée dans un \`<style>\` de la page ; et
comme le DSFR est un système plat, ne pas y ajouter d'ombre portée ni d'arrondi.

### Composants éditoriaux de cadrage

Pour tout ce qui n'est pas une visualisation, le DSFR a déjà le bloc qu'il faut :

\`\`\`html
<!-- Mise en avant : une information complémentaire, 1 ou 2 par page au maximum -->
<div class="fr-callout">
  <h3 class="fr-callout__title">Ce que montre cet indicateur</h3>
  <p class="fr-callout__text">Le taux est calculé sur les seuls dossiers clos.</p>
</div>

<!-- Mise en exergue : une phrase clef dans le fil du texte -->
<div class="fr-highlight">
  <p>La hausse de 2025 tient à un changement de périmètre.</p>
</div>

<!-- Badge : un état, une date de mise à jour -->
<p class="fr-badge fr-badge--info fr-badge--sm fr-badge--no-icon">Mise à jour : mars 2026</p>
\`\`\`

Les autres blocs utiles à un tableau de bord : \`fr-summary\` (sommaire des sections en tête
de page longue), \`fr-tabs\` (plusieurs vues d'un même jeu), \`fr-accordion\` (méthodologie
repliée), \`fr-notice\` (bandeau d'avertissement en haut de page), \`fr-card\` et \`fr-tile\`
(entrées vers d'autres pages), \`fr-alert\` (erreur ou information ponctuelle).

Les cartes \`fr-card\` occupent toute la hauteur de leur cellule : une rangée de cartes de
contenus inégaux reste alignée sans CSS supplémentaire. Une boîte fabriquée à la main, elle,
garde la hauteur de son contenu.

### Gabarit — exemple d'une page d'observatoire

Lecture descendante : qui parle, ce qu'on mesure, les chiffres clefs, les visualisations,
la méthode. C'est le gabarit par défaut d'une page publiée.

\`\`\`html
<div class="fr-container fr-my-8v">

  <!-- 1. En-tete editorial -->
  <div class="fr-grid-row">
    <div class="fr-col-12 fr-col-lg-8">
      <p class="fr-text--sm fr-text-mention--grey fr-mb-1v">Observatoire territorial</p>
      <h1>Équipement des communes en bornes de recharge</h1>
      <p class="fr-text--lead">Répartition et évolution du parc, par région, depuis 2020.</p>
      <p class="fr-badge fr-badge--info fr-badge--sm fr-badge--no-icon">Données au 31/12/2025</p>
    </div>
  </div>

  <!-- 2. Le pipeline de donnees : invisible, pose une seule fois -->
  <dsfr-data-source id="src" api-type="opendatasoft"
    base-url="https://odre.opendatasoft.com" dataset-id="bornes-irve"></dsfr-data-source>
  <dsfr-data-query id="par-region" source="src"
    group-by="region" aggregate="nb_bornes:sum" order-by="nb_bornes__sum:desc"></dsfr-data-query>

  <!-- 3. Chiffres clefs : kpi-group fait SA grille, pas de fr-col autour -->
  <dsfr-data-kpi-group per-row="4" gap="md" class="fr-mb-8v">
    <dsfr-data-kpi source="src" value="count" label="Communes équipées"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="nb_bornes:sum" label="Bornes installées"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="nb_bornes:avg" label="Moyenne par commune" decimals="1"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="puissance:max" label="Puissance maximale" unit="kW"></dsfr-data-kpi>
  </dsfr-data-kpi-group>

  <!-- 4. Visualisations -->
  <h2 class="fr-mt-12v">Répartition territoriale</h2>
  <div class="fr-grid-row fr-grid-row--gutters fr-mb-8v">
    <div class="fr-col-12 fr-col-lg-8">
      <dsfr-data-chart id="g-region" source="par-region" type="bar" horizontal
        label-field="region" value-field="nb_bornes__sum"
        selected-palette="categorical"></dsfr-data-chart>
      <dsfr-data-a11y for="g-region" source="par-region" table download></dsfr-data-a11y>
    </div>
    <div class="fr-col-12 fr-col-lg-4">
      <div class="fr-callout">
        <h3 class="fr-callout__title">Trois régions concentrent la moitié du parc</h3>
        <p class="fr-callout__text">L'écart tient d'abord à la densité de population.</p>
      </div>
    </div>
  </div>

  <!-- 5. Le detail : un tableau prend toujours 12 colonnes -->
  <h2 class="fr-mt-12v">Le détail commune par commune</h2>
  <div class="fr-grid-row fr-mb-8v">
    <div class="fr-col-12">
      <dsfr-data-list source="src" columns="commune:Commune, region:Région, nb_bornes:Bornes" pagination="20"></dsfr-data-list>
    </div>
  </div>

  <!-- 6. Methode et sources : boite fabriquee avec les utilitaires -->
  <div class="fr-p-4v fr-background-alt--grey fr-border-default--grey">
    <h3 class="fr-h6 fr-mb-2v">Sources et méthode</h3>
    <p class="fr-text--sm fr-mb-0">Jeu « bornes-irve », ODRÉ. Agrégation par région
      sur le champ déclaratif ; les communes sans déclaration sont absentes.</p>
  </div>

</div>
\`\`\`

### Gabarit — exemple d'un tableau de bord filtré

Les filtres partagés se posent **en barre, en haut, sur toute la largeur** quand ils sont
peu nombreux — jusqu'à quatre, sans compteurs. Au-delà, ou dès que les facettes affichent
des compteurs, ils passent en **colonne latérale** (\`fr-col-12 fr-col-md-4 fr-col-lg-3\`),
alignés horizontalement avec la donnée qu'ils pilotent ; la fiche \`pagePatterns\` donne la
règle complète et les quatre familles de gabarits. Dans les deux cas l'usager doit voir ce
qu'il filtre avant de voir le résultat, et les filtres actifs restent visibles en chips
(\`dsfr-data-context-tags\`). Le gabarit ci-dessous est la variante « barre ».

La barre de filtres est une ligne de grille ordinaire ; \`dsfr-data-context\` et ses filtres,
eux, ne dessinent rien et se posent à côté.

\`\`\`html
<div class="fr-container fr-my-8v">
  <h1>Suivi des dossiers</h1>

  <dsfr-data-source id="src" api-type="opendatasoft"
    base-url="https://data.exemple.gouv.fr" dataset-id="dossiers"></dsfr-data-source>

  <!-- Barre de filtres : chaque controle occupe un tiers a partir de 768 px -->
  <div class="fr-grid-row fr-grid-row--gutters fr-mb-2v">
    <div class="fr-select-group fr-col-12 fr-col-md-4">
      <label class="fr-label" for="ui-region">Région</label>
      <select class="fr-select" id="ui-region"><option value="">Toutes</option></select>
    </div>
    <div class="fr-select-group fr-col-12 fr-col-md-4">
      <label class="fr-label" for="ui-annee">Année</label>
      <select class="fr-select" id="ui-annee"><option value="">Toutes</option></select>
    </div>
    <div class="fr-col-12 fr-col-md-4">
      <dsfr-data-search source="src" context="ctx" fields="objet"
        placeholder="Rechercher un objet"></dsfr-data-search>
    </div>
  </div>

  <dsfr-data-context id="ctx" sources="src" url-sync>
    <dsfr-data-context-filter field="region" operator="eq" ui="ui-region"></dsfr-data-context-filter>
    <dsfr-data-context-filter field="annee" operator="eq" ui="ui-annee"></dsfr-data-context-filter>
  </dsfr-data-context>
  <dsfr-data-context-tags for="ctx"></dsfr-data-context-tags>

  <!-- Le resultat : deux colonnes egales, donc deux graphiques de meme hauteur -->
  <dsfr-data-query id="par-statut" source="src" group-by="statut" aggregate="id:count"></dsfr-data-query>
  <dsfr-data-query id="par-mois" source="src" group-by="mois" aggregate="id:count" order-by="mois:asc"></dsfr-data-query>

  <div class="fr-grid-row fr-grid-row--gutters fr-mt-8v">
    <div class="fr-col-12 fr-col-md-6">
      <h2 class="fr-h4">Par statut</h2>
      <dsfr-data-chart source="par-statut" type="pie"
        label-field="statut" value-field="id__count"></dsfr-data-chart>
    </div>
    <div class="fr-col-12 fr-col-md-6">
      <h2 class="fr-h4">Par mois</h2>
      <dsfr-data-chart source="par-mois" type="line"
        label-field="mois" value-field="id__count"></dsfr-data-chart>
    </div>
  </div>
</div>
\`\`\`

### Gabarit — exemple d'une carte et de son panneau

Une carte Leaflet a besoin d'une hauteur explicite. Son attribut \`height\` accepte un
pourcentage, qui est alors un **ratio de sa propre largeur** : la carte reste proportionnée
quand la colonne rétrécit, ce qu'une hauteur en pixels ne fait pas. Défaut : \`500px\`.

\`\`\`html
<div class="fr-grid-row fr-grid-row--gutters">
  <div class="fr-col-12 fr-col-lg-8">
    <dsfr-data-map height="60%" center="46.6,2.4" zoom="5">
      <dsfr-data-map-layer id="couche" source="src" type="geoshape"
        fill-field="valeur" selected-palette="sequentialAscending"></dsfr-data-map-layer>
      <dsfr-data-map-legend for="couche" label="Valeur"></dsfr-data-map-legend>
    </dsfr-data-map>
  </div>
  <div class="fr-col-12 fr-col-lg-4">
    <!-- per-row="1" : un indicateur par ligne dans une colonne etroite -->
    <dsfr-data-kpi-group per-row="1" gap="md">
      <dsfr-data-kpi source="src" value="valeur:sum" label="Total"></dsfr-data-kpi>
      <dsfr-data-kpi source="src" value="valeur:avg" label="Moyenne" decimals="1"></dsfr-data-kpi>
    </dsfr-data-kpi-group>
  </div>
</div>
\`\`\`

### Pièges de mise en page

- **\`dsfr-data-kpi-group\` fait sa propre grille.** Il dispose ses enfants dans une grille
  CSS 12 colonnes à lui (shadow DOM), pilotée par son attribut \`per-row\` (échelle responsive
  possible : \`per-row="2 md:4"\` pour 2 × 2 sur téléphone) et par l'attribut \`span\` de chaque
  \`dsfr-data-kpi\`. Ne pas l'envelopper dans des \`fr-col-*\`, et ne pas poser
  de classe \`fr-col-*\` sur les KPI enfants : ces classes n'atteignent pas sa grille et ne
  font rien. Tous les autres composants \`dsfr-data-*\` rendent en DOM clair, où les classes
  \`fr-*\` s'appliquent normalement.
- **Un élément personnalisé est \`display: inline\` par défaut.** \`<dsfr-data-chart>\` n'est
  pas un bloc : lui poser une hauteur, un fond ou une bordure directement ne donne rien.
  Envelopper dans un \`<div>\`, ou déclarer \`dsfr-data-chart { display: block; }\` dans la page.
- **Les cellules s'étirent déjà.** Ajouter \`fr-grid-row--middle\` pour « bien aligner »
  produit l'effet inverse : l'étirement est annulé et les blocs se décalent.
- **La hauteur d'un graphique suit sa largeur.** DSFR Chart dessine avec un ratio de 2
  (largeur / hauteur) ; deux colonnes de largeurs différentes donnent donc deux graphiques
  de hauteurs différentes. \`dsfr-data-chart\` n'expose pas d'attribut de hauteur : si
  l'alignement bas compte, mettre les deux graphiques dans des colonnes de même largeur, ou
  fixer une hauteur en CSS sur \`.dsfr-data-chart__wrapper\`.
- **Pas de \`fr-container\` dans un \`fr-container\`.** Les marges externes s'additionnent et la
  page se rétrécit à chaque niveau. Un seul par page, à la racine du contenu.
- **Somme des colonnes au-delà de 12** : la ligne passe à la ligne suivante. C'est parfois
  voulu (une galerie de cartes), jamais par accident.
- **Espacements responsifs** : seul \`md\` existe. \`fr-mt-lg-8v\` n'a aucun effet.
- **\`fr-hidden-md\`** masque à partir de 768 px, \`fr-unhidden-md\` réaffiche à partir de
  768 px. Ne jamais masquer en mobile un contenu qui porte de l'information : un graphique
  qui disparaît sous 768 px doit être remplacé par son tableau (\`dsfr-data-a11y\`), pas
  supprimé.
- **Un tableau ne se réduit pas.** \`dsfr-data-list\` rend un \`fr-table\` qui défile
  horizontalement ; dans une demi-colonne, l'usager scrolle au lieu de lire. Lui donner
  \`fr-col-12\`, ou réduire le nombre de colonnes affichées.

### Règles

1. Trois niveaux : \`fr-container\` → \`fr-grid-row\` → \`fr-col-*\` → contenu. Le contenu n'est
   jamais enfant direct d'une ligne.
2. Écrire la largeur mobile d'abord (\`fr-col-12\` puis \`fr-col-md-*\`).
3. \`fr-grid-row--gutters\` par défaut sur un tableau de bord.
4. Espacer en \`v\` ; laisser les titres et paragraphes porter leur marge native.
5. Aucune classe utilitaire inventée : si \`fr-quelque-chose\` n'est pas dans cette fiche ou
   dans la documentation DSFR, elle n'existe pas. Écrire une règle CSS nommée.
6. Un composant DSFR existant (callout, highlight, card, notice, tabs) avant toute boîte
   fabriquée à la main.
7. Vérifier la page à 320 px avant de la livrer : c'est la résolution de maquette mobile du
   DSFR, et c'est là que les mises en page fixes se cassent.`,
  },

  // ---------------------------------------------------------------------------
  // Gabarits de page : 4 familles relevees sur le banc d'essai open-data-viz
  // ---------------------------------------------------------------------------

  pagePatterns: {
    id: 'pagePatterns',
    name: 'Gabarits de page',
    description:
      "Quatre familles de pages de donnees publiques (localisateur, tableau de bord, corpus, portrait) et huit gabarits : quelle page pour quelle question, ou placer les filtres (barre ou colonne), et quand demander l'avis de l'usager plutot que trancher",
    trigger: [
      'gabarit de page',
      'patterns de page',
      'famille de page',
      'structure de la page',
      'plan de page',
      'quelle page',
      'page entiere',
      'refonte',
      'colonne de filtres',
      'barre de filtres',
      'ou placer les filtres',
      'filtres a gauche',
      'barre collante',
      'sticky',
      'sommaire',
      'onglets thematiques',
      'localisateur',
      'annuaire',
      'carte et liste',
      'corpus',
      'moteur de recherche',
      'portrait',
      'portrait de territoire',
      'fiche etablissement',
      'observatoire',
    ],
    content: `## Gabarits de page : quelle page pour quelle question

Quatre fiches se suivent et ne se remplacent pas. Celle-ci est la deuxième.

| Fiche | Ce qu'elle tranche | Quand la lire |
|---|---|---|
| \`dataviz-metier\` (\`skills/dataviz-metier/\`, ADR-136 ; servie par le MCP sous l'id \`datavizMetier\`) | **Quelle forme pour quelle question** : quel graphique, quelle échelle, quelle moyenne honnête, quelle phrase de lecture, ce qu'on ne montre pas | avant d'écrire la moindre syntaxe |
| **\`pagePatterns\` (cette fiche)** | **Quelle page pour quelle question** : quelle famille de gabarit, où vont les filtres, dans quel ordre le lecteur descend | quand la demande porte sur une **page entière**, pas sur un composant isolé |
| \`dsfrLayout\` | **Comment la poser** : grille 12 colonnes, points de rupture, gouttières, espacements, pièges | juste après, pour traduire le gabarit choisi en \`fr-container\` / \`fr-grid-row\` / \`fr-col-*\` |
| \`compositionPatterns\` | **Quoi brancher dedans** : pipeline source → transformation → affichage | en parallèle, dès qu'il y a de la donnée |

Les huit gabarits ci-dessous sont relevés sur des pages de l'État réellement en ligne
(banc d'essai \`open-data-viz\`). Ce ne sont pas des propositions esthétiques : ce sont les
quatre manières dont une page de donnée publique est effectivement lue.

### Étape 1 — la question de la page détermine la famille

| Ce que le lecteur vient chercher | Famille | Zone d'action principale |
|---|---|---|
| « Où sont les X ? » — un lieu, une adresse, une répartition sur le territoire | **A — Localisateur** | une carte, doublée d'une liste |
| « Combien, comparé à quoi ? » — des agrégats, des évolutions, des écarts | **B — Tableau de bord** | une grille de graphiques |
| « Trouver le bon document » — un texte, une fiche, un enregistrement précis | **C — Corpus** | une liste de résultats paginée |
| « Dis-moi tout sur X » — une entité choisie, vue sous tous ses angles | **D — Portrait** | des sections ou des onglets thématiques |

Deux repères quand l'énoncé hésite :

- la donnée porte-t-elle des **individus nommés** (une commune, un établissement, une
  entreprise) ou des **agrégats** ? Individus → A ou C ; agrégats → B.
- le lecteur **choisit-il une entité avant de lire** ? Oui → D, et il n'y a alors pas de
  facettes du tout : un seul sélecteur pilote toute la page.

### Étape 2 — le nombre de leviers détermine la variante

| Famille | Variante | On la choisit quand |
|---|---|---|
| A | **A1** colonne de filtres + carte à sa droite, liste en dessous | 5 filtres ou plus, ou des facettes à compteurs |
| A | **A2** barre de filtres, carte et liste côte à côte | 2 à 4 filtres, et le lecteur cherche **un** lieu précis plus qu'une répartition |
| B | **B1** colonne de filtres + grille de graphiques sur 2 colonnes | beaucoup de facettes (cases à cocher avec compteurs) |
| B | **B2** barre de filtres collante + sections thématiques numérotées | peu de dimensions (année, territoire, type) mais beaucoup de vues : la page se lit comme un rapport |
| C | **C1** recherche en bandeau, facettes en colonne, graphique de contexte replié | corpus de référence que l'on interroge (textes, catalogues) |
| C | **C2** filtres en barre, résultats à gauche, graphiques de contexte à droite | corpus **à flux** (rappels, signalements) où la temporalité compte |
| D | **D1** sélecteur en bandeau + onglets thématiques | 4 thèmes ou plus, **indépendants** les uns des autres |
| D | **D2** sélecteur + sommaire ancré à gauche, sections empilées | le lecteur veut tout voir d'un coup, ou la fiche doit s'imprimer |

### Le socle commun aux quatre familles

Quelle que soit la famille, la page s'ouvre sur un **bandeau pleine largeur** qui dit
« combien » **avant** de montrer quoi que ce soit :

1. le champ de recherche, large et seul sur sa ligne (\`dsfr-data-search\`) — seulement si le
   jeu contient des individus nommés ;
2. le compteur de résultats et les filtres actifs (\`dsfr-data-context-tags\`) ;
3. les indicateurs (\`dsfr-data-kpi-group\`), qui répondent à la recherche qui vient d'être
   faite.

Puis vient la **zone d'action**, où les filtres ne sont plus au-dessus de la donnée mais
**alignés horizontalement avec elle** quand ils sont en colonne. C'est ce qui différencie
une page de consultation d'un formulaire : on voit son levier et son effet dans le même
champ de vision.

\`\`\`html
<!-- Le bandeau : une ligne par étage, toujours pleine largeur -->
<div class="fr-container fr-my-6v">
  <div class="fr-grid-row fr-mb-4v">
    <div class="fr-col-12 fr-col-lg-8">
      <dsfr-data-search source="src" context="ctx" fields="nom"
        placeholder="Rechercher un établissement…"></dsfr-data-search>
    </div>
  </div>
  <dsfr-data-context-tags for="ctx" class="fr-mb-4v"></dsfr-data-context-tags>
  <dsfr-data-kpi-group per-row="2 md:4" gap="md">
    <dsfr-data-kpi source="src" value="count" label="Établissements"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="count:visite:Oui" label="Visite autorisée"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="departement:distinct" label="Départements couverts"></dsfr-data-kpi>
    <dsfr-data-kpi source="src" value="activite:distinct" label="Activités"></dsfr-data-kpi>
  </dsfr-data-kpi-group>
</div>
\`\`\`

### Filtres : barre ou colonne — la règle

Cette fiche et \`dsfrLayout\` disaient deux choses différentes ; voici la règle unique, qui
vaut pour les deux.

| Situation | Emplacement |
|---|---|
| 1 à 4 filtres, sans compteurs | **barre horizontale**, pleine largeur, au-dessus de la zone d'action |
| 5 filtres ou plus, ou des facettes à compteurs (\`dsfr-data-facets\`) | **colonne latérale** \`fr-col-12 fr-col-md-4 fr-col-lg-3\`, la donnée occupant les colonnes restantes |
| Peu de filtres mais une page longue (plusieurs sections de graphiques) | **barre collante** (\`position: sticky; top: 0\`) : les filtres suivent le lecteur |
| Un seul levier (un sélecteur d'entité, famille D) | **bandeau**, jamais de colonne : une colonne pour un seul contrôle est un gâchis de largeur |

Trois conséquences :

- les filtres en colonne restent **alignés avec la donnée**, pas empilés au-dessus d'elle ;
- sous 768 px la colonne repasse au-dessus de la donnée (\`fr-col-12\`), ce qui est le
  comportement attendu : sur téléphone, on filtre puis on descend lire ;
- les filtres actifs restent visibles en chips (\`dsfr-data-context-tags\`) **dans les deux
  cas** — c'est le seul moyen de savoir ce qui est en train d'être caché.

### En cas de doute, demander

La règle ci-dessus n'est pas un dogme, et ses critères sont parfois indécidables au moment
d'écrire le code : le nombre de filtres n'est pas toujours connu (il dépend des champs du
jeu), 4 filtres à compteurs peuvent justifier une colonne, un corpus peut se lire comme un
tableau de bord.

**Quand le choix change la page et que le critère n'est pas tranché, poser la question à
l'usager avant de produire le code.** Une question courte, deux options nommées, une
recommandation :

> « Ce jeu a 5 facettes mais peu de valeurs par facette. Je peux les poser en colonne à
> gauche de la carte (recommandé : les compteurs restent lisibles), ou en barre au-dessus
> pour laisser toute la largeur à la carte. Laquelle ? »

Les cas qui méritent la question, et non un choix imposé :

- **4 à 6 filtres** — la frontière exacte entre barre et colonne ;
- **famille ambiguë** — une page qui liste des établissements *et* compare des agrégats
  peut être un A ou un B ; la question est « le lecteur cherche-t-il un établissement, ou
  une répartition ? » ;
- **D1 ou D2** — onglets ou sections empilées : cela dépend de si la fiche doit s'imprimer,
  ce que le code ne peut pas deviner ;
- **la place de la carte** — pleine largeur ou à côté de la liste.

Ne pas poser la question quand la règle tranche : 12 facettes vont en colonne, point.

### Famille A — Localisateur

« Où sont les X ? » La carte est l'action principale, la liste sa **transcription** : même
sélection, deux lectures. Pages de référence : entreprises du patrimoine vivant, Qualité
Tourisme, annuaire DGFiP, centres de contrôle technique, annuaire des internats.

\`\`\`html
<!-- A1 — colonne de filtres, carte à sa hauteur, liste en pleine largeur dessous -->
<div class="fr-container">
  <div class="fr-grid-row fr-grid-row--gutters">

    <div class="fr-col-12 fr-col-md-4 fr-col-lg-3">
      <h2 class="fr-h6">Filtrer</h2>
      <dsfr-data-facets id="filtres" context="ctx" source="src"
        fields="univers, secteur, region, departement, visite"
        labels="univers:Univers | secteur:Secteur | region:Région | departement:Département | visite:Visite autorisée"
        searchable="secteur"></dsfr-data-facets>
    </div>

    <div class="fr-col-12 fr-col-md-8 fr-col-lg-9">
      <h2 class="fr-h5">Où sont les entreprises labellisées</h2>
      <dsfr-data-map height="60%" center="46.6,2.4" zoom="5">
        <dsfr-data-map-layer id="pts" source="filtres" type="marker"></dsfr-data-map-layer>
      </dsfr-data-map>
    </div>

    <div class="fr-col-12">
      <h2 class="fr-h5">Les entreprises</h2>
      <dsfr-data-list source="filtres"
        columns="nom:Nom, commune:Commune, secteur:Secteur, region:Région"
        pagination="20"></dsfr-data-list>
    </div>

  </div>
</div>
\`\`\`

**A2** remplace la colonne par une barre (\`fr-grid-row\` de \`fr-col-12 fr-col-md-3\`) et pose
la carte et la liste côte à côte — \`fr-col-12 fr-col-lg-7\` pour la carte, \`fr-col-12
fr-col-lg-5\` pour la liste, cette dernière avec une hauteur fixe et son propre défilement.
À réserver aux annuaires où l'on cherche **un** lieu précis.

Règles de la famille :

- la liste n'est jamais facultative : c'est la version lisible de la carte, et la seule
  utilisable au clavier et au lecteur d'écran ;
- une carte a besoin d'une hauteur explicite ; \`height="60%"\` est un ratio de sa **propre
  largeur**, donc elle reste proportionnée quand la colonne rétrécit ;
- la recherche sort de la colonne de filtres : champ large, un seul geste d'entrée.

### Famille B — Tableau de bord statistique

« Combien, comparé à quoi ? » Les filtres pilotent des **agrégats**, pas des individus.
Pages de référence : prix des carburants, fiscalité locale, IPS des collèges et lycées,
comptabilité générale, plan de relance.

\`\`\`html
<!-- B1 — colonne de facettes, graphiques par deux, carte de détail en pleine largeur -->
<div class="fr-container">
  <div class="fr-grid-row fr-grid-row--gutters">

    <div class="fr-col-12 fr-col-md-4 fr-col-lg-3">
      <h2 class="fr-h6">Filtrer</h2>
      <dsfr-data-facets id="filtres" context="ctx" source="src"
        fields="carburant, region, departement, services"></dsfr-data-facets>
    </div>

    <div class="fr-col-12 fr-col-md-8 fr-col-lg-9">
      <div class="fr-grid-row fr-grid-row--gutters">
        <div class="fr-col-12 fr-col-xl-6">
          <h3 class="fr-h6">Prix moyen par carburant</h3>
          <dsfr-data-chart source="par-carburant" type="bar"
            label-field="carburant" value-field="prix__avg"></dsfr-data-chart>
        </div>
        <div class="fr-col-12 fr-col-xl-6">
          <h3 class="fr-h6">Prix du gazole par région</h3>
          <dsfr-data-map height="50%">
            <dsfr-data-map-layer id="choro" source="par-region" type="geoshape"
              fill-field="prix__avg" selected-palette="sequentialAscending"></dsfr-data-map-layer>
          </dsfr-data-map>
        </div>
      </div>
    </div>

  </div>
</div>
\`\`\`

**B2** remplace la colonne par une barre collante et organise la page en **sections
numérotées**, chacune ouverte par sa *phrase de lecture* — la thèse du bloc, avant le
graphique (voir \`dataviz-metier\`) :

\`\`\`html
<div class="fr-container">
  <div class="fr-grid-row fr-grid-row--gutters fr-mb-6v" style="position:sticky;top:0;z-index:10;background:var(--background-default-grey)">
    <div class="fr-col-12 fr-col-md-3"><!-- Année --></div>
    <div class="fr-col-12 fr-col-md-3"><!-- Région --></div>
    <div class="fr-col-12 fr-col-md-3"><!-- Type --></div>
    <div class="fr-col-12 fr-col-md-3"><!-- Strate --></div>
  </div>

  <h2>1. Les taux</h2>
  <p class="fr-text--lead">Les communes de moins de 2 000 habitants affichent le taux le plus élevé.</p>
  <div class="fr-grid-row fr-grid-row--gutters">
    <div class="fr-col-12 fr-col-md-6"><!-- Taux par strate --></div>
    <div class="fr-col-12 fr-col-md-6"><!-- Choroplèthe --></div>
  </div>

  <h2 class="fr-mt-8v">2. L'évolution</h2>
  <div class="fr-grid-row">
    <div class="fr-col-12"><!-- Série 2012 → 2026, pleine largeur -->
    </div>
  </div>
</div>
\`\`\`

Règles de la famille :

- **2 colonnes par défaut**, pleine largeur pour une série temporelle longue ou une carte ;
- la recherche n'est présente que si le jeu a des individus nommés (commune, établissement) ;
- deux graphiques censés se comparer vont dans des colonnes de **même largeur** : DSFR Chart
  dessine à ratio constant, deux largeurs différentes donnent deux hauteurs différentes.

### Famille C — Corpus documentaire

« Trouver le bon document. » La recherche est l'action, la liste le résultat, le graphique
un **contexte** — jamais l'inverse. Pages de référence : BOFiP, Rappel Conso, Signal Conso,
catalogues Bercy et Éducation, aides de minimis.

**C1** — le champ est grand et seul : c'est une page de recherche, pas un tableau de bord.

- les indicateurs deviennent une **ligne de compteurs sobre** sous le champ (« 9 148
  documents · 2 séries · dernier ajout : hier »), pas des tuiles ;
- le graphique de contexte (répartition par année, par catégorie) est posé **replié** dans
  un \`fr-accordion\` : il ne repousse pas les résultats hors de l'écran ;
- les facettes vont en colonne (\`fr-col-12 fr-col-md-4 fr-col-lg-3\`), les résultats
  occupent le reste.

**C2** — pour les corpus à flux, les facettes passent en barre et la colonne de droite est
libérée pour des graphiques de contexte (par catégorie, par mois) restant visibles au
défilement :

\`\`\`html
<div class="fr-container">
  <!-- Filtres en barre, pleine largeur : c'est d'ici que l'on filtre -->
  <div class="fr-grid-row fr-grid-row--gutters fr-mb-4v">
    <div class="fr-col-12 fr-col-md-4"><!-- Catégorie --></div>
    <div class="fr-col-12 fr-col-md-4"><!-- Risque --></div>
    <div class="fr-col-12 fr-col-md-4"><!-- Période --></div>
  </div>
  <dsfr-data-context-tags for="ctx" class="fr-mb-4v"></dsfr-data-context-tags>

  <div class="fr-grid-row fr-grid-row--gutters">
    <div class="fr-col-12 fr-col-lg-8">
      <dsfr-data-list source="filtres" pagination="20"></dsfr-data-list>
    </div>
    <div class="fr-col-12 fr-col-lg-4" style="position:sticky;top:1rem;align-self:flex-start">
      <h3 class="fr-h6">Par catégorie</h3>
      <dsfr-data-chart source="par-categorie" type="bar" horizontal
        label-field="categorie" value-field="id__count"></dsfr-data-chart>
      <h3 class="fr-h6 fr-mt-4v">Par mois</h3>
      <dsfr-data-chart source="par-mois" type="line"
        label-field="mois" value-field="id__count"></dsfr-data-chart>
    </div>
  </div>
</div>
\`\`\`

**Les graphiques de la colonne de droite ne sont pas cliquables.** \`dsfr-data-chart\`
n'émet aucun événement de clic ; on filtre par la barre du haut, et le graphique montre
l'effet du filtre. Ne jamais écrire « cliquez une barre pour filtrer » : ce serait une
promesse que la bibliothèque ne tient pas.

Règles de la famille :

- les résultats gardent la **colonne large** : le titre d'un document ne doit pas se replier
  sur quatre lignes ;
- \`position: sticky\` sur la colonne de droite exige \`align-self: flex-start\` — sans lui, la
  cellule est étirée par \`fr-grid-row\` et le collage n'a aucun effet.

### Famille D — Portrait d'une entité

« Dis-moi tout sur X. » Un seul sélecteur pilote toute la page ; **pas de facettes**. Pages
de référence : portrait de territoire, portrait de fédération (Sports), fiche établissement
Carto Pix, sélecteur d'académie.

Le sélecteur d'entité mérite le bandeau, et souvent un second contrôle « comparer à »
(France, académie, moyenne de la strate). **Chaque indicateur porte sa référence** — c'est
ce qui rend un portrait lisible : \`description\` sert exactement à cela.

\`\`\`html
<!-- D1 — sélecteur en bandeau, puis onglets thématiques -->
<div class="fr-container">
  <div class="fr-grid-row fr-grid-row--gutters fr-mb-4v">
    <div class="fr-col-12 fr-col-md-6"><!-- Territoire : Gironde (33) --></div>
    <div class="fr-col-12 fr-col-md-3"><!-- Comparer à : France --></div>
  </div>

  <dsfr-data-kpi-group per-row="2 md:4" gap="md" class="fr-mb-6v">
    <dsfr-data-kpi source="territoire" value="licencies:sum" label="Licenciés"
      description="19,4 % — France : 22,1 %"></dsfr-data-kpi>
    <dsfr-data-kpi source="territoire" value="equipements:sum" label="Équipements"
      description="3,0 ‰ — France : 3,4 ‰"></dsfr-data-kpi>
  </dsfr-data-kpi-group>

  <div class="fr-tabs"><!-- Pratiquants · Équipements · Clubs · Emploi · Financement -->
  </div>
</div>
\`\`\`

**D2** remplace les onglets par un **sommaire ancré** à gauche (\`position: sticky\`) et
empile les sections : le sommaire occupe la place de l'ancienne colonne de filtres, même
gabarit de grille, autre contenu.

Règle de choix : **D1 quand les thèmes sont indépendants** (on en consulte un), **D2 quand
le lecteur veut tout voir d'un coup** ou que la fiche doit s'imprimer — un onglet cache son
contenu à l'impression et à la recherche dans la page.

À l'intérieur d'un onglet ou d'une section, la règle de la famille B s'applique :
2 colonnes par défaut, carte et longue série en pleine largeur.

### Ce que la bibliothèque ne fait pas

À ne pas promettre dans une page produite à partir de ces gabarits :

- **filtrer en cliquant sur un graphique** — aucun événement de clic n'est émis par
  \`dsfr-data-chart\` ; les seuls événements publics sont \`dsfr-data-context-change\`,
  \`dsfr-data-search-change\` et les événements de carte. Le filtrage passe par
  \`dsfr-data-facets\`, \`dsfr-data-search\` ou \`dsfr-data-context-filter\` ;
- **une hauteur de graphique** — \`dsfr-data-chart\` n'expose pas d'attribut de hauteur ;
  passer par la largeur de la colonne, ou une règle CSS sur \`.dsfr-data-chart__wrapper\` ;
- **un panneau de filtres repliable natif** — l'écrire avec \`fr-accordion\` autour de
  \`dsfr-data-facets\`.

### Règles

1. Choisir la famille à partir de la **question de la page**, pas à partir des composants
   disponibles.
2. Le bandeau dit « combien » avant de montrer : recherche, compteur, indicateurs.
3. Barre si 1 à 4 filtres, colonne si 5 et plus ou si les facettes ont des compteurs,
   bandeau si le levier est unique.
4. **En cas de doute, demander à l'usager** — deux options nommées et une recommandation,
   jamais un choix imposé en silence.
5. Les filtres actifs restent visibles en chips, quel que soit l'emplacement.
6. 2 colonnes par défaut ; pleine largeur pour une carte, une longue série temporelle ou un
   tableau.
7. Une carte est toujours doublée de sa liste.
8. Lire \`datavizMetier\` avant (quelle forme, quelle honnêteté), \`dsfrLayout\` après (quelle
   grille) : \`get_skill("datavizMetier", niveau: "avance")\` pour une page entière (sans niveau,
   l'intermédiaire est servi et annoncé) et \`get_skill("dsfrLayout")\`, côté MCP et Studio IA.`,
  },
};

/**
 * Get skills relevant to the current user message and source context.
 *
 * Plus aucune app ne l'appelle depuis le retrait de l'ancien Assistant IA
 * (#1081) : le Studio IA et le serveur MCP passent par `matchSkills`
 * directement. Reste exportee pour le banc de connaissance
 * (`tests/skills/skills-knowledge-bench.test.ts`), qui mesure la chaine
 * question -> skills -> section sur le guide entier.
 */
export function getRelevantSkills(message: string, currentSource: Source | null): Skill[] {
  // Couche 1 — moteur de matching partage avec le serveur MCP (#514).
  // Meme scoring des deux cotes : une amelioration profite aux deux.
  const relevant: Skill[] = matchSkills(Object.values(SKILLS), message);
  const lowerMsg = message.toLowerCase();

  // Couche 2 — enrichissements contextuels : la source chargee (ODS, Grist)
  // et l'intention de l'utilisateur, que le moteur commun ne connait pas.

  // Always include composition patterns for dashboard/integration requests
  if (
    lowerMsg.match(/dashboard|tableau de bord|integrer|embarquer|page/) &&
    !relevant.find((s) => s.id === 'compositionPatterns')
  ) {
    relevant.push(SKILLS.compositionPatterns);
  }

  // Une page complete se compose AUSSI : compositionPatterns dit quoi brancher,
  // dsfrLayout dit ou le poser (grille DSFR, espacements, gabarits). Les deux
  // vont ensemble des qu'il s'agit d'une page entiere et non d'un widget isole.
  if (
    lowerMsg.match(
      /dashboard|tableau de bord|mise en page|colonnage|grille|gabarit|align|espacement|responsive|mobile/
    ) &&
    !relevant.find((s) => s.id === 'dsfrLayout')
  ) {
    relevant.push(SKILLS.dsfrLayout);
  }

  // Always include ODSQL if we have an API source
  if (currentSource?.type === 'api') {
    if (!relevant.find((s) => s.id === 'odsql')) {
      relevant.push(SKILLS.odsql);
    }
    if (!relevant.find((s) => s.id === 'odsApiVersions')) {
      relevant.push(SKILLS.odsApiVersions);
    }
  }

  // Always include apiProviders + compositionPatterns for Grist sources
  if (currentSource?.type === 'grist') {
    if (!relevant.find((s) => s.id === 'apiProviders')) {
      relevant.push(SKILLS.apiProviders);
    }
    if (!relevant.find((s) => s.id === 'compositionPatterns')) {
      relevant.push(SKILLS.compositionPatterns);
    }
  }

  // Always include dsfrDataSource and dsfrDataChart for chart-related requests
  if (
    lowerMsg.match(
      /graphique|chart|visualis|barres|ligne|camembert|kpi|carte|map|jauge|gauge|tableau|datalist/
    )
  ) {
    if (!relevant.find((s) => s.id === 'dsfrDataSource')) {
      relevant.push(SKILLS.dsfrDataSource);
    }
    if (!relevant.find((s) => s.id === 'dsfrDataChart')) {
      relevant.push(SKILLS.dsfrDataChart);
    }
  }

  // Auto-include dsfrDataQuery when visualization + filtering context detected
  if (
    lowerMsg.match(/kpi|indicateur|graphique|chart|barres|camembert/) &&
    lowerMsg.match(/departement|region|filtre|uniquement|seulement|dans le|pour le|ou\b|quand/)
  ) {
    if (!relevant.find((s) => s.id === 'dsfrDataQuery')) {
      relevant.push(SKILLS.dsfrDataQuery);
    }
  }

  // Auto-include dsfrDataSearch when search/filtering with display context detected
  if (
    lowerMsg.match(/recherche|search|chercher|barre de recherche|full-text|filtrer texte/) &&
    !relevant.find((s) => s.id === 'dsfrDataSearch')
  ) {
    relevant.push(SKILLS.dsfrDataSearch);
  }

  // Auto-include dsfrDataNormalize when data cleaning or nested data context detected
  if (
    lowerMsg.match(
      /code embarquable|snippet|html|integrer|embarquer|pipeline|dashboard|tableau de bord|grist|airtable|flatten|aplatir|nested|ods v1|records\.fields/
    ) &&
    !relevant.find((s) => s.id === 'dsfrDataNormalize')
  ) {
    relevant.push(SKILLS.dsfrDataNormalize);
  }

  // Auto-include dsfrDataFacets when interactive filtering or exploration context detected
  if (
    lowerMsg.match(
      /code embarquable|snippet|html|integrer|embarquer|interactif|explorer|exploration|dashboard|tableau de bord/
    ) &&
    !relevant.find((s) => s.id === 'dsfrDataFacets')
  ) {
    relevant.push(SKILLS.dsfrDataFacets);
  }

  return relevant;
}
