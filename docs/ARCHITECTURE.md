# Architecture -- dsfr-data

> Carte de navigation du repo ([ADR-053] du vault) : index des couplages **non-évidents** + le *pourquoi*.
> Le `CLAUDE.md` à la racine ne garde que l'opérationnel (commandes, conventions, do/don't) et pointe ici.
> Sections clés : §0 Pipeline de composants, §4 Proxy (3 dimensions), §8 Beacon, §11 Pièges de build,
> **§12 Couplages non-évidents ⚠️** (le cœur — à lire avant toute modif transverse).
>
> [ADR-053]: ~/Documents/Obsidian/30-Knowledge/ADR/ADR-053-carte-architecture-repo-et-feature-vault.md

## 0. Pipeline de composants data

> Architecture détaillée déplacée depuis `CLAUDE.md`. Code source : `packages/core/src/components/`.

### Pipeline recommandé

```
dsfr-data-source  ──[fetch via adapter]──[paginate]──[cache]──► donnees brutes
     │                                                         │
     │ adapters (ODS, Tabular, Grist, INSEE, Generic)          ▼
     │                                               dsfr-data-unpivot (optionnel, sources "wide")
     │                                                         │
     │                                                         ▼
     │                                               dsfr-data-normalize (optionnel)
     │                                                         │
     │                                                         ▼
     │                                               dsfr-data-pivot (optionnel, long → wide :
     │                                               tableau croise, ecart entre deux colonnes)
     │                                                         │
     │                                                         ▼
     │                                               dsfr-data-query [transform seulement]
     │                                               filter, group-by, aggregate, sort
     │                                                         │
     │                                    ┌────────────────────┤
     │                                    ▼                    ▼
     │                              dsfr-data-facets          dsfr-data-search
     │                                    │                    │
     │◄── commandes (page, where, orderBy)┘                    │
     │◄── commandes (where) ───────────────────────────────────┘
     ▼
  dsfr-data-chart / dsfr-data-list / dsfr-data-kpi / dsfr-data-kpi-group /
  dsfr-data-display / dsfr-data-podium
         │
         └──► dsfr-data-a11y (companion accessibilite : tableau, CSV, description)

  Noeud de STRUCTURE (ADR-135, #890) — une ligne de donnees, un pipeline :

  dsfr-data-source (questions) ──► dsfr-data-repeat key-field="code"
                                       │  <template> clone en DOM par ligne, attributs interpoles
                                       │  AVANT insertion, identite des instances par cle
                                       ├──► dsfr-data-query id="q-{{code}}" source="scores" ──► dsfr-data-chart
                                       ├──► dsfr-data-query id="q-{{code}}" … ──► dsfr-data-chart
                                       └──► … (une instance du gabarit par ligne)

  … ou, avec scopes="scores:code:q" (#891), le repeteur EMET les ids lui-meme :

  dsfr-data-source (scores) ──► dsfr-data-repeat ──┬──► q-001 (lignes de la cle) ──► dsfr-data-chart
                                                   ├──► q-002 … ──► dsfr-data-chart
                                                   └──► … (une partition, 119 ids)

  Tier d'orchestration OPT-IN (#224, ADR-031) — dashboard a filtre commun :

  UI natives (select, input...) ──► dsfr-data-context ──┬──► commandes where (whereKey stable/filtre)
       │                                ▲                ├──► dsfr-data-source (A)
       └── dsfr-data-context-filter ────┤                ├──► dsfr-data-source (B)
           (eq, in, contains, lt, gte,  │                └──► dsfr-data-source (C)
            between, month-of, year-of, │
            lt-day-after, last-n-days,  │  un seul bus (#678, ADR-104) : tout ContextFilterLike
            current-year, current-month ;│
            default=)                   │  s'enregistre par context="id", meme declare avant
  dsfr-data-facets  context="id" ───────┤  le contexte dans le DOM
  dsfr-data-search  context="id" ───────┘  (facets : un filtre par champ ; search : une RECHERCHE,
                                             que chaque source traduit — ADR-159)
  dsfr-data-context-tags  (recap supprimable des filtres actifs, tout type confondu)
  dsfr-data-context-value (la valeur d'un filtre dans une phrase — #742, bundle core)

  Pipeline multi-sources (jointure) :

  dsfr-data-source (A) ──┐
                         ├──► dsfr-data-join ──► dsfr-data-query ──► dsfr-data-chart
  dsfr-data-source (B) ──┘

  Pipeline carte interactive (multi-couches, multi-sources) :

  dsfr-data-source (A) ──► dsfr-data-map-layer (type="geoshape") ──┐
  dsfr-data-source (B) ──► dsfr-data-map-layer (type="marker")  ──┼──► dsfr-data-map
  dsfr-data-source (C) ──► dsfr-data-map-layer (type="heatmap") ──┘     │
                                                                         ├──► dsfr-data-map-popup (affichage au clic :
                                                                         │      popup / modale / panneau lateral)
                                                                         ├──► dsfr-data-map-inset (encarts DROM/Corse,
                                                                         │      clonage des couches de l'hote)
                                                                         ├──► dsfr-data-map-timeline (lecture temporelle
                                                                         │      des couches [time-field])
                                                                         └──► dsfr-data-a11y
```

### Règles

- **dsfr-data-source** est le seul composant qui fait du fetch HTTP. Il supporte `api-type` pour ODS, Tabular, Grist, INSEE Melodi et Generic.
- **dsfr-data-query** est un pur transformateur (filter, group-by, aggregate, sort). Jamais de requete HTTP.
- **dsfr-data-join** est un pur transformateur multi-sources : il joint deux sources sur une cle pivot (inner, left, right, full). Aucun fetch HTTP.
- **dsfr-data-concat** (#777) est son inverse : il EMPILE les lignes de N sources de meme schema (`sources="a, b, c"`), dans l'ordre, une fois toutes emises ; `origin-field` / `origin-labels` ajoutent la colonne de provenance (format long, pret pour `series-field`). Schema divergent (union des cles de chaque source, source vide exclue) = `reportConfigError` + erreur aval, jamais d'emission partielle. **Aucun relais de commandes** (`transformerCommandTarget()` = null) et pas de `getAdapter()` : une query aval ne delegue pas, un filtre derriere un concat est client. Meta : `total` invalide, `truncated` si UNE source l'est.
- **dsfr-data-unpivot** est un pur transformateur. Il bascule un tableau "wide" (temps dans les noms de colonnes, ex. `c2023_01`) en "long/tidy" (une observation par ligne) via `id-cols` + `value-cols`/`value-cols-pattern` + `var-name`/`var-format`/`value-name`. Inverse exact d'un pivot, aucun fetch HTTP. La valeur reste brute (typage delegue a `numeric-auto`).
- **dsfr-data-pivot** (#255, ADR-105) est le symetrique : pur transformateur long → wide (`packages/shared/src/utils/pivot.ts`, `performPivot`). Une ligne par valeur de `row` (plusieurs champs acceptes), une colonne par valeur distincte de `column`, cellule = agregat de `value` (`aggregate` : `sum` par defaut, `count avg min max first last` — grammaire commune). Cellule sans observation = `null`, jamais 0 (#301) ; toutes les lignes portent toutes les colonnes (schema uniforme). Noms de colonnes : valeur brute, `column-format="annee_{value}"` (identifiant sur pour `compute`) ou `labels="2022:Libelle | …"`. Ordre : apparition ou `column-order="asc|desc"`. Garde-fou `max-columns` (50) : au-dela, `reportConfigError` et erreur aval, pas un tableau. Le schema de sortie depend des donnees : `transformsSchema()` = true (pas de delegation serveur a travers lui, #394) et la meta porte `pivot: PivotStats` (`rowFields`, `columnNames`, `columns`, `emptyCells`, `skippedRows`) — affichee dans la trace (#604) et lue par `dsfr-data-list` pour ordonner ses colonnes derivees (JavaScript enumere les cles entieres `2022`, `2023` en tete d'`Object.keys`). Consommateurs : `dsfr-data-list` sans `columns` (toutes les cles des donnees) ou avec `columns-auto` (declarees en tete, dynamiques ensuite — #640 pt 2) ; `dsfr-data-normalize compute` pour l'ecart entre deux series.
- **dsfr-data-normalize** sait fabriquer des colonnes calculees via `compute` (ligne a ligne, en dernier) : arithmetique `+ - * /`, concatenation texte (`+` avec litteraux quotes), parentheses, et depuis la 0.24 (ADR-105, #671) fonctions en liste blanche (`year month day round abs floor ceil sqrt lower upper trim len left substr concat replace coalesce is_null is_empty join contains element_at array_min array_max` — `left` / `substr` : positions comptées à partir de 1, AM-103 ; `element_at(arr, n)` : rang compté à partir de 1, négatif depuis la fin, `array_min` / `array_max` : plus petit / plus grand élément d'un champ tableau, #1237), conditions `when … then … else` (`else` obligatoire), comparaisons `= != < <= > >=`, `and or not`, litteraux `null true false`. Ex. `compute="solde = actif - passif; tranche = when montant >= 1000000 then 'Grand' else 'Petit'; annee = year(date_notification)"`. Evaluateur sur (`packages/shared/src/utils/compute.ts` : tokenizer, parseur descendant, AST — pas d'`eval`), longueur et profondeur bornees. **L'egalite de `when` est celle de `where`** : `looseEquals` exporte par `shared/query/filter-translator.ts`, partage par `applyLocalFilter` et `compute` (test croise `tests/compute-grammar.test.ts`). Fonction hors liste, arite fausse ou `when` sans `else` → `reportConfigError` sur le normalize + etat d'erreur aval (doctrine #649). Les colonnes produites sont exposees par `getComputedColumns()` et listees dans la trace du volet Diagnostic (§3.6). Hors perimetre : valeurs agregees (query / kpi), ligne precedente, cumul.
- **dsfr-data-chart** gere le multi-series de deux facons : format LARGE (`value-fields` / `value-field-2`, une colonne par serie) ou format LONG/tidy (`series-field`, une colonne-cle dont les valeurs distinctes deviennent les series). `series-field` est le consommateur naturel de `dsfr-data-unpivot`. Les deux alimentent `y`/`name` multi-series de `@gouvfr/dsfr-chart`.
- Les commandes (page, where, orderBy) remontent vers dsfr-data-source via `dsfr-data-source-command`.
- dsfr-data-facets et dsfr-data-search delegent la construction des WHERE clauses aux adapters.
- **Deux mixins de cycle de vie** (#280/#281) : les 7 transformateurs (query, join, unpivot, pivot, normalize, facets, search) etendent `TransformerMixin` (`packages/core/src/utils/transformer-mixin.ts`) — abonnement amont, etats `isLoading()`/`getError()`, re-emission aval avec meta posee AVANT le dispatch, relais de commandes, validation de config via hooks (`transformerSources`, `beforeTransformerSubscribe`, `onTransformerData`, `transformMeta`, `transformerReinitProps`/`transformerReprocessProps`). Les composants d'affichage utilisent `SourceSubscriberMixin`. **Jamais de `subscribeToSource` manuel dans un composant** (test-garde statique). Init UNIQUE au montage : connectedCallback initialise, le premier `willUpdate` est consomme sans re-init — **sauf pour une prop changee DEPUIS cette init** (#1314) : un element cree par script, insere, puis dont `source` (ou une prop de `transformerReinitProps`/`transformerReprocessProps`) change dans la meme tache, avant son premier rendu. Au premier rendu, Lit range cette prop dans changedProperties avec l'ancienne valeur `undefined`, comme au montage ordinaire : seul l'ecart avec la valeur BRANCHEE les distingue (`_subscribedSource` dans `SourceSubscriberMixin`, valeurs relevees a chaque `reinitTransformer` dans `TransformerMixin`). Ce qui a deja ete emis a la connexion ne se reprend pas : une query reglee ainsi emet le resultat de l'ancienne source, puis celui de la nouvelle, dans la meme tache et avant tout rendu aval. Un element sorti du document avant son premier rendu n'est pas rebranche par `willUpdate` : sa reconnexion le fait. Meme regle pour `scopes` dans `dsfr-data-repeat`, compare a la valeur configuree.
- Le where de dsfr-data-query est **colon-only** (l'ODSQL reste reserve au where de dsfr-data-source) ; en delegation serveur il est traduit au dialecte de l'adapter (#275). `transform`/`server-side`/`page-size`/`refresh` n'existent plus sur query (#277/#279) — le relais de commandes est toujours actif, le reste se configure sur la source.
- Les erreurs de configuration passent par `reportConfigError` (console.error + attribut `data-dsfr-config-error`) sur TOUS les composants, source comprise (#283). Une seule se juge au TRAITEMENT et non a la validation des attributs : le regroupement client d'une query derriere une source en `server-side` (#1242, §12). Les composants d'affichage rendent erreur/loading via les templates partages `utils/status-templates.ts` (#284).
- **dsfr-data-context** (opt-in, #224/ADR-031) orchestre des filtres transverses multi-sources : il ecoute des UI natives via ses enfants `dsfr-data-context-filter` et diffuse des commandes `where` a N sources nommees (un `whereKey` stable par filtre -> AND par le merge multi-emetteurs ; jamais « le dernier gagne »). Clause construite en colon puis traduite au `whereFormat` de chaque adapter. `url-sync` (defaut OFF) serialise les filtres dans l'URL (l'intention, pas les dates resolues). Sans contexte, chaque source reste autonome.
- **Un seul bus de diffusion (#678, ADR-104, amende ADR-031)** : le contrat que le contexte attend d'un filtre est l'interface lib-safe `ContextFilterLike` (`packages/shared/src/query/context-filter.ts` : `field`, `applyTo`, `buildColonWhere()`, `displayLabel()`, `displayValue()`, `clear()`, `urlValue()`, `isConnected`). `dsfr-data-facets context="id"` s'enregistre **une fois par champ** (objet `FacetFieldFilter` : `eq` une valeur, `in` plusieurs), `dsfr-data-search context="id"` avec une RECHERCHE sur le champ unique de `fields` (ADR-159 : `buildColonWhere()` y est vide, `buildSearch()` rend `{ term, fields, operator }` — voir « Une recherche n'est pas un filtre » plus bas), `dsfr-data-context-filter context="id"` peut vivre hors du contexte (repli `closest`). En mode `context`, facets et search **n'emettent plus** de `dsfr-data-source-command` (`_dispatchFacetCommand` est un no-op) et leur `url-sync`/`url-params` propre est ignore : le contexte porte l'URL, un parametre par champ (migration : reporter `url-param-map` sur le contexte). Facets continue de calculer valeurs, compteurs et cascade sur sa `source` — en `server-facets`, le where de base de la cascade exclut ses propres whereKeys (`getEffectiveWhere(string[])`, sinon chaque facette ne proposerait plus que sa selection quand sa source est aussi une cible). **Enregistrement tardif** : le contexte emet `dsfr-data-context-connected { id }` sur `document` a sa connexion ; un composant `context="id"` dont le contexte n'est pas encore la pose une erreur de config et s'enregistre a ce signal. **whereKey** = `uid + champ` (suffixe `-2` pour un second filtre sur le meme champ, AND conserve) : stable a l'insertion tardive, l'ancien index d'ordre DOM decalait les cles. `context-tags` liste `activeFilters()` quel que soit le type. Demonstration : `tests/context-facets-search.test.ts` (page « Comptabilite generale » sans `<option>` en dur).
- **dsfr-data-context-value** (#742) rend la valeur courante d'un filtre dans une phrase (« Resultats pour {{departement}} ») la ou `context-tags` ne sait que lister. Il lit le registre `utils/context-registry.ts` par une vue structurelle, **sans importer `dsfr-data-context`** (meme precaution que #681 : la carte est dans un autre bundle, un import redefinirait le tag). Region live **opt-in** (`live`), a poser sur un seul element. Un `{{champ}}` non resolu bascule sur `fallback` en entier. Enregistre dans `index.ts` et `index-core.ts`, absent du bundle map.
- **dsfr-data-repeat** (#890, ADR-135) est le seul noeud de **structure** : il ne rend pas la donnee, il fabrique des instances — pour chaque ligne de `source`, le `<template>` enfant est clone en DOM (`utils/template-clone.ts`) et ses placeholders resolus noeud par noeud avec le `renderTemplate` partage (`escape: false`) ; les composants du gabarit sont rehausses avec leurs attributs deja interpoles. `key-field` donne l'identite : a une re-emission, une cle qui subsiste garde ses noeuds (mise a jour en place), jamais de deconnexion-recreation sous le meme id. Rendu transparent (aucun `role`, aucun compteur). Regle d'usage : `display` quand la ligne est du contenu, `repeat` quand la ligne est un pipeline. `SourceSubscriberMixin` — mais **il emet aussi** depuis le lot 2 (`scopes`, #891) : il s'abonne en plus a chaque source declaree par `scopes`, la partitionne UNE fois par champ (`Map<cle, lignes>`) et `dispatchDataLoaded('<alias>-<cle>', lignes)` par ligne repetee, avec la meta reduite au `total` du scope (`truncated` et `serverSide` ne se relaient pas : aucun serveur ne pagine un id fabrique). Une cle sans lignes emet un **tableau vide**. Les etats `loading` / `error` / `idle` de la source scopee sont relayes tels quels sur chaque id scope, et rejoues pour une ligne qui vient de naitre (un evenement passe ne se rattrape pas au cache, contrairement aux lignes). Purge (`clearDataCache` + `clearDataMeta`) quand une ligne disparait et a la deconnexion. Ce qu'il ne fait pas : **aucune delegation** derriere un id scope — meme regle #765 que N queries sur une source partagee, la partition est cliente. `lazy` retient les elements `dsfr-data-*` du clone hors du document (un commentaire a leur place) jusqu'a l'entree de la ligne dans une marge de 200 px : jamais connectes, donc jamais abonnes ; le reste du gabarit est rendu d'emblee.
- **dsfr-data-map** est le conteneur carte Leaflet. Il ne consomme pas de donnees ; ce sont les **dsfr-data-map-layer** enfants qui utilisent `SourceSubscriberMixin`.
- **dsfr-data-map-layer** projete les donnees sur la carte (marker, geoshape, circle, heatmap). Chaque layer a sa propre source → multi-source naturel.
- Le viewport-driven fetch (`bbox`) envoie des commandes `dsfr-data-source-command` avec `whereKey: "map-bbox"` pour le merge avec les autres filtres.
- **dsfr-data-map-popup** (popup/modale/panneau lateral au clic, template `{{champ}}` toujours echappe), **dsfr-data-map-inset** (encarts territoriaux DROM/Corse — clone les couches directes de la carte hote, ADR-094 ; le clone lit les memes lignes sans requete de plus et ne trace que les entites de son emprise, BUG-034), **dsfr-data-map-legend** (legende d'une couche : classes chiffrees de `fill-field` ou paires de `color-map`, lues via `getLegendEntries()` et rafraichies sur `dsfr-data-map-layer-render`, #685) et **dsfr-data-map-timeline** (controles de lecture des couches `time-field`) completent la famille carto — tous enfants de `dsfr-data-map`, bundle `map`. Les fonds administratifs `packages/core/geo/*.json` (#688) sont publies dans le paquet npm **hors bundle** (`exports` `./geo/*`, regeneres par `scripts/fetch-geo.mjs`).
- **dsfr-data-world-map** a ete **retire** (epic #402, deprecie v0.13 → retrait v0.18) au profit de `<dsfr-data-chart type="map-monde">` (API cartes unifiee DSFR Chart 2.1.x : `level="dep|reg|aca|monde"`, comme `map-reg`/`map-aca`).

### Pattern HTML

```html
<!-- Source (fetch) → Query (transform) → Chart (display) -->
<dsfr-data-source id="src" api-type="opendatasoft"
  dataset-id="mon-dataset" base-url="https://data.economie.gouv.fr">
</dsfr-data-source>
<dsfr-data-query id="data" source="src"
  group-by="region" aggregate="population:sum:total" order-by="total:desc">
</dsfr-data-query>
<dsfr-data-chart id="mon-graph" source="data" type="bar"
  label-field="region" value-field="total">
</dsfr-data-chart>
<dsfr-data-a11y for="mon-graph" source="data" table download></dsfr-data-a11y>
```

Pour les cas sans transformation (datalist, display), `dsfr-data-query` peut etre omis (source → list directement).

### Adapters et ProviderConfig

- **Adapters** (`packages/core/src/adapters/`) : construisent les URLs, parsent les reponses, gerent la pagination. Un adapter par API (ODS, Tabular, Grist, INSEE, Generic).
- **ProviderConfig** (`packages/shared/src/providers/`) : configuration declarative par provider (pagination, response parsing, query syntax, code generation).
- **Registre** (`packages/core/src/adapters/adapter-registry.ts`) : `getAdapter(apiType)` retourne l'adapter pour un type donne.
- Ajouter un nouveau provider (CKAN...) = 1 ProviderConfig + 1 Adapter, zero modification dans les composants.
- **Neutralité fournisseur, garde-fou (#1134)** : `tests/lib-provider-neutrality.test.ts` analyse
  `components/**`, `utils/**` et `index*.ts` (commentaires retirés) et refuse grammaires et endpoints
  (`in_bbox(`, `group_by`, `page_size`, `champ__sum`, `/records`…), noms de fournisseur, littéral
  `'odsql'`, types déclarés bruts (`int`, `double`…), tests d'`api-type` et noms d'hôtes. Les dérives
  légitimes sont déclarées dans `EXCEPTIONS` avec leur issue, et une exception qui ne couvre plus rien
  fait échouer le test. Aucun composant ne connaît de dialecte WHERE : voir « Dialecte WHERE et
  zone visible » ci-dessous (#1135, #1149). Le même test impose que
  `AdapterCapabilities` ne porte que des booléens et `whereFormat`, et que toute méthode optionnelle
  d'`ApiAdapter` soit appelée en `?.` (un adaptateur tiers enregistré par `registerAdapter` peut ne
  pas l'avoir). ESLint (`@typescript-eslint/no-restricted-imports`) interdit aux composants
  d'importer un `*-adapter.js` (seuls `api-adapter.js` en `import type`, `adapter-registry.js` et
  `where-dialect.js`, importé par `utils/where.ts`) et les exports fournisseur de
  `@dsfr-data/shared/lib` (`ODS_CONFIG`, `buildGristHeaders`…).
- **Dialecte WHERE et zone visible (#1135, #1149)** : les composants écrivent leurs filtres en colon
  (`champ:op:valeur`, joints par `, `) ; l'adaptateur dit cette grammaire dans la langue de son API par
  trois méthodes optionnelles d'`ApiAdapter` — `translateWhere(colon)`, `joinWhere(clauses)`,
  `escapeSearchTerm(terme)` — et construit la clause de zone visible d'une carte par
  `buildBboxWhere({ field } | { lat, lon }, bornes)` (`null` = ne sait pas). **Un seul point d'appel** :
  `translateWhere` / `joinWhere` / `escapeSearchTerm` de `utils/where.ts` (source, query, context,
  selection-filter, search, facets-server), qui délèguent à `whereDialectOf(adapter)`
  (`adapters/where-dialect.ts`) : méthode de l'adaptateur quand il l'a, sinon dialecte par défaut
  de son `whereFormat` (`odsql` : `filterToOdsql`, ` AND `, `\` et `"` échappés ; tout autre nom,
  ou pas d'adaptateur : colon tel quel). `whereFormat` accepte un nom de dialecte libre : un
  adaptateur tiers à grammaire propre (SQL, CKAN, PostgREST) n'a qu'à fournir les trois méthodes.
  La couche de carte appelle `adapter.buildBboxWhere?.(…)` et filtre dans le navigateur sur absence
  ou `null` ; `serverGeo` est vrai si et seulement si la méthode existe (test
  `tests/adapters/where-dialect.test.ts`). `filterToOdsql` reste dans `@dsfr-data/shared/lib`,
  lib-safe, pour l'export HTML et les générateurs de code.
- **Un filtre n'est confié au serveur que si la STRUCTURE de la comparaison y est la même (#1285,
  ADR-159, lot 1 : Opendatasoft)**. `contains` / `notcontains` sont une sous-chaîne ; le `like` d'un
  portail Opendatasoft compare des MOTS (`like "%aliment%"` : 0 ligne pour 14 366 « alimentation »,
  mesuré le 2026-10-12 ; mot entier, ou début de mot avec `like "alim*"`, jamais de milieu de mot).
  Ces deux opérateurs n'ont donc **aucune traduction ODSQL** : `filterToOdsql` les écarte avec un
  avertissement, `odsqlCanExpress` (`server-clause.ts`) / `splitFilterForOdsql` (`filter-translator.ts`), lib-safe, disent
  ce qui part et ce qui reste, et les exports des applications passent par eux. Côté composants,
  l'adaptateur le dit par la méthode optionnelle `supportsServerClause(clause)`
  (`OpenDataSoftAdapter`, et depuis le lot 2 `TabularAdapter` et `GristAdapter` ; le dialecte
  ODSQL par défaut suit la règle d'Opendatasoft, un adaptateur tiers sans la méthode confie tout). Elle juge
  la COMPARAISON, là où `supportsServerWhere` (#1026) juge le TRANSPORT. Deux fonctions de
  `utils/where.ts` la consultent, seuls points d'entrée : `splitWhere(adapter, colon)` rend
  `{ server, client }`, et `canDelegateClause`. **Qui calcule la part `client`** : la
  `dsfr-data-source`. Le contexte (`_translateFor`) et la query seule lectrice
  (`_delegateWhereOnly`) lui confient cette part dans la même commande, sous le même `whereKey`, par
  le champ `clientWhere` de `dsfr-data-source-command` ; la source la rend par `getClientWhere()`
  (`getEffectiveWhere()` ne rend que la part serveur) et charge par `fetchAllWithClientWhere`
  (`utils/client-where.ts`, généralisation du repli que Tabular s'était écrit pour `in` à
  parenthèse, #1233) : toutes les lignes des clauses déléguées, sans `limit` ni tri, puis le filtre,
  puis le tri et `limit` ; un regroupement n'est plus délégué (lignes brutes,
  `needsClientProcessing`, la query en aval regroupe). Seul plafond : `max-records`, troncature
  signalée. Trois montages n'ont pas le jeu et passent en **erreur de configuration** (règle de
  #1242) : `server-side`, et `group-by` / `aggregate` / `select` calculé POSÉS sur la source
  (`_clientWhereConfigError`, sur la source) ; `server-facets` (`_refuseClientWhere`, sur les
  facettes — leurs compteurs viendraient d'une API qui n'a pas reçu la clause). Une query sur une
  chaîne partagée ne délègue rien (#765), ni cette clause ni une autre : statu quo, elle filtre les
  lignes reçues. Le `where` propre d'une source en ODSQL part tel quel (l'intégrateur l'a écrit
  pour le portail) ; en grammaire colon (Tabular, Grist…), il est partagé comme celui d'une query
  depuis le lot 2 (`_ownWhereSplit` de `dsfr-data-source`) : sa part cliente entre dans
  `getClientWhere()`, avec les mêmes erreurs de configuration.
  **Lot 2 (Tabular, Grist)** : `contains` reste confié à leur `LIKE`, valeur échappée par
  `escapeLikePattern` (`shared/query/sql-like.ts`, lib-safe : `\` puis `%` et `_`, précédés de
  `\`). PostgREST prend `\` comme échappement par défaut ; SQLite seulement avec `ESCAPE '\'`,
  que `_sqlClause` de Grist écrit (sans elle, `\%` n'échappe rien — mesuré). Une valeur à `*`
  reste au navigateur sur Tabular (`tabularCanExpress`, `server-clause.ts`) : PostgREST lit tout `*` du motif comme
  `%`, et `\*` comme un « % » littéral. `notcontains` reste au navigateur sur les deux
  (`NOT LIKE` écarte les valeurs absentes : 498 élus sur 34 826 par l'API, tous par le navigateur).
  La recherche (`server-search`, recherche du contexte) partage la clause `champ:contains:q` :
  l'échappement la corrige aussi, et `supportsServerWhere` de Tabular refuse une clause que
  `supportsServerClause` refuse — un terme à `*` est cherché dans le navigateur. Les mesures sont
  en tête de `sql-like.ts` ; les faux portails les lisent (`tests/builder-e2e/sql-like.ts`).
  **Lot 4 : une règle, une comparaison.** Ce que chaque serveur calcule comme le navigateur est
  écrit une fois, `shared/query/server-clause.ts` (lib-safe, deux barrels) : `canServerExpress(fournisseur,
  clause)` et `splitFilterForServer`, sur les règles `odsqlCanExpress`, `tabularCanExpress`,
  `gristCanExpress` (`SERVER_CLAUSE_RULES`). Lecteurs : `supportsServerClause` des trois adaptateurs, le
  dialecte ODSQL par défaut (`where-dialect.ts`), `splitFilterForOdsql`, `filterSplit` du Builder,
  `computedInBrowser` du tableau de bord. La comparaison elle-même est écrite une fois,
  `shared/query/text-match.ts` : `filterTextContains` pour le filtre (lu par `applyLocalFilter`,
  `_matchesField` de `dsfr-data-query`, `contains()` de `compute`) et
  `matchesSearch` / `normalizeSearchText` / `applySearches` pour la recherche (ex-`core/utils/search-match.ts`,
  lue par `dsfr-data-search`, la source et la recherche intégrée de `dsfr-data-list` — accents ignorés
  depuis #1285). Le Studio IA n'a
  plus de filtre à lui : `applyWhereFilter` (`ia/data-tools.ts`, outils `count_where` et diagnostic) est
  `applyLocalFilter(data, where, getByPath)`, champs lus par chemin pointé comme `dsfr-data-query` — il
  annonce le compte que la page générée affichera (contrôles `export-studio/studio-filtre-*`). `getByPath`
  vit pour cela dans `shared/utils/json-path.ts` (deux barrels), ré-exporté par `core/utils/json-path.ts`.
  `tests/text-match-guard.test.ts` refuse toute nouvelle
  écriture de `….toLowerCase().includes(` hors du module (exceptions déclarées : interfaces d'apps,
  valeurs d'une facette).
- **Une recherche n'est pas un filtre : le contexte la porte, chaque source la traduit (#1285,
  ADR-159, lot 3)**. `dsfr-data-search context="id"` n'émet plus de `champ:contains:terme`. Son
  filtre (`SearchContextFilter`) rend une clause colon VIDE et une recherche par la méthode
  optionnelle `buildSearch()` de `ContextFilterLike` (`ContextSearch` : `term`, `fields`,
  `operator`) ; elle la confie au contexte par `_applySearch(filter, search)`, jumeau de
  `_applyFilter` (même whereKey, mêmes cibles, même règle du champ absent). `activeFilters()` tient
  pour actif un filtre qui a une clause OU une recherche : `url-sync`, `dsfr-data-context-tags` et
  `dsfr-data-context-value`, qui ne lisent que `urlValue()`, `displayLabel()`, `displayValue()` et
  `clear()`, ne voient aucune différence. **Qui cherche** se décide par cible, dans
  `_routeSearch` :
  - `server` — le fournisseur de la source déclare de quoi chercher,
    `query.contextSearchTemplate` de sa `ProviderConfig` : Opendatasoft `search({fields}, "{q}")`
    (son moteur, borné aux champs, séparateur `contextSearchFieldsJoin: ', '`), Tabular et Grist
    `{fields}:contains:{q}` (la clause d'avant). La clause est dite par `buildSearchClause`
    (`utils/search-clause.ts`) — gabarit, terme échappé par le dialecte de l'adaptateur,
    `supportsServerWhere` — qui est aussi le chemin de `server-search` : il n'y a qu'une façon de
    dire une recherche à une API. Elle part en `where`, et vit donc dans `_whereOverlays` de la
    source : `getEffectiveWhere()` la rend, la pagination `server-side` et l'appel de facettes
    serveur la portent sans rien savoir d'elle.
  - `client` — aucun gabarit (INSEE, adaptateur tiers), clause que l'API ne sait pas porter, ou
    champ observé NUMÉRIQUE dans les lignes déjà émises face à un moteur qui ne lit que du texte
    (`contextSearchTextOnly`, Opendatasoft : HTTP 400 sinon). La commande porte `clientSearch`
    (champ de `dsfr-data-source-command`, à côté de `clientWhere`) ; la source la garde dans
    `_clientSearchOverlays`, la rend par `getClientSearches()` et la calcule dans
    `fetchAllWithClientWhere`, après la clause colon, avec la comparaison tolérante de
    `shared/query/text-match.ts` — la MÊME que `dsfr-data-search` applique à ses lignes (`contains`,
    `starts`, `words` ; casse et accents ignorés). Mêmes erreurs de configuration que pour une
    clause cliente : `server-side`, agrégat posé sur la source, `server-facets`.
  - `ignored` — source sans adaptateur : elle refuse la commande et le dit (#288), comme avant.
  **`contextSearchTemplate` n'est pas `searchTemplate`** : ce dernier reste le gabarit de l'attribut
  `server-search` et n'a pas bougé (`search("{q}")` sur Opendatasoft, tous les champs ; `null` sur
  Grist). Le premier dit ce que l'API fait d'un terme dans des champs NOMMÉS — c'est pourquoi Grist
  en déclare un sans avoir de recherche plein texte : son SQL sait chercher une sous-chaîne dans
  une colonne, et une page Grist existante garde ses lignes.
  **Côté recherche**, `_servedByContext` : quand la source amont (en direct ou au bout d'une chaîne
  de `source="…"`) est une cible que son API sert (`_searchRouteFor` du contexte rend `server`), le
  composant ne refiltre pas — un portail cherche par mots, la sous-chaîne locale retirerait des
  lignes qu'il a retenues (« lait prod » : 3 179 lignes au portail, aucune ne contient cette
  chaîne). Il laisse passer lignes et meta, comme en `server-search`, n'émet rien entre la frappe
  et la réponse de la source, et son compteur lit `meta.total`.

#### Comparaison de texte par fournisseur (ADR-159)

Tableau de référence, source unique : le guide (`packages/shared/src/skills/skills.ts`, section
`dsfrDataQuery`) et la spec `specs/components/dsfr-data-query.html` (`#capacites-texte`) le reprennent à
l'identique, et `tests/server-clause-capacites.test.ts` le compare à la règle du code
(`canServerExpress`, `ProviderConfig.query.contextSearchTemplate`) et à ses deux copies. Changer une
règle sans le tableau, ou le tableau sans la règle, fait échouer le test.

<!-- CAPACITES-TEXTE:debut -->
| Clause ou usage | Opendatasoft | Tabular | Grist |
|---|---|---|---|
| `contains` (`champ:contains:aliment`) | navigateur : le `like` du portail compare des mots | serveur : `ilike`, `\` `%` `_` échappés | serveur : `LIKE ? ESCAPE '\'`, `\` `%` `_` échappés |
| `contains`, valeur à étoile (`champ:contains:a*b`) | navigateur | navigateur : l'API lit `*` comme un joker | serveur |
| `notcontains` (`champ:notcontains:aliment`) | navigateur | navigateur : `NOT ILIKE` écarte les valeurs absentes | navigateur : `NOT LIKE` écarte les valeurs absentes |
| `neq` (`champ:neq:archive`) | serveur : `!=` écarte les valeurs absentes, comme le navigateur | serveur : `__differs` et `__isnotnull` (`__differs` seul garde les valeurs absentes) | serveur : `!=` écarte les valeurs absentes, comme le navigateur |
| `notin` (`champ:notin:archive`) | serveur : `NOT … in (…)` garde les valeurs absentes, comme le navigateur | navigateur : `not.in` écarte les valeurs absentes | serveur : `(champ IS NULL OR champ NOT IN (…))` garde les valeurs absentes |
| `gt` `gte` `lt` `lte` | serveur | serveur | serveur : `(champ != '' AND champ < ?)` écarte une case Text vide, que SQLite range avant tout texte (#1321) ; borne numérique sur une colonne Text, Choice ou Any : navigateur, SQLite y comparerait des textes (#1325) |
| `eq` `in` `isnull` `isnotnull` | serveur | serveur | serveur |
| casse, clause confiée | sans objet | ignorée | ignorée pour les lettres ASCII seulement (`É` n'est pas `é`) ; sous `gt` `lt`, ordre par octets (`a` après `B`), toléré comme les accents (ADR-159, 2026-10-15) |
| accents, clause confiée | sans objet | respectés | respectés |
| recherche de `dsfr-data-search` en mode `context` | serveur : `search(champ, "q")`, début de mot, casse et accents ignorés | serveur : `champ:contains:q`, sous-chaîne, accents respectés ; terme à étoile : navigateur | serveur : `champ:contains:q`, sous-chaîne, casse ASCII ignorée, accents respectés |
<!-- CAPACITES-TEXTE:fin -->

**serveur** : la clause part à l'API, et c'est sa comparaison qui s'applique (lignes casse et accents).
**Valeurs absentes** (`null`, champ manquant ; une chaîne vide est une valeur) : `neq` les écarte,
`notin` et `notcontains` les gardent (#958, #1312) — une négation n'est confiée à un serveur que s'il
leur fait le même sort, au besoin par une écriture équivalente mesurée (Tabular `neq`, Grist `notin`).
**navigateur** : la source la calcule sur les lignes que le reste du filtre laisse passer, sous
`max-records` — sous-chaîne, casse ignorée pour toutes les lettres, accents respectés
(`filterTextContains`) ; une source en `server-side`, un `group-by` / `aggregate` / `select` calculé posé
sur la source ou des `dsfr-data-facets server-facets` voisines passent alors en **erreur de
configuration**. INSEE Melodi ne filtre qu'en égalité de dimension (`_applyDimensionFilters`) : les
autres clauses sont calculées par la `dsfr-data-query` en aval, et la recherche du contexte par la
source. Un adaptateur tiers sans `supportsServerClause` confie toute clause à son API.

#### Capacités des adapters

| Capacite | OpenDataSoft | Tabular | Grist | INSEE (Melodi) | Generic |
|----------|:---:|:---:|:---:|:---:|:---:|
| serverFetch | oui | oui | oui | oui | non |
| serverFacets | oui | non | oui | non | non |
| serverSearch | oui | oui, multi-colonnes `or=(…)` (#1026) | non | non | non |
| recherche du contexte (`query.contextSearchTemplate`, ADR-159 lot 3) | voir « Comparaison de texte par fournisseur » | idem | idem | — : calculée par la source, dans le navigateur | — (pas de fetch) |
| serverGroupBy | oui | oui | oui | non | non |
| serverOrderBy | oui | oui | oui | non | non |
| serverGeo | oui | non | non | non | non |
| whereFormat | odsql | colon | colon | colon | colon |
| dialecte WHERE (`translateWhere`, `joinWhere`, `escapeSearchTerm`, #1135) | fournis : `filterToOdsql`, ` AND `, `\` et `"` échappés | défaut colon | défaut colon | défaut colon | défaut colon |
| zone visible (`buildBboxWhere`, #1149) | `in_bbox(champ, sud, ouest, nord, est)` ; `null` sur lat/lon séparés | — (filtre navigateur ; serveur prévu par #1090) | — | — | — |
| plafond fetchAll (#286) | 1 000 (10×100), relevable via `max-records` (#233) | 25 000 (125×200, 200 = maximum de l'API, #1019), relevable via `max-records` (#1027) | illimite (1 requete) | 100 000 (100×1000) | n/a |
| chargement en une requete | `fetch-mode="export"` (#689) | non | natif | non | n/a |
| ordre total d'une pagination par decalage (#1274, #1233) | aucun ordre garanti sans lui : au-dela d'une page et en `server-side`, tri demande + toutes les colonnes triables du jeu (metadonnees) ; groupes tries : autres cles du `group_by` | tri demande + `"__id".asc` dans la valeur du tri (charg. tronque et `server-side`) ; charg. complet : relu sans tri, trie sur place ; sans tri, lignes brutes : ordre de `__id`, pose par l'API elle-meme (`order=__id.asc`, source d'api-tabular, #1279) ; groupes sans tri : aucun ordre pose par l'API | charg. complet : n/a (1 requete). `server-side` (#1279) : `/records` ne connait pas `offset` → page N = `limit = N × taille`, decoupee sur place, tri demande + `id` ; `/sql` : `LIMIT` / `OFFSET` sur tri demande + `id` (lignes) ou + cles du `group-by` (groupes) | aucun tri offert par l'API (#1279) : ordre mesure stable, non garanti ; l'adaptateur CONSTATE une observation revenue d'une page a l'autre (reserve `repeated-rows`) | mode URL `paginate` : rien — l'ordre est celui de l'URL de l'integrateur, a qui il revient d'y poser un tri total (#1279) |
| projection `select` | clause ODSQL (expressions, alias) | `columns=` : noms seuls, ignore avec group-by/aggregate (#985) | non | non | non |
| noms delegables (group-by, agregat, filtre, tri) | tous, backquotes (#767) | tous sauf `,` `:` `|` (grammaire colon), percent-encodes (#985) | tous | n/a | n/a |
| identifiant du jeu | `base-url` + `dataset-id` | `resource` | `base-url` (URL `/records` de la table) | `dataset-id` | `base-url` |
| `params` libres transmis (#726) | oui | non | non | non | non |
| cles reservees de `params` (#1137) | `select where group_by order_by limit offset facet` | `page page_size columns or` + suffixes `champ__sort`, `champ__exact`… | — | — | — |
| en-tete de cle reecrit (#655) | `apikey` → `Authorization: Apikey K` | non | non | non | non |
| decouverte des facettes (#680) | metadonnees du jeu | — | colonnes Choice/ChoiceList | — | — |
| `contains` / `notcontains` confies au serveur (#1285, ADR-159) | voir « Comparaison de texte par fournisseur » | idem | idem | non (egalite seule) | n/a |
| gabarit de recherche par defaut | `search("{q}")` | `{fields}:contains:{q}` → `or=(…)`, sensible aux accents | — | — | — |
| types declares (`describeFieldTypes`, #1138) | `int`/`double`/`decimal` → `number`… | — | — | — | — |
| export (`fetch-mode="export"`) | `/exports/json`, memes clauses | Parquet data.gouv (#1055), lignes brutes seulement | — | — | — |

**Les JSDoc des attributs parlent en capacites** (#1139) : « adaptateurs declarant `serverFacets` »,
« plafond par defaut de l'adaptateur », jamais « pour ODS ». Les exemples par fournisseur vivent dans
cette table (et dans le guide redige `packages/shared/src/skills/skills.ts`) ; une JSDoc periment
des qu'un adaptateur gagne une capacite (cas de `server-facets`, reste « ODS » apres que Grist a
declare `serverFacets`, #680). Les messages qui listent des api-types les derivent du registre
(`listAdapterTypes()`, filtre `serverFetch`), pour nommer un adaptateur ajoute par `registerAdapter`.

**Tabular : projection et profil (#985).** `select` devient `columns=` (`_columnsFlag`, emis par
`buildUrl` ET `buildServerSideUrl`) — aucune inference : une colonne lue en aval doit y figurer, et
un nom inconnu fait repondre 400. L'API refuse `columns` a cote d'un agregateur : un `group-by` ou un
`aggregate` (pose ou delegue par une query via l'overlay) desactive la projection. Le garde-fou
`isTabularServerFieldSafe` (#244, #289) est supprime : `supportsServerFields` ne refuse plus que les
separateurs `,` `:` `|`. `fetchProfile()` lit `/profile/` (format et type par colonne), memorise par
ressource, annulable ; jamais appele par `fetchAll`/`fetchPage`. Les builders (Carto, Builder)
emettent `select` depuis les champs configures, seulement quand chaque nom est une
colonne detectee — sinon rien, toutes les colonnes. Faux serveur (`repondreTabular`) : honore
`columns`, et le refuse a cote d'un agregateur ou sur une colonne inconnue, comme le vrai.

**Tabular : tri sur un agregat (#1045).** L'API ne trie que des colonnes de la table :
`champ__fonction__sort` rend 400 (42703), une colonne brute hors regroupement 42803 ; seule la colonne
de regroupement se trie. `_sortPlan` (unique source des `__sort`, pour `buildUrl` et
`buildServerSideUrl`) n'emet que ce tri-la ; un tri qui vise autre chose alors que le regroupement est
delegue est fait PAR L'ADAPTATEUR, sur les groupes COMPLETS : `fetchAll` relit sans `limit`, trie, puis
coupe ; `fetchPage` lit tous les groupes (memorises 60 s, une entree), trie et decoupe la page — le
total devient connu. Le comparateur est celui de la query (`utils/sort.ts`). Cote query,
`_delegateOrderBy` ne delegue plus un tri quand le regroupement ou l'agregat reste client (le champ
trie n'existe pas dans les lignes brutes). Faux serveur : refuse ces tris comme l'API.

**`fetch-mode="export"` (#689, ADR-106)** — opt-in sur la source, defaut `records` (comportement
inchange). En `export`, `fetchAll` appelle **une fois** `{base}/api/explore/v2.1/catalog/datasets/{id}/exports/json`
avec les memes clauses ODSQL que `/records` (meme `_applyOdsqlClauses` : select derive de l'agregat,
where, group_by echappe #641/#289, order_by traduit). Trois consequences a connaitre :

- **Reponse = tableau nu**, pas `{ total_count, results }` : `totalCount` reste `undefined` (contrat
  #270), donc `meta:total` retombe sur le nombre de lignes. La troncature est detectee en demandant
  `limit = plafond + 1` — une ligne de trop pose `truncated: true` (#658) et emet le warn #233.
  Le plafond suit les memes regles qu'en mode records : `max-records` sinon 1 000, rabote par un
  `limit` explicite plus petit.
- **`server-side` ignore `fetch-mode`** : la pagination page par page reste sur `/records`
  (`fetchPage`), `fetchFacets` reste sur `/facets`. `getAdapterParams()` neutralise `fetchMode` dans
  ce cas et la source pose un `data-dsfr-config-error` non bloquant.
- **Repli** : une erreur **HTTP** de l'export (404 d'un portail sans endpoint d'export, 400 de clause)
  emet un warn, repasse une fois par `/records` et **memorise** le repli par `base + dataset` dans
  l'adaptateur (singleton du registre) — pas de re-tentative a chaque `refresh`. Une erreur reseau
  (abandon, hors ligne) n'est PAS un repli et remonte telle quelle.
- **Proxy** : rien de special. `rewriteKnownHost` reecrit par **hote**, jamais par chemin — le chemin
  `/exports/json` traverse exactement comme `/records` (les hotes ODS ne sont d'ailleurs pas dans la
  table de reecriture : CORS `*`, appel direct).

**Strategie de chargement d'un document exporte (#717, ADR-109)** ⚠️ — `export-html.ts` n'emet
`server-side` / `server-sort` **que** pour une source dont l'UNIQUE consommateur est une liste
paginee non agregee et non limitee, et seulement en mode adaptateur (ODS, Tabular). Le critere est
calcule par `serverPaginatedSources()` a partir du graphe de consommateurs deja collecte, puis servi
**une seule fois** aux sources ET aux widgets : les deux faces doivent decrire le meme document. Une `dsfr-data-list` de bloc
libre qui lit directement la source compte comme la liste guidee (#1141, §3.7).

Le couplage non evident est celui-ci : **une source n'est emise qu'une fois et partagee par tous les
widgets** du document. Poser `server-side` parce qu'un tableau la consomme casserait SILENCIEUSEMENT
les autres — un `dsfr-data-chart` ou un `dsfr-data-kpi` qui ne recoit plus qu'une page de dix lignes
affiche une agregation fausse, sans erreur, sur un HTML bien forme. Une source partagee, agregee ou
pilotee par un `dsfr-data-context` (filtrage client) reste donc en chargement complet ; sa reponse
au volume est `fetch-mode="export"` (ci-dessus), qui ne se combine jamais avec `server-side`.
Garde-fous : forme dans `tests/shared/dashboard-export-html.test.ts`, rendu dans
`tests/builder-e2e/export-html-api-recette.spec.ts` (documents `pagePour()` vs `pagePartagee()`).

⚠️ **« Partagee » se compte APRES les sources dediees** (#866) : `serverPaginatedSources` lit
`effectiveSourceConsumers`, c'est-a-dire le graphe **une fois** `dedicatedSourcePlan` applique.
Un KPI Opendatasoft recevant TOUJOURS sa source dediee a agregat serveur (#810), un document
« liste paginee + KPI » sur ODS ne partage plus rien : la liste reste seule lectrice et l'export
pose legitimement `server-side`. Un document qui veut eprouver le chargement complet doit donc
porter un lecteur qu'AUCUNE regle ne dedie — un graphique non agrege, par exemple. Trois cas de
la recette ont decrit ce comportement correct comme une regression avant d'etre requalifies.

⚠️ **Meme couplage pour les COLONNES d'une source Tabular** (#1225, reprise de #985) :
`tabularProjectedSources()` pose `select` sur la balise de source — l'adaptateur le traduit en
`columns=` — et ce `select` vaut pour tous les consommateurs de la source. Une colonne absente du
`select` est absente des lignes : le KPI d'a cote afficherait 0, sans erreur. Il n'est donc pose que
si (1) CHAQUE consommateur effectif sait enumerer ses colonnes (un tableau a colonnes choisies : ses
colonnes, son champ de tri, les champs de son filtre ; un bloc de filtres : ses champs — jamais un
graphique, un KPI, une carte, un composant libre), (2) aucun tableau ne porte de recherche locale,
qui lit TOUTES les valeurs de la ligne (elle n'est pas emise quand la source pagine cote serveur),
(3) tous les noms sont des champs connus de la source (cles de `source.data` ; une colonne inconnue
fait repondre 400 a l'API). Le `select` est l'union des colonnes. En pratique : le tableau seul
lecteur de sa source, ou plusieurs tableaux sans recherche. Garde-fous : forme dans
`tests/shared/dashboard-export-tabular-select.test.ts`, chiffres dans `tests/verif-donnees/export-studio.ts`.

**Formats WHERE** :
- **ODSQL** (OpenDataSoft) : SQL-like — `population > 5000 AND status = 'active'`, clauses jointes par ` AND `.
- **Colon** (Tabular, Grist, INSEE, Generic) : `field:operator:value, field2:operator:value2`. Les caracteres structurels (`,` `:` `|`) dans une VALEUR sont percent-encodes (`escapeColonValue`/`unescapeColonValue` dans `packages/core/src/utils/where.ts`, #271) ; tous les parseurs colon decodent apres decoupage.
- **Champs multiples** (#1026) : `a|b:op:valeur` — meme operateur, meme valeur, un OU entre les champs (`splitColonFields`), les clauses restant en ET. Seul OU de la grammaire ; il ne reserve aucun caractere de plus. Traductions : Tabular `or=(a__op.v,b__op.v)` (une clause multi-champs par requete ; refus d'une valeur a `,` `.` `(` `)` `"` `&` et de `in`/`notin`, mesures dans `tabular-adapter.ts`), ODSQL et Grist SQL `(… OR …)` (Grist passe en mode SQL ; sur Opendatasoft, `a|b:contains:v` n'est pas traduit, #1285), client (`applyLocalFilter`, query) en OU. INSEE et generic refusent. **Couplage** : un refus passe par `supportsServerWhere` de l'adaptateur — la query ne delegue alors rien (filtre client sur les lignes brutes), `dsfr-data-search server-search` retombe en recherche locale avec avertissement. Un nouvel adaptateur qui ne sait pas dire « ou » DOIT l'implementer, sinon la clause part telle quelle a son API. Le gabarit de recherche Tabular `{fields}:contains:{q}` : `{fields}` = champs de `fields` joints par `|`.

#### Attributs dsfr-data-source

dsfr-data-source fonctionne en deux modes :

- **Mode URL (fetch direct)** : `url`, `method`, `headers`, `params`, `refresh`, `transform`, `paginate`, `page-size`, `cache-ttl`, `data` (inline JSON).
- **Mode adapter** (api-type != generic ou base-url fourni) : `api-type`, `base-url`, `dataset-id`, `resource`, `where`, `select`, `group-by`, `aggregate`, `order-by`, `server-side`, `page-size`, `limit`, `max-records` (#233, #1027 — plafond du fetchAll ODS et Tabular, 0 = defaut adapter ; a relever en connaissance de cause : requetes en boucle, memoire), `fetch-mode` (#689 — `records` par defaut, `export` pour un chargement ODS en une requete ; voir la table des capacites ci-dessus).

**`cache-ttl` et le hook de cache (#307)** : la lib publiee n'appelle aucune API applicative. `cache-ttl` n'a d'effet que si la page hote enregistre un provider via `window.DSFR_DATA_CACHE_PROVIDER = { get(key), put(key, data, ttl) }` AVANT le chargement des composants (sans provider : no-op, embed anonyme). La cle inclut un hash du fingerprint de la requete (URL/params/where/page) — deux requetes differentes ne partagent jamais une entree. Les apps du repo enregistrent le provider `/api/cache` (mode DB) via `registerServerCacheProvider()` de `@dsfr-data/shared`, appele par `@dsfr-data/app-ui`.

#### Grist : mode Records vs SQL

L'adapter Grist choisit automatiquement entre :
- **Mode Records** (GET /records) : fetch simple, filter equality/IN (`?filter={"col":["v"]}`), sort (`?sort=-col`), `?limit=N`. **Pas d'`offset`** : l'API l'ignore sans erreur (#1279, §12) — la page N d'une pagination serveur est demandee par `limit = N × taille` et decoupee par l'adaptateur.
- **Mode SQL** (POST /sql) : group-by, aggregation, LIKE search, facettes DISTINCT via SQL parametre, pagination par `LIMIT` / `OFFSET` sur un ordre total. La reponse est `{ statement, records: [{ fields }] }` — la meme enveloppe que `/records`, sans tableau `columns` (#1279, §12).

Le mode SQL est un fallback automatique, active seulement quand les capacites de l'endpoint Records sont insuffisantes (group-by, aggregate, operateurs avances). Si le endpoint SQL est indisponible sur l'instance Grist, l'adapter revient au mode Records + client-side. La disponibilite SQL est cachee par hostname (`Map<string, boolean>`). L'adapter expose aussi `fetchColumns()` et `fetchTables()` pour l'introspection du schema.

### Package shared (@dsfr-data/shared)

**Frontiere lib/app (#319)** : `packages/core/src` ne doit importer que l'entree lib-safe `@dsfr-data/shared/lib` (utils purs, palettes, providers, proxy). Le barrel racine `@dsfr-data/shared` re-exporte en plus les modules app-side (auth/, storage/, ui/, tour/) reserves aux apps — une regle ESLint `no-restricted-imports` l'interdit dans core (plus aucune exception depuis #306/#307 : le chrome applicatif vit dans `packages/app-ui`, le cache serveur passe par le hook `window.DSFR_DATA_CACHE_PROVIDER`). **Tout nouvel export lib-safe doit etre ajoute aux DEUX barrels** (`src/lib.ts` et `src/index.ts`).

Utilitaires partages : `escapeHtml()` · `buildCsv()`/`CSV_BOM` (quoting RFC 4180, BOM UTF-8, neutralisation des formules tableur) · `formatKPIValue()`/`formatDateShort()` · `toNumber()`/`looksLikeNumber()` · `isValidDeptCode()` · `DSFR_COLORS`/`PALETTE_COLORS` · `getProxyConfig()`/`getProxiedUrl()` · `loadFromStorage()`/`saveToStorage()`/`STORAGE_KEYS` · `openModal()`/`closeModal()` · `toastWarning()`/`toastSuccess()` · `appHref()`/`navigateTo()` · `ProviderConfig`/`getProviderConfig()` · `detectProvider()`.

### Skills IA (alignement composants)

Les skills sont des blocs de connaissances sur les composants, servis par `dist/skills.json` au Studio IA (outils `get_relevant_skills` / `get_skill` via `packages/shared/src/ia/skills-client.ts`) et au serveur MCP, et exportes en skill Claude Code (`skills/dsfr-data/`). L'ancien Assistant IA, qui les injectait directement dans son prompt, est retire (#1081).

**Emplacement (#1081)** : le guide et ses modules vivent dans `packages/shared/src/skills/` — `skills.ts` (guide redige a la main), `skills-reference.generated.ts` (reference generee), `skills-sections.ts` (decoupage). Ils ont quitte l'ancien Assistant IA avant son retrait. C'est le **cote app** de `@dsfr-data/shared` : expose par le sous-chemin `@dsfr-data/shared/skills/*`, jamais par les barrels (1,3 Mo de texte n'a rien a faire dans chaque bundle d'app) ni, surtout, par l'entree lib-safe `@dsfr-data/shared/lib` (#319). Les scripts `build:skills*` et les tests l'importent en chemin relatif vers `src/` : la chaine ne depend plus de `packages/shared/dist` (voir le piege « version estampillee a deux endroits » au §12). Le serveur MCP, hors workspace, ne l'importe pas : il recoit `skills.json` et des copies generees.

Chaque skill de composant est en **deux moities** depuis #512 :

- une **reference GENEREE** (attributs, types, defauts, methodes publiques, evenements, slots, variables CSS) — exhaustive par construction, jamais editee a la main ;
- un **guide redige a la main** (pedagogie, exemples, pieges, patterns de composition) — la valeur ajoutee humaine.

**Chaine de generation** :

```
packages/core/src/components/*.ts   (JSDoc : description, @fires, @slot, @cssprop)
        |  npm run build:cem            (@custom-elements-manifest/analyzer)
        v
packages/core/custom-elements.json  (commite ; publie aussi dans le package npm
        |                             via le champ `customElements` -> autocompletion editeur)
        |  npm run build:skills-ref
        v
packages/shared/src/skills/skills-reference.generated.ts   (commite, NE PAS EDITER)
        |  concatene par skills.ts (`+ reference('dsfr-data-x')`)
        v
SKILLS -> dist/skills.json (Studio IA, serveur MCP) + skills/dsfr-data/
```

`npm run build:skills` enchaine les trois etapes. Les deux artefacts generes sont **commites** : le build de la lib et de la release ne rejoue pas l'analyse CEM (pas de nouveau maillon fragile dans le chemin de publication).

**Point non evident** : les evenements du pipeline ne sont ecrits nulle part a la main. Ils sont deduits du **mixin** porte par le composant (`TransformerMixin` -> emet sous son propre `id` et relaie les commandes ; `SourceSubscriberMixin` -> ecoute seulement), information que le manifeste enregistre. Un composant qui change de mixin voit sa reference suivre toute seule.

#### Adressage par section (#513)

Chaque skill est partitionnee en quatre sections adressables — `guide`, `reference`, `exemples`, `pieges` — plus `tout` (contenu integral, valeur par defaut retrocompatible). Le decoupage vit dans `packages/shared/src/skills/skills-sections.ts` : il isole la partie generee sur son marqueur, puis classe les blocs `##`/`###` restants sur leur titre (les titres situes dans une cloture de code sont ignores).

Le vocabulaire est **volontairement ferme et petit** : une enumeration de cinq valeurs se choisit de facon fiable par un modele, la ou une section libre par titre de markdown (133 titres distincts sur l'ensemble des skills) rendrait la selection hasardeuse.

**Invariant teste** : le decoupage est une PARTITION. Pour les 29 skills reelles, chaque ligne du contenu se retrouve dans exactement une section, avec le meme nombre d'occurrences — passer aux sections ne perd et n'invente aucune connaissance.

Les deux consommateurs partagent le vocabulaire mais pas le meme chemin :

- **Studio IA** : `get_skill(skill_id, section)` par le client partage `packages/shared/src/ia/skills-client.ts`, qui lit `dist/skills.json` ;
- **serveur MCP** : le decoupage est transporte par `dist/skills.json` (champ `sections`, `content` conserve pour compat), le serveur ne le rejoue pas. Comme le MCP est distribue separement de l'instance dont il telecharge `skills.json`, `selectSection()` retombe sur la fiche entiere — en le disant — face a une instance anterieure a #513.

Un test croise verifie que `SKILL_SECTION_IDS` est identique des deux cotes.

#### Moteur de matching unifie (#514)

Il n'y a plus qu'UN moteur de selection des skills : `packages/shared/src/ia/skill-matching.ts` (promu depuis l'ancien Assistant IA en #515). Il etait auparavant ecrit deux fois — un `includes` sur les triggers cote MCP, une boucle equivalente plus des enrichissements contextuels cote ancien Assistant IA — donc toute amelioration devait etre faite deux fois, et le MCP restait structurellement moins pertinent.

**Scoring pondere**, avec les raisons exposees (`reasons`) pour rester debuggable :

| Signal | Poids | Role |
|---|---|---|
| trigger present, **ancre sur un debut de mot** | 10 | signal fort. L'ancrage est necessaire : un `includes` nu declenchait `ign` (tuiles IGN) au milieu de « l**ign**es », et `top` dans « s**top** ». Le suffixe reste libre — `carte` doit matcher « cartes » |
| trigger multi-mots **disperse** (« colonnes en lignes » dans « colonnes ANNUELLES en lignes ») | 6 | corrige le silence principal de l'ancien `includes`, qui exigeait la contiguite |
| nom du composant cite | 8 | demande explicite |
| recouvrement avec la description | 2/token, plafond 4 | classe |
| recouvrement avec les titres de sections | 1/token, plafond 3 | classe |

Le seuil de retenue est 6 : un trigger, exact ou disperse, le franchit seul. La somme des plafonds faibles (7) reste **strictement inferieure** au poids d'un trigger (10) — une skill riche en mots-cles ne peut jamais passer devant une skill reellement declenchee. Normalisation NFD obligatoire : « données » et « donnees » doivent matcher le meme trigger.

**Partage avec le MCP** : `mcp-server/` est hors workspace npm et publie separement (`dsfr-data-mcp`), il ne peut pas importer le module. Le moteur est donc **copie** dans `mcp-server/src/skill-matching.generated.ts` par `npm run build:skill-matching`, et `tests/mcp/skill-matching.test.ts` echoue si la copie diverge. C'est ce qui rend structurelle la contrainte « **aucun import dans `skill-matching.ts`** » : un import rendrait la copie non resoluble cote MCP. Le generateur et le test la verifient tous les deux.

Meme chemin pour **l'adressage par niveau / reference** d'une skill ecrite a la main et multiniveau (`dataviz-metier`, #1035) : `packages/shared/src/ia/skill-levels.ts` (aucun import) est copie dans `mcp-server/src/skill-levels.generated.ts` par le meme script, garde par `tests/mcp/skill-levels.test.ts`. Les donnees (`index`, `levels`, `references` dans `skills.json`) sont calculees au build depuis le dossier de la skill (`scripts/lib/markdown-skills.ts`, table « Choisir le niveau » du `SKILL.md`). Designation par un second parametre, `get_skill(id, niveau | reference)` ; sans niveau, l'intermediaire est servi et annonce. Detail : `docs/AI-SKILLS.md` § 1 bis.

`getRelevantSkills` (`packages/shared/src/skills/skills.ts`) pose **par-dessus** des enrichissements contextuels (type de source ODS/Grist, intentions metier). Plus aucune app ne l'appelle depuis le retrait de l'ancien Assistant IA (#1081) : elle reste exportee pour le banc de connaissance `tests/skills/skills-knowledge-bench.test.ts`.

**Option souveraine — rerank Albert** (`packages/shared/src/ia/skill-rerank.ts`, promu de l'ancien Assistant IA en #1081 ; le Studio IA le passe a `executerOutilSkill` comme `reclasser`) : reclasse les candidates via `/v1/rerank`. Il ne fait que REORDONNER ce que le moteur local a deja retenu, jamais produire des candidates. Trois garde-fous : capacite **desactivee par defaut** tant que `scripts/probe-albert.ts` ne l'a pas confirmee (meme doctrine que `jsonSchema`/`toolCalling`, mais sans activation par defaut — un echec y couterait un aller-retour reseau a chaque recherche) ; repli sur l'ordre local a la moindre anomalie (HTTP, JSON, index hors bornes, score manquant, timeout) ; et charge utile bornee a 10 candidates, nom + description seulement. Le serveur MCP ne l'embarque pas : il doit rester fonctionnel hors-ligne avec `--skills-file`.

**Règle** : apres avoir ajoute/modifie un attribut, un evenement, un slot ou une variable CSS d'un composant `dsfr-data-*`, ecrire le JSDoc puis lancer **`npm run build:skills`**. Pour un type de graphique, un operateur de filtre ou une fonction d'agregation, c'est le guide redige a la main de `packages/shared/src/skills/skills.ts` qu'il faut mettre a jour.

Deux garde-fous complementaires (voir §12) :

- `tests/skills/skills-reference.test.ts` controle la chaine **maillon par maillon** : le manifeste decrit exactement les attributs qui existent au runtime (introspection Lit `elementProperties`), le module genere commite est le rendu exact du manifeste, et chaque skill embarque sa section generee tout en gardant un guide. **Un attribut ajoute sans `npm run build:skills` fait echouer le test.**
- `tests/skills/skills.test.ts` ne garde plus que les alignements portant sur le texte redige a la main (types de graphiques, operateurs, agregations, palettes).

### Repères d'interface : registre généré par app (#997, ADR-143)

Même doctrine que la référence des skills et les tableaux de specs (#757), appliquée à l'**interface** : chaque contrôle et chaque zone de réglage porte un repère **littéral** dans son balisage, et l'assistant contextuel (epic #992) ne désigne jamais un contrôle autrement que par ce repère.

```
apps/<app>/index.html + gabarits TS    data-zone="carto.elements.clic"
        |                              data-repere="carto.elements.clic.popup-mode"
        |                              data-attribut="dsfr-data-map-popup:mode"   (vérifié dans le manifeste)
        |                              data-prerequis="couche-active"            (règle de prerequis.ts)
        |  npm run build:reperes   (scripts/build-reperes.ts, extraction pure : scripts/lib/reperes-extract.ts ;
        |                          aussi en FIN de `npm run build:skills`, car le registre recopie les descriptions du manifeste)
        v
apps/<app>/src/assistant/reperes.generated.ts   (commité, NE PAS EDITER)
        REPERES (trié par id) · RepereId (enum fermée, pour montrer() #1003) · REGISTRE
```

- **Contrat** : `packages/shared/src/ui/reperes-types.ts` (`Repere`, `RegistreReperes`, `ReperesConfig`, `Prerequis`), types seuls, exportés par `@dsfr-data/shared` et jamais par `/lib` (#319).
- **Grammaire** : une zone a au moins deux segments (`carto.elements`), un contrôle au moins trois (`carto.elements.clic.popup-mode`). La zone d'un repère est **son identifiant privé du dernier segment**, et elle doit exister comme `data-zone` : un gabarit rendu par `innerHTML` n'a pas d'ancêtre lexical, le préfixe porte donc le chemin.
- **Config par app** : `apps/<app>/src/assistant/reperes.config.ts` — sources balisées, zones de réglage (id `data-zone` ou `#id`), exceptions avec leur raison, helpers de gabarit, module des prérequis, fichiers de constats, synonymes (recopiés dans le registre pour la correspondance sans modèle, #1012). Une app est active dès que ce fichier existe (la carto à #997/#1002, le builder graphique à #1006, le pipeline à #1008, le playground à #1009, le dashboard et les sources à #1007).
- **Source « données »** (#1008) : `ReperesConfig.donnees` désigne un module qui exporte `REPERES_DONNEES: RepereDonnee[]`, pour les repères posés À L'EXÉCUTION depuis une définition (pipeline : `pipeline.<type>.<attribut>` projetés depuis `nodes/node-configs.ts`, rendus par `attribute-control-element.ts` depuis `ctrl.repere`). L'extracteur les convertit en fragment HTML synthétique échappé (`fragmentDonnees`) : toutes les règles du balisage s'y appliquent.
- **Repères de code du playground** (#1009) : un constat du balisage (`lintMarkup`, qui porte désormais `ligne`/`colonne`/`attribut`) désigne un emplacement du code, `playground.ligne.<n>.<tag>[.<attribut>]` — grammaire des repères, mais HORS registre : « Me montrer » le route vers `montrerCode()` (curseur + marque CodeMirror), les autres vers `montrer()`.
- **Lecture sans dépendance** : un lecteur de gabarits TS (les gabarits imbriqués dans `${…}` sont inlinés dans leur parent, toute autre expression devient un marqueur « dynamique ») et un lecteur de balises tolérant. `data-repere="${…}"` est refusé, sauf dans le corps d'un **helper déclaré** (`fieldInput`) : on lit alors ses sites d'appel, dont `repere`, `label`, `attribut` et `prerequis` doivent être littéraux. Un contrôle répété par `.map()` dont le nom accessible est dynamique (pastille, ligne de couche) porte `data-repere-libelle="…"` littéral : le libellé de la famille, prioritaire dans la cascade, l'`aria-label` dynamique restant le nom accessible (#1002).
- **`npm run check:reperes`** (bloquant, job `quality`) échoue si : (1) un `input`/`select`/`textarea`/`button` d'une zone de réglage n'a pas de repère, (2) un `data-attribut` n'existe pas dans le manifeste, (3) un prérequis cité n'a pas de règle dans `prerequis.ts` (ou sa règle cite un `repereQuiLeve` absent), (4) le registre commité n'est pas à jour, (5) un repère cité par un constat n'existe pas, (6) une visite guidée (`packages/shared/src/tour/tour-configs.ts`, `apps/builder/src/ui/tour.ts`) cite un repère absent du registre de son app, ou un repère non littéral (`scripts/lib/reperes-tours.ts`, #1013). `tests/reperes/registry.test.ts` vérifie en plus que le module commité est le rendu exact de l'extraction.
- **Visites guidées en repères** (#1013) : une étape porte `repere: '<id>'` (contrôle ou zone), plus de sélecteur ; `product-tour.ts` demande à l'adaptateur de l'app (`TourConfig.adaptateur`, `startTour({ ...DASHBOARD_TOUR, adaptateur })`) de révéler le repère avant d'afficher l'étape — `onBeforeShow` n'existe plus. Sans adaptateur, le repère est cherché dans le DOM tel quel. `selector` ne reste que pour les apps sans registre (builder IA, studio).

---

## 1. Vue d'ensemble

dsfr-data est un monorepo TypeScript gere par npm workspaces. Il fournit une bibliotheque de Web Components de dataviz conformes au DSFR (Design System de l'Etat) ainsi que onze applications web autonomes pour la creation, la gestion et la visualisation de graphiques.

Le monorepo se decompose en quatre niveaux :

- **Bibliotheque principale** (`packages/core/`) -- Web Components Lit enregistres globalement, publiee sur npm sous le nom `dsfr-data`
- **Package partage** (`packages/shared/`) -- Utilitaires communs a la lib et aux apps (entree lib-safe `@dsfr-data/shared/lib`)
- **Chrome applicatif** (`packages/app-ui/`) -- Composants `app-*` (header, footer, layouts) partages par les apps, hors lib npm
- **Applications** (`apps/*/`) -- Onze apps TypeScript independantes buildees avec Vite

Toutes les dependances internes sont resolues via les workspaces npm declares dans le `package.json` racine :

```json
{
  "workspaces": ["packages/*", "apps/*"]
}
```

---

## 2. Structure du monorepo

```
/
  packages/
    core/                       Bibliotheque `dsfr-data` (publiee sur npm)
      src/
        index.ts                Entree tout-en-un ; index-core.ts / index-map.ts
                                pour les bundles partiels
        components/             Les 24 Web Components dsfr-data-* (source, query, join,
                                unpivot, normalize, context/-filter/-tags, facets, search,
                                chart, kpi, kpi-group, list, display, podium, a11y, beacon,
                                map, map-layer, map-popup, map-inset, map-legend, map-timeline)
        geo/                    Fonds administratifs GeoJSON simplifies (regions, departements),
                                publies dans le paquet hors bundle (#688, scripts/fetch-geo.mjs)
        adapters/               Adapters api-type (generic, opendatasoft, tabular, grist,
                                insee) + adapter-registry
        utils/                  data-bridge, mixins (transformer, source-subscriber),
                                where, aggregations/aggregates, formatters, json-path,
                                geo-value, territories, kpi-lines, beacon, etc.
      custom-elements.json      Manifeste des composants (genere, commite, publie sur npm)
      dist/                     Build output de la lib (ESM + UMD + skills.json)

    shared/                     @dsfr-data/shared -- utilitaires communs
      src/
        lib.ts                  Barrel lib-safe (seule entree autorisee depuis core, #319)
        index.ts                Barrel complet (ajoute auth/, storage/, ui/, tour/ -- apps)
        api/                    proxy-config (3 dimensions d'URL), proxy
        constants/              Palettes DSFR (PALETTE_COLORS, CHOROPLETH_SCALES)
        providers/              ProviderConfig declaratifs par API
        utils/                  escapeHtml, buildCsv, formatters, number-parser...

    app-ui/                     @dsfr-data/app-ui -- chrome applicatif (#306)
      src/                      app-header, app-footer, app-sidemenu, layouts,
                                auth-modal... (composants app-*, hors lib npm)

  apps/                         Douze applications web (workspaces npm)
    admin/                      @dsfr-data/app-admin -- Administration (mode serveur)
    builder/                    @dsfr-data/app-builder -- Generateur visuel de graphiques
    builder-carto/              @dsfr-data/app-builder-carto -- Generateur de cartes Leaflet
    studio/                     @dsfr-data/app-studio -- Studio IA, ENTREE USAGER de l'IA (#1081) :
                                graphique ou dashboard multi-blocs par actions incrementales (#515) ;
                                apercu = export (iframe srcdoc) ; porte la configuration IA
    dashboard/                  @dsfr-data/app-dashboard -- Editeur de tableaux de bord
    favorites/                  @dsfr-data/app-favorites -- Gestion des favoris
    grist-widgets/              @dsfr-data/app-grist-widgets -- Widgets embarquables Grist
    monitoring/                 @dsfr-data/app-monitoring -- Suivi des widgets deployes
    pipeline-helper/            @dsfr-data/app-pipeline-helper -- Editeur visuel de pipelines
    playground/                 @dsfr-data/app-playground -- Editeur de code interactif
    sources/                    @dsfr-data/app-sources -- Gestionnaire de sources de donnees

  server/                       Backend Express (API, auth JWT, MariaDB) -- mode serveur
  mcp-server/                   Serveur MCP (hors workspace npm, cf. §10.5)
  tests/                        Tests Vitest (+ tests/builder-e2e Playwright)
  e2e/                          Tests E2E Playwright
  scripts/                      Scripts de build et monitoring
    build-lib.ts                Build des 4 bundles de la lib
    build-app.js                Assemblage de app-dist/ (racine web servie par nginx)
    parse-beacon-logs.sh        Parsing des beacon logs nginx -> JSON
    docker-entrypoint.sh        Entrypoint Docker (parse periodique + nginx)
  specs/                        Specifications des composants (HTML interactif)
  guide/                        Guide utilisateur et exemples
  docker/                       Dockerfiles, nginx.conf, scripts legacy deploy*.sh
  compose.yml + deploy.sh       Deploiement canonique VibeLab (cf. §10.6)
  app-dist/                     Sortie assemblee servie par nginx (Docker)
```

Chaque application dans `apps/` est un workspace npm independant avec sa propre configuration Vite et TypeScript. Toutes dependent de `@dsfr-data/shared` pour les utilitaires communs :

```json
{
  "dependencies": {
    "@dsfr-data/shared": "*"
  }
}
```

---

## 3. Flux de donnees

En **mode statique**, les applications communiquent entre elles via le stockage navigateur (`localStorage` et `sessionStorage`) : il n'y a pas de backend partage, les donnees persistent entierement cote client. En **mode serveur** (opt-in, cf. §10), un backend Express + MariaDB persiste sources, connexions, favoris, dashboards et comptes utilisateurs — les flux ci-dessous decrivent le mode statique.

### 3.1 Sources et connexions

```
Sources app
    |
    |-- saveToStorage(STORAGE_KEYS.SOURCES, ...)
    |-- saveToStorage(STORAGE_KEYS.CONNECTIONS, ...)
    v
localStorage
    |
    |-- loadFromStorage(STORAGE_KEYS.SOURCES, ...)
    v
Builder / Studio IA
```

L'application Sources permet de configurer et tester des connexions a des APIs externes (Grist, ODS, tabular-api). Les sources configurees sont stockees dans `localStorage` sous les cles `dsfr-data-sources` et `dsfr-data-connections`, puis consommees par les builders.

### 3.2 Generation de code

```
Builder / Studio IA
    |
    |-- sessionStorage (code genere)
    v
Playground
```

Lorsqu'un utilisateur exporte du code depuis un builder, celui-ci est place dans `sessionStorage` puis lu par le Playground pour edition et execution.

### 3.3 Favoris

```
Builder / Studio IA
    |
    |-- saveToStorage(STORAGE_KEYS.FAVORITES, ...)
    v
localStorage
    |
    |-- loadFromStorage(STORAGE_KEYS.FAVORITES, ...)
    v
Favorites
```

Les graphiques enregistres comme favoris sont serialises dans `localStorage` sous la cle `dsfr-data-favorites`.

### 3.4 Monitoring des widgets deployes

```
Sites tiers (gouv.fr, codepen, etc.)
    |
    |-- sendWidgetBeacon('dsfr-data-chart', 'bar')   (fetch no-cors)
    v
<proxy-domain>/beacon                                 (nginx return 204, log beacon.log)
    |
    |-- parse-beacon-logs.sh (cron 5min ou trigger /api/refresh-monitoring)
    v
monitoring-data.json                                  (JSON agrege)
    |
    |-- fetch depuis l'app monitoring
    v
apps/monitoring/                                      (tableau de bord DSFR)
```

Les beacon logs sont persistes via un volume Docker (`beacon-logs:/var/log/nginx`) et restaures au redemarrage du conteneur.

### 3.5 Communication intra-composants

A l'interieur d'une meme page, les Web Components communiquent par un bus d'evenements custom (`data-bridge.ts`). Le composant `<dsfr-data-source>` emet des `CustomEvent` lorsque des donnees sont chargees. Les composants consommateurs (`<dsfr-data-chart>`, `<dsfr-data-kpi>`, `<dsfr-data-query>`, `<dsfr-data-normalize>`, `<dsfr-data-facets>`, `<dsfr-data-list>`) s'y abonnent via le mixin `SourceSubscriberMixin`.

```
<dsfr-data-source api-type="..." dataset-id="...">   Charge les donnees, emet DATA_EVENTS.LOADED
                                       (ou `resource`, `url`, `data` inline selon l'adaptateur)
    |
    |-- CustomEvent sur document
    v
<dsfr-data-normalize source="...">    Ecoute via SourceSubscriberMixin, re-emet apres nettoyage
<dsfr-data-query source="...">        Ecoute via SourceSubscriberMixin, re-emet apres filtrage
<dsfr-data-facets source="...">       Ecoute via SourceSubscriberMixin, re-emet apres facettes
<dsfr-data-chart source="...">   Ecoute via SourceSubscriberMixin
<dsfr-data-kpi source="...">          Ecoute via SourceSubscriberMixin
<dsfr-data-list source="...">     Ecoute via SourceSubscriberMixin
```

### 3.5.0 Erreurs de source : barème, registre d'erreur, bandeau, relance (#1203)

Une erreur de source ne s'affiche plus telle quelle (`Erreur de chargement: HTTP 503…`, en rouge, une
alerte par bloc). Quatre pièces, toutes dans `packages/core/src` :

- **Barème** — `utils/source-errors.ts`, fonctions PURES : `classifySourceError(error, online)` rend une
  cause (`service-indisponible`, `hors-connexion`, `service-sollicite`, `donnees-introuvables`,
  `acces-restreint`, `page-mal-reglee`, `reponse-bloquee`), `describeSourceCause` le titre, la phrase,
  l'action et la piste pour l'intégrateur. L'erreur de CONFIGURATION d'un afficheur
  (`renderConfigError`, #649) n'y passe jamais.
- **Registre d'erreur** — `data-bridge.ts`, `window.__dsfrDataErrors` : `dispatchDataError` y enregistre,
  AVANT d'émettre, `{ error, originId, cause, attemptedUrl?, userMessage?, at }` sous l'id de l'étape ;
  `dsfr-data-loading`, `dsfr-data-loaded` et `clearDataCache` l'effacent. `originId` est la source qui
  a réellement échoué : `TransformerMixin` relaie l'erreur avec `{ relayedFrom }`, l'origine suit donc la
  chaîne jusqu'aux afficheurs. Le détail de l'événement `dsfr-data-error` ne gagne qu'un champ
  optionnel, `lastLoadedAt` (#1272, ci-dessous).
- **Lignes périmées et datées** (#1272) — `data-bridge.ts`, `window.__dsfrDataStale` et
  `window.__dsfrDataLoadedAt`. Une étape qui échoue APRÈS avoir livré ne jette pas ses lignes, et ne
  les laisse pas non plus au cache : `dispatchDataError` les SORT de `__dsfrDataCache` et les range
  dans `__dsfrDataStale`, avec `loadedAt` (date du dernier chargement réussi), `since` (premier échec),
  `cause` (barème) et `originId`. Conséquence voulue : **le chemin par défaut ne rend plus rien**
  (`getDataCache(id)` → `undefined`), et le seul chemin qui rend ces lignes — `getLastKnownData(id)` →
  `{ data, loadedAt, stale? }` — les rend avec leur date. Un champ « périmé » posé à côté du cache
  aurait compté sur chaque lecteur pour être lu ; ce sont les lecteurs qui ne le lisaient pas que
  l'issue visait. Cycle de vie : posé par `dispatchDataError` ; GARDÉ par `dispatchDataLoading` (le
  nouvel essai efface l'erreur, pas le marquage — `isDataStale(id)` reste vrai) ; levé par
  `dispatchDataLoaded` (nouvelle date) ; purgé par `clearDataCache` (étape retirée du DOM) et par
  `dispatchDataIdle` (`require-where` qui repasse en attente n'est pas une panne). La `meta`
  (`__dsfrDataMeta`) n'est pas déplacée : la négociation d'une query la relit pendant la panne.
  **Par défaut, aucun afficheur ne rend ces lignes** : la proposition A de #1288 — donner un rendu
  de panne aux afficheurs qui n'en avaient pas — est le point suivant ; l'affichage « dernier
  relevé, daté », sur demande de l'intégrateur (proposition B), celui d'après.
- **Dire la panne partout** (#1288, proposition A) — sortir les lignes du cache ne suffisait pas : un
  afficheur qui garde SA copie continuait de la montrer. Quatre familles, une règle (aucune ligne du
  dernier chargement à l'écran sans être marquée, donc aucune) :
  `dsfr-data-a11y` ne lit plus `_sourceData` que par `_currentRows()` (vide tant que `_sourceError`) :
  tableau retiré, export sans effet, bouton `aria-disabled` relié à la phrase par `aria-describedby`,
  description `aria-describedby` de la cible réécrite. `dsfr-data-map-layer` gagne `onSourceError`
  (lignes lâchées, `_clearRendered()`) et `getSourceFailure()` ; elle prévient la carte depuis
  `updated()` (`_syncErrorWithMap`, même schéma que `_syncIdleWithMap`), et `dsfr-data-map._syncError()`
  choisit : plus aucune couche ne trace → `renderSourceError` centré dans le conteneur Leaflet
  (`.dsfr-data-map__error-host`, z-index 900 : sous les contrôles Leaflet, au-dessus des volets) ;
  une autre trace encore → ligne `.dsfr-data-map__layer-status`, sœur du conteneur, mise à jour en
  place. La carte rejuge à chaque `dsfr-data-map-layer-render` : un rendu peut finir après l'erreur.
  `PaginationController` distingue l'échec d'un CHANGEMENT DE PAGE (`_pendingPage` → `failedPage`,
  page et URL ramenées à la page affichée) de tout autre échec : dans le premier cas la liste et les
  fiches gardent la page et posent `renderPageLoadError`, dans le second elles lâchent `_data` et
  rendent `renderSourceError`. Pendant ce changement de page (`pageLoading` : `_pendingPage` posé, en mode serveur, #1305), le sablier ne remplace QUE les lignes (`renderPageLoading`, posé sur les lignes de la page précédente masquées en `visibility: hidden`) : compte, pagination et bouton focalisé restent, la page est annoncée par la région live de l'hôte. `dsfr-data-facets` et `dsfr-data-search` lisent `getError()` du mixin
  (`resolveFiltersUnavailable`) : contrôles `aria-disabled`, gestes arrêtés en phase de capture,
  compteurs masqués, sélection intacte. Textes : `unavailablePhrase` et `inlineCauseTitle`
  (`source-errors.ts`) composent avec les titres du barème, sans en écrire de nouveaux.
  **Pendant un nouvel essai** ces blocs n'ont pas de sablier : ils gardent leur rendu de panne, lu
  par `resolveSourceErrorKept` — `dsfr-data-loading` efface le registre, et une relecture sans lui
  perdrait `error-message`, l'origine, et reclasserait la cause avec le réseau du moment.
  Annonce : le tableau équivalent (s'il accompagne une cible) et les filtres ne sont jamais des
  régions live ; la carte l'est si aucun bandeau ne couvre la source ; la page refusée est dite par
  la région live que la liste avait déjà.
- **Dernier relevé, sur demande** (#1288, proposition B) — `stale-if-error="<secondes>"` sur la
  source : pendant une panne PASSAGÈRE de la MÊME requête, les afficheurs gardent leurs derniers
  chiffres, marqués « Non actualisé » et datés de leur relevé, jusqu'à la durée donnée. Sans
  l'attribut, le rendu est celui de A, à l'identique. ADR-158 n'est pas touchée : `getDataCache` et
  `getData()` rendent toujours vide, seuls les afficheurs lisent `getLastKnownData`. Cinq pièces :
  - **La consigne et l'empreinte voyagent par le registre** (`data-bridge.ts`). La source joint à son
    erreur `staleIfError` (`normalizeStaleIfError` : une durée finie et > 0, sinon rien) et
    `requestKey`, l'empreinte de l'appel — `_requestKey()`, lue AU DÉPART du fetch, qui ajoute à
    `_cacheFingerprint()` les regroupements délégués par commande. `dispatchDataLoaded` range
    l'empreinte des lignes (`__dsfrDataRequestKeys`) ; `dispatchDataError` les compare et écrit
    `sameRequest` dans l'état d'erreur ET dans l'entrée périmée (qui survit au nouvel essai).
    `relayedFrom` relaie les deux le long de la chaîne : un transformateur ne juge rien lui-même.
    Une ré-émission des mêmes lignes passe `{ reemit: true }` : ni date ni empreinte ne changent.
  - **Une règle, un seul endroit** — `utils/stale-reading.ts`, fonctions pures :
    `judgeStaleReading(known, now)` rend un `StaleReading` (`data`, `loadedAt`, `cause`, `originId`,
    `expiresAt`) ou la raison du refus (`sans-consigne`, `cause-durable` — exactement les causes où
    `retry` est faux —, `autre-requete`, `echu`, `rien-recu`). Le même fichier écrit tous les textes
    (`formatReadingMoment`, `readingSentence`, `readingFilename`…) : l'horloge est un paramètre.
  - **Le mixin lit et tient l'échéance** — `SourceSubscriberMixin._sourceStale`, jugé AVANT
    `onSourceError` à chaque échec, relu à l'abonnement (bloc monté pendant la panne) et à
    `dsfr-data-loading`, levé par un chargement réussi ou une attente. Une minuterie fait basculer
    le bloc seul au message de panne (`expiresAt`), et le relit à minuit (« aujourd'hui » devient
    une date). Hook `onSourceStale(reading | null)` : un hôte qui garde sa copie des lignes la
    reprend du relevé, puis la lâche à l'échéance.
  - **Un gabarit commun** — `renderStaleNotice` (`status-templates.ts`) : étiquette, phrase,
    `<time datetime>`, « Réessayer » adressé à `reading.originId` (pendant l'essai le registre
    d'erreur est vide) qui dit « Nouvel essai en cours… », « Détails techniques ». Couvert par un
    bandeau : ni bouton, ni détail, ni `role`. Le KPI, la carte et le tableau équivalent composent
    leur propre forme avec les mêmes pièces (`resolveStaleNotice`, `renderReadingTime`,
    `renderStaleBadge`). Le bandeau lit la même règle sur la source d'ORIGINE et change de titre.
  - **Un calcul refusé pendant la panne retire le relevé** — `markStaleSuperseded` : un attribut
    d'un transformateur qui change (`willUpdate`), ou une émission refusée hors de l'arrivée d'une
    entrée (`_deliveringInput`), veut dire qu'on lui demande autre chose ; son dernier résultat ne
    s'affiche plus comme « relevé », et l'aval est prévenu (erreur relayée avec `superseded`, ou
    chargement si un essai est en vol). Le rechargement de l'AUTRE entrée d'une jointure ne marque
    rien.
  Par afficheur : le KPI garde son chiffre (ni seuil, ni tendance, ni lignes complémentaires) ; le
  graphique rend la mention puis `_renderChart()`, et pose `dsfr-data-chart--stale` sur l'hôte ; la
  liste et les fiches reprennent leurs lignes (`PaginationController.onStale` : la page n'est pas
  ramenée à 1) et neutralisent pagination et tri SERVEUR ; le répéteur garde ses lignes sous la
  mention — et, sans relevé ou à son échéance, les LÂCHE (`onSourceError` → `_clearRows`, ids
  scopés compris) : il les gardait sous le message de panne jusqu'à cette version ; le tableau équivalent lit
  `_sourceStale.data`, rend sa légende visible et date le nom du fichier ; la couche de carte garde
  ses formes (`getSourceStale()`, `getSourceFailure()` rend alors `null`), la carte pose
  `dsfr-data-map--stale` et une ligne d'état datée. Mesuré par `e2e/dernier-releve.spec.ts`
  (horloge `page.clock`, contrastes sur les pixels peints, clair et sombre), gardé par sept
  contrôles de donnée (`releve-*`, `export-date`).
- **Les lecteurs, un par un** (#1272) — `SourceSubscriberMixin` : rien au cache, erreur relue au
  registre ; ni erreur ni lignes mais `isDataStale` → un nouvel essai est en vol, le bloc monté à cet
  instant est en chargement. `TransformerMixin` : au branchement, l'erreur de l'amont est relue au
  registre et relayée (`relayedFrom`) — une query montée après la panne n'était ni en erreur ni muette,
  elle relisait l'ancien jeu ; à l'émission, `emitTransformedData` REFUSE tant qu'une entrée est en
  erreur ou périmée (`_unusableInput`). Ce second verrou est le seul qui tienne pour les hôtes qui
  gardent leur copie des lignes (`_rawData` de query, les deux côtés de join, les parts de concat) :
  le rechargement de l'AUTRE entrée d'une jointure relançait le calcul et `dispatchDataLoaded` effaçait
  l'erreur. `dsfr-data-source` : `getData()` et les ré-émissions de commande dédupliquée (#276) passent
  par `_hasCurrentData()` — une commande sans effet ré-émettait l'ancien jeu en pleine panne.
  `ScopeEmitter` (`scopes` de display / repeat) : même relevé du registre, erreur des ids scopés
  relayée avec l'origine. `numeric-field-mismatch` et `_fieldMissingOn` de `dsfr-data-context` ne
  jugent plus la forme d'un jeu périmé (cache vide → « inconnu »). Les `getData()` publics rendent
  vide quand `isStale()`. Un transformateur ré-émet avec `loadedAt` = date de son entrée la plus
  ancienne : recalculer ne rajeunit pas des lignes.
- **Corps d'une réponse refusée** (#1272) — `utils/http-error.ts` (`httpError`, `releaseBody`). La
  source et les adaptateurs ne lisaient pas le corps d'un 404 ou d'un 503 : la requête restait ouverte
  pour le navigateur. Mesuré dans `npm run verif` : un geste suivi d'une panne faisait attendre
  `networkidle` jusqu'à l'expiration du test (90 s) ; corps abandonné, 1 s. Tout `!response.ok` de
  `adapters/` et de `dsfr-data-source.ts` passe par l'un des deux (`cancel()`, pas `text()` : rien
  n'est téléchargé pour être jeté).
- **Bloc** — `renderSourceError(classe, error, sourceId)` lit le registre : encart neutre (styles en
  ligne, qui l'emportent sur le rouge de la classe `__error` de chaque composant sans la toucher),
  `role="status"`, « Détails techniques » repliés.
- **Bandeau** — `<dsfr-data-source-status>` se déclare par `registerStatusBanner(source)`
  (`window.__dsfrDataStatusBanners`, compteur par source, `*` = toutes). Un bloc dont l'origine est
  couverte (`isSourceCoveredByBanner`) ne rend ni bouton ni `role` : la panne est annoncée une fois.
  L'apparition ou le départ d'un bandeau émet `dsfr-data-status-coverage` (événement interne, HORS de
  `DATA_EVENTS` — ce dernier est aligné clé pour clé sur le collecteur de diagnostic), que
  `SourceSubscriberMixin` écoute pour redessiner les blocs en erreur. Le bandeau écoute le bus sur
  `document` (il suit TOUTES les sources) : pas de `subscribeToSource`, réservé aux mixins.
- **Forme compacte du KPI** (#1222) — `dsfr-data-kpi` ne passe plus par `renderSourceError` : le
  gabarit commun doublait la hauteur d'une tuile. `_renderUnavailable` rend « — » (`aria-hidden`) à la
  place du chiffre, le libellé, et la phrase `compact` du barème (ou `error-message`). Les deux formes
  lisent le registre par la MÊME fonction, `resolveSourceError` (`status-templates.ts`) : cause, bouton,
  lien et couverture par un bandeau ne peuvent pas diverger. Couvert par un bandeau, le KPI n'a ni
  bouton, ni lien, ni détail. Les autres afficheurs gardent le gabarit complet. La hauteur est mesurée
  par `e2e/kpi-source-en-panne.spec.ts` (140 px, bureau et 375 px). Les autres blocs en panne
  (tableau équivalent, carte, pagination serveur, filtres) sont mesurés par
  `e2e/panne-partout.spec.ts` (#1288), dans le même job `e2e-layout` ; la tuile qui montre un
  relevé (`stale-if-error`) l'est par `e2e/dernier-releve.spec.ts`, aux mêmes 140 px.
- **Un bloc monté APRÈS la panne** (#1222) — `SourceSubscriberMixin` relit le registre d'erreur à
  l'abonnement, comme il relit `isDataIdle`. Depuis #1272 le cache ne porte plus les lignes d'une
  étape en panne : sans ce relevé, le bloc tardif ne montrerait plus l'ancien chiffre, mais resterait
  vide au lieu de dire la panne.
- **Lien vers la page des données** (#1222) — attribut `source-page` de la source, porté par le registre
  (`sourcePage`, relayé le long de la chaîne comme `userMessage`). Filtré par `safeSourcePage` : `http(s)`
  ou relatif, schéma lu par l'analyseur d'URL. Rendu pour la SEULE cause `donnees-introuvables`
  (`sourcePageFor`), dans le bandeau s'il couvre la source, sinon dans le bloc. Aucune dérivation depuis
  `base-url` / `dataset-id` / `resource`, et jamais `attemptedUrl` (adresse d'API, ou du relais).
- **Relance** — commande `{ reload: true }` adressée à `originId` (`requestSourceRetry`). La source
  l'écoute dans tous ses modes ; les autres commandes gardent leur garde (paginée, serveur ou
  adaptateur). Relance automatique : écouteur `online` sur `window`, une fois, seulement si la cause
  enregistrée est `hors-connexion` — jamais sur 429.

### 3.5.1 Modeles de hauteur des editeurs deux-volets (#613)

`<app-layout-builder>` expose un attribut `mode` plutot que de laisser les
apps surcharger ses classes internes :

| Mode | Comportement | Apps |
|---|---|---|
| `page-scroll` (defaut) | la page defile, colonne DROITE epinglee | Studio |
| `fullscreen` | deux colonnes a defilement interne, page figee | Builder |
| `sticky-left` | colonne GAUCHE epinglee, DROITE qui defile | Playground |
| **empile (<= 900 px)** | colonnes a plat, la page defile, **rien n'est epingle en haut** | toutes |

**Pourquoi** : trois apps stylaient `.builder-layout-container/-left/-right`,
des classes NON contractuelles. Le Playground avait du empiler des
`!important` pour inverser le sticky ; Builder et l'ancien Assistant IA maintenaient
deux fois la meme surcharge. Un changement du composant les cassait en
silence.

- `fullscreen` exige cote app un `body` de hauteur fixe en `overflow: hidden`.
- La hauteur de la colonne gauche en pile verticale se regle par la propriete
  PUBLIQUE `--app-layout-left-stacked-height` (le Playground y met `50vh`).
- **Carto** et **Dashboard** n'utilisent pas ce layout : canevas plein ecran a
  rail + volet unique pour l'une (#1088 : un rail ouvre UN des trois volets
  Carte / Couches / Elements, pose a cote de la carte et non plus par-dessus ;
  `apps/builder-carto/src/volets.ts`, classe `carto-panel--collapsed` partagee
  avec l'adaptateur de l'assistant), editeur en grille pour l'autre. Exceptions
  legitimes, non harmonisees.

**Invariant d'epinglage** — `--app-header-h` a DEUX usages de nature
differente, et les confondre a coute un defaut visible :

- en **hauteur** (dans un `calc`) il est inconditionnel et sans danger ;
- en **decalage d'epinglage** (dans un `top:`) c'est une valeur DERIVEE, qui
  n'a de sens que la ou l'en-tete est lui-meme epingle. Elle doit porter la
  garde `PINNED` de `packages/app-ui/src/chrome-breakpoints.ts`.

`app-action-bar` s'ancrait a `top: var(--app-header-h)` SANS media query : sur
telephone la barre de titre restait clouee a 189 px du haut pendant que son
referent sortait de l'ecran, avec 189 px de contenu defilant au-dessus d'elle.
`docs/ux/actions.md` exigeait deja l'inverse — la specification etait juste,
c'est le code qui s'en ecartait.

**Deux seuils, deux natures** : `STACK_MAX_PX` = 900 px gouverne l'empilement
des colonnes ET tout epinglage haut ; `47.99em` gouverne le chrome mobile
(actions fixees en bas, rail du volet). Descendre les actions a portee de
pouce est un choix de largeur de main, pas d'epinglage : les deux seuils ne
doivent pas etre fusionnes. Entre 768 et 900 px l'en-tete etait epingle sur
une page qui defilait — un telephone en PAYSAGE (844x390) tombe dans cette
bande, et c'est le seul endroit du produit ou le defaut etait litteral.

Verrouille par `tests/apps/app-ui/layout-modes.test.ts` (les apps ne stylent
plus les entrailles du composant), `tests/apps/app-ui/chrome-mobile.test.ts`
(les deux epinglages partagent le seuil) et `e2e/mobile-chrome.spec.ts` (rien
n'est epingle en haut sur telephone, en portrait comme en paysage).

### 3.6 Diagnostic du pipeline — le collecteur de trace (#602)

**La propriete qui rend ce chantier possible** : le bus de §3.5 est **plat, global et public**. Chaque etape emet sous son propre `id` via `dispatchDataLoaded`, et `window.__dsfrDataCache` tient une `Map<sourceId, data>` — la sortie de *chaque* etape, en permanence. **Un seul `document.addEventListener` voit donc passer l'integralite du pipeline d'une page, sans modifier un seul composant.**

`packages/shared/src/debug/` exploite cette propriete :

| Module | Role |
|---|---|
| `events.ts` | Les 4 noms du bus, **dupliques** depuis `DATA_EVENTS` |
| `graph.ts` | Topologie depuis le DOM (`id` / `source`, `left`+`right` pour join) |
| `summarize.ts` | Resume borne : compte, champs, 5 lignes d'echantillon |
| `recorder.ts` | Journal ordonne + etat par etape + quiescence |
| `format.ts` | `formatTrace()` — le rendu texte francais |
| `frame.ts` | Rattachement a une iframe d'apercu |
| `mount.ts` | Montage du volet en un appel |
| `journal.ts` | Journal reseau et console (#994) : enveloppes, tampons, drainage, `masquerUrl` |
| `installer-journal.ts` | Module a effet de bord : pose le journal dans le document courant |

#### Couplages non-evidents

- **La duplication des noms d'evenements est deliberee.** Le collecteur doit tourner **sans** `packages/core` (script autonome injecte sur une page tierce, #608) ; importer core ferait entrer tout un bundle dans un outil de diagnostic, et inverser la dependance creerait un cycle. Garde-fou : `tests/debug/alignment.test.ts` casse si un nom derive **ou** si un nouveau composant utilise `TransformerMixin` / `SourceSubscriberMixin` sans etre declare dans `STAGE_ROLES`. Le scan lit le decorateur `@customElement`, pas le nom de fichier.
- **Le collecteur garde SA copie des donnees.** `TransformerMixin.disconnectedCallback` appelle `clearDataCache(this.id)` : une etape retiree du DOM perd son entree de cache. S'appuyer sur `__dsfrDataCache` ferait disparaitre la trace au moment precis ou on en a besoin.
- **La quiescence exige silence ET aucune etape en chargement.** Il n'existe aucun evenement « le pipeline a fini », et une commande remontante peut relancer la chaine bien apres le dernier evenement. `waitForQuiescence()` rend `false` au plafond plutot qu'un faux calme.
- **Une etape en echec invalide ses donnees.** Sans ca, l'aval rapporterait le compte du dernier succes et un afficheur se dirait « alimente » sous une source tombee — le faux calme, applique a l'erreur. Ce que la bibliotheque garde en memoire (#1272) est releve a part, dans `StageState.stale` (`{ loadedAt, rows? }`, depuis `lastLoadedAt` de l'evenement) : pose a l'erreur, garde pendant le nouvel essai, leve au chargement reussi ou au retour en attente. La regle `pipeline/lignes-perimees` (`constats.ts`) en fait une RESERVE (`info`) sur l'etape en panne, et un AVERTISSEMENT sur une etape qui a emis APRES l'echec de son amont encore en panne (ordre lu dans `trace.events`) — ce qu'aucun transformateur de la bibliotheque ne fait plus, mais qu'un composant tiers ou une version anterieure observee par le bundle autonome fait encore, en se disant « chargee ». `formatTrace` et `diagnostic-tools.ts` le disent a l'etape.
- **`Trace.order` porte l'ordre topologique.** `states` est un objet nu : JavaScript y range les cles entieres AVANT les autres, donc des ids numeriques inverseraient la lecture.
- **`formatTrace()` est la fonction pivot.** Une seule implementation, consommee a l'identique par « Copier le diagnostic », « Demander a l'assistant » et l'outil `trace_pipeline` de la boucle agentique. Ce que l'utilisateur voit et ce que l'assistant recoit sont le **meme objet**.
- **Le module est lib-safe mais hors des bundles publies.** Exporte depuis les DEUX barrels de `shared` (`index.ts` ET `lib.ts`), parce que l'entree autonome `packages/core/src/index-debug.ts` en depend et que la frontiere #319 interdit a `core` le barrel racine. Aucun COMPOSANT ne l'importe : il n'entre donc dans aucun des six bundles publies. Verrouille par `tests/debug/standalone-bundle.test.ts`, qui grepe les bundles **et** verifie qu'aucun fichier de `components/` ne reference le collecteur — la seconde moitie attrape la regression avant meme le build.

#### Journal reseau et console (#994, ADR-143 §3)

Le bus ne dit pas ce que seuls les outils de developpement montraient : la requete reellement partie (URL apres proxy, methode, statut, duree, type, taille, erreur) et ce que la page a crie en console. `journal.ts` le capture dans deux tampons plafonnes a 500 entrees (la plus ANCIENNE evincee), `window.__dsfrDataNet` et `window.__dsfrDataConsole`, et `Trace` gagne `reseau: EntreeReseau[]` et `console: EntreeConsole[]` (champs requis, vides par defaut).

- **Deux poses, un seul tampon.** Iframe d'apercu : `journalScript()` (ES5), dans la MEME balise que `earlyBufferScript()` — donc uniquement sous `debug: true`, jamais dans le code exporte. Meme document (Carto, Pipeline) : `import '@dsfr-data/shared/debug/installer-journal'` en **premiere** ligne du `main.ts` — les modules ES s'evaluent dans l'ordre des imports, plus bas il manquerait les requetes du demarrage. Les deux implementations ne partagent pas de code : `tests/debug/journal.test.ts` execute chaque cas sur les DEUX.
- **Drainage en PULL.** `DataflowRecorder.snapshot()` vide les tampons de `doc.defaultView` et garde sa copie : un `console.warn` seul n'emet rien sur le bus, seul le pull le rattrape. `frame.ts` et le mode `liveRoot` n'ont rien de specifique a faire.
- **Enveloppe transparente.** `fetch` rend LA MEME promesse (meme resolution, meme rejet) ; aucun corps lu (ni `json`, ni `text`, ni `clone`), seuls `content-type` et `content-length` de la reponse. `PerformanceResourceTiming` complete duree et taille au drainage, jamais le statut. Un CORS n'est vu qu'en `TypeError: Failed to fetch`, indiscernable d'un hote injoignable.
- **Masquage.** Aucun en-tete de requete n'est conserve (un `Authorization` ne peut pas fuir). Les URL sont BRUTES dans le tampon ; `formatTrace` appelle `masquerUrl` : `token|apikey|api_key|key|access_token` → `***` (nom exact), et sous `redactValues` l'URL est reduite a hote + chemin.
- **Exclusions** (`JOURNAL_EXCLUSIONS`) : le chemin `…/beacon` (pas `BEACON_BASE_URL`, qui est aussi la base du proxy) et les appels same-origin `/api/*` de l'app (auth, stockage, favoris : pas du trafic de pipeline, et porteurs du jeton de session).
- **`sideEffects`.** `packages/shared/package.json` declare `installer-journal` a effet de bord (le paquet etait `sideEffects: false`, qui ferait elaguer l'import nu au build) et expose `./debug/*` : `tsc` suit `exports`, Vite l'alias `src` (§12).

#### Ce que le bus publie pour le diagnostic (#603)

Trois champs **optionnels**, purement diagnostiques, ajoutes sans toucher au message des `Error` :

- `attemptedUrl` sur `dsfr-data-error` — l'URL reellement appelee, proxy applique. Le diagnostic de #598 (`fetch-diagnostics.ts`) est volontairement **console-only** pour ne pas deverser un paragraphe dans l'UI ; ce champ le rend exploitable par une interface.
- `origin` sur `dsfr-data-source-command` — le bus etant plat, une trace ne pourrait sinon pas dire *qui* demande une delegation. Renseigne par `TransformerMixin` (relais aval → amont), `dsfr-data-query`, `-search`, `-facets`, `-context`, `-map-layer` et `PaginationController`.
- `dsfr-data-query.getDelegation()` — quelles operations tournent cote serveur. Un `group-by` non delegue s'execute sur les seules lignes rapatriees : des totaux justes en apparence, faux en realite.
- `dsfr-data-normalize.getComputedColumns()` (#671) — les colonnes derivees par `compute` avec la valeur de la premiere ligne. Meme doctrine que `getSkippedCount()` des afficheurs (#648) : `graph.ts` lit une methode publique du composant rehausse (`StageNode.computedColumns`), `formatTrace` rend « calculees (compute) : solde = 1100, … » (noms seuls sous `redactValues`). Le bus transporte les lignes, pas la provenance des colonnes : sans ce hook, un recodage resterait une boite noire.
- `dsfr-data-map-layer.getStackedPositions()` (#770) — une couche ponctuelle dont les points s'empilent (au plus deux positions distinctes, au moins dix points par position) : colonne de geolocalisation constante ou mal jointe. Rien n'y est « ignore », `getSkippedCount()` vaut 0 : sans ce hook la couche se declare complete en montrant un point. Meme doctrine (`StageNode.stackedPositions`, une alerte dans `summarizeTrace`).

#### Une meta honnete sur les plafonds silencieux (epic #693)

Les chiffres faux plausibles du banc d'essai venaient tous d'un plafond muet : `max-records`, `limit` de query, page serveur, jointure partielle. Quatre champs de `PaginationMeta` (`data-bridge.ts`, dupliques dans `BusPaginationMeta`) les rendent lisibles par le volet, sans attribut d'affichage ad hoc :

- **`truncated`** (#658) — pose par la source en fetchAll quand `total > data.length`, ou quand l'adapter ODS ou Tabular signale une page pleine au plafond sur un regroupement (total inconnu, #641, #1027 : `FetchResult.truncated`). Pose aussi par query quand `limit` a tranche. `formatTrace` nomme la cause en lisant les attributs du noeud (`limit` ou `max-records`, ajoutes a `SHAPE_ATTRS`).
- **`total` pre-limite** (#659) — `dsfr-data-query.transformMeta` republie `total` = lignes avant `limit`, **sauf en pagination serveur** ou le total serveur est conserve : list/display paginent dessus, le remplacer par la taille de page casserait leur pagination. Sans meta amont (source inline), la query publie quand meme ses comptes via le hook `transformerOwnMeta()` du mixin (defaut null, comportement historique des autres transformateurs). Consommateurs : le warn `count` de `dsfr-data-kpi` et `value="meta:total"`.
- **`join`** (#660) — `performJoinWithStats` (shared) compte `leftMatched/leftTotal/rightMatched/rightTotal` independamment du type ; `dsfr-data-join` le pose dans sa meta et l'expose par `getJoinStats()`. Alerte sous `JOIN_MATCH_ALERT_RATIO` (50 %) — meme seuil dans `formatTrace`, `summarizeTrace` et le volet. Les cles sont comparees en chaine, sans trim (`201` = `"201"`, `"0201"` ≠ `"201"`).

- **`caveats`** (#1233, #1242) — reserves posees par une ETAPE sur un resultat ABOUTI dont elle sait qu'il est possiblement faux, ou obtenu par un repli, sans erreur ni troncature pour le dire. Cinq viennent d'un adapter (`FetchResult.caveats`, relaye par `_publishFetchAllMeta` et `_publishPageMeta`) : `unstable-sort` (tri laisse a l'API sur plusieurs pages sans ordre total — Tabular, chargement tronque ou pagination serveur), `unstable-pagination` (#1274 : pagination par decalage gardee sans ordre total, avec ou sans tri — Opendatasoft, quand la cle de departage est refusee ou ne peut pas s'ecrire), `repeated-rows` (#1279 : CONSTATE et non suppose — des lignes sont revenues d'une page a l'autre d'un chargement que l'adaptateur ne peut pas ordonner ; INSEE Melodi, chargement de plus d'une page), `in-values-dropped` (liste `in` / `notin` partie au serveur avec une valeur qu'il ecarte) et `in-quoted-refused` (l'API a refuse la liste entre guillemets : clause calculee sur place en chargement complet, envoyee nue en pagination serveur). Une vient de `dsfr-data-query` (`transformMeta`) : `aggregate-on-page`, regroupement calcule sur la seule page d'une source en mode URL `paginate`. Lu par la regle `pipeline/reserve-serveur` (`constats.ts`), `formatTrace` et `diagnostic-tools.ts`. Un avertissement console seul ne se voit pas a l'ecran : c'est ce champ qui porte le constat jusqu'au volet.

Un transformateur qui republie la meta amont doit **retirer `truncated`** (query, join le font) : ce champ decrit l'etape qui l'a pose, pas celle d'apres. Les `caveats` de l'AMONT sont retires pour tous par `TransformerMixin.emitTransformedData`, avant `transformMeta` : un transformateur ne publie que les siens (#1242).

### 3.7 Diagnostic hors des apps : bundle autonome et MCP (#608)

Deux surfaces supplementaires, pour atteindre le code **la ou il vit**.

**`dsfr-data.debug.js` — 15 Ko, opt-in.** Le collecteur n'a besoin de rien de
la bibliotheque (bus sur `document`, cache sur `window`) : une balise
`<script>` suffit donc a diagnostiquer n'importe quelle page utilisant
dsfr-data, **y compris en production, sans rebuild ni modification de la
page**. Entree de build SEPAREE (`packages/core/src/index-debug.ts`, format
UMD pour qu'un marque-page puisse la charger), jamais fusionnee aux trois
bundles publies — un outil d'atelier n'a rien a faire dans le poids d'une
page gouvernementale. Verrouille par `tests/debug/standalone-bundle.test.ts`,
qui grepe les bundles publies ET verifie qu'aucun composant du coeur
n'importe le collecteur.

Marque-page :

```js
javascript:(function(){var s=document.createElement('script');s.src='https://VOTRE-DOMAINE/dist/dsfr-data.debug.js';document.body.appendChild(s)})()
```

Sur une page tierce il n'y a pas de tampon precoce : le collecteur arrive
apres le pipeline et reconstitue l'etat depuis `__dsfrDataCache` — et, pour
les etapes EN PANNE, depuis le registre d'erreur `__dsfrDataErrors`
(`readErrorSnapshot`, #1272) : leurs lignes ne sont plus au cache courant, ou
ce releve les declarait « chargees » sur le jeu d'avant la panne. On perd la
chronologie — d'ou le bouton « Recharger » de l'incrustation, et l'avertissement
qu'elle affiche quand la trace a du etre reconstituee.

**Outil MCP `diagnose_widget_code`.** Analyse STATIQUE, sans execution :
attribut inconnu ou deprecie, balise inexistante, id manquant sur un
composant qui reemet, amont declare mais absent, id duplique. Moins riche que
le collecteur — elle ne verra jamais qu'une source renvoie zero ligne — mais
elle s'utilise dans l'editeur.

L'autorite est `custom-elements.json`, **genere depuis le code** : une liste
d'attributs ecrite a la main deriverait et le linter finirait par signaler
des attributs valides.

⚠️ **`mcp-server/` est hors des workspaces npm** et publie separement : il ne
peut importer aucun module du monorepo. `lint-markup.ts` ne doit donc
contenir AUCUN import — le contrat des composants lui est passe en
PARAMETRE — et il est copie par le build
(`build:lint-markup`, `build:component-contract`, integres a `build:skills`).
Meme mecanisme et meme contrainte que `ia/skill-matching.ts`, avec les memes
tests-gardes (`tests/mcp/lint-markup.test.ts`).

**Enumerations et bloc « composant libre » (#1111).** Le manifeste ne porte que
le texte du type d'un attribut, souvent un alias (`PopupMode`) :
`build:component-contract` relit ces types dans le code avec le verificateur de
TypeScript et donne au contrat les valeurs des unions FERMEES (`enums`). Le lint
en tire `balisage/valeur-invalide`. Le Studio IA valide son bloc
`kind: "component"` (`apps/studio/src/composant-libre.ts`) avec ce meme moteur,
sur le HTML que l'export emettra ; le schema de l'outil (liste des balises) est
engendre depuis le meme contrat. L'export (`generateComponentHTML`) ne fait
confiance a rien : balise `dsfr-data-*`, pas de gestionnaire `on*`, valeurs et
`<template>` filtres (`nettoyerGabarit`) puis echappes — un tableau de bord est
relu depuis un stockage partage.

**Attributs-champs (#1141).** Un attribut qui designe un champ des donnees porte
le tag JSDoc `@champ <grammaire>` sur sa propriete (`nom`, `liste`, `liste-alias`,
`pipe-alias`, `clauses`, `paires`, `chemin`, `expression` — voir `FieldAttrKind`).
Le plugin `champsDesDonnees` de `custom-elements-manifest.config.mjs` le reporte
sur l'attribut du manifeste (`"champ": "liste"`) ; `build:component-contract` en
tire `fields` dans le contrat ET le fichier genere
`packages/shared/src/debug/field-attrs.generated.ts`, qui EST `FIELD_ATTRS`
(controle des champs de la trace, attributs de forme du graphe). Une seule
source : le JSDoc. Test-garde `tests/debug/champs-marques.test.ts` : tout attribut
du manifeste qui ressemble a un champ (`…-field(s)`, `group-by`, `sort`…) est
marque ou exclu avec sa raison (`ATTRIBUTS_CHAMP_NON_MARQUES`, `field-check.ts`).
Le bloc libre du Studio verifie ces champs ETAPE PAR ETAPE
(`verifierChampsLibres`) : contre les cles de la source chargee, a travers les
filtres qui conservent le schema (search sans `highlight`, facets, query sans
`group-by` ni `aggregate`), et contre la sortie qu'a OBSERVEE la derniere trace
de l'apercu pour un pivot, une agregation, une jointure — reprise seulement si
l'etape y est ecrite a l'identique (attributs de forme et amonts). ⚠️ Couplage :
la fraicheur se lit sur `SHAPE_ATTRS ∪ FIELD_ATTRS` ; un attribut qui renomme ou
cree des colonnes doit y figurer (`labels` du pivot, `fold`/`lowercase-keys` du
normalize), sinon une trace perimee peut faire refuser un bloc correct. Une sortie
inconnue (etape pas encore calculee, banc sans apercu) n'est JAMAIS une cause de
refus : la lecture est rendue au modele comme « non verifiee », `run_and_trace`
la tranche apres rendu (`fieldIssuesByNode`).

**Pagination serveur d'une liste libre (#1141, ADR-109).** Une `dsfr-data-list`
de bloc libre qui lit DIRECTEMENT une source, avec `pagination` > 0 et sans
`search`, `filters`, `export`, `context` ni `refine-on-click`
(`LISTE_LIBRE_JEU_ENTIER`), compte comme la liste guidee dans
`collectSourceConsumers` : seule lectrice d'une source a adaptateur, la source
recoit `server-side` et la liste `server-sort`. Derriere un pivot ou une
agregation client, c'est impossible par nature (le pivot lit le jeu entier) ;
le compte-rendu de l'outil le dit au modele (`notesPagination`).

### 3.8 Le volet Diagnostic (app-ui)

`app-diagnostic-panel` a **deux formes**. C'est un **tiroir bas** dans l'app sans assistant contextuel (Studio). Dans les cinq apps qui ont les deux (Builder, Carto, Tableau de bord, Pipeline, Playground), c'est un **onglet « Diagnostic » du panneau de l'assistant** (2026-09-23) : `mountAssistant({ diagnostic: monte.panel })` appelle `integrerDiagnostic()`, qui pose l'attribut `integre` et deplace le volet dans l'onglet. Le rail disparait, `--app-diagnostic-h` est publie a `0px` (des feuilles d'app le lisent avec un repli de 2.25rem), les regles `body:has(app-diagnostic-panel:not([integre]))` ne reservent plus rien, et la languette de l'assistant porte le seul compteur de constats. `toggle()` garde son sens : l'assistant ecoute `diagnostic-toggle` et ouvre, ou referme, son onglet ; le bouton `#diagnostic-btn` et « Voir le detail » passent donc par le meme chemin. Le panneau masque peut taire une region `aria-live` : integre, le volet emet `diagnostic-annonce` et l'assistant rend l'annonce hors du panneau. Le choix initial du tiroir plutot que d'un onglet d'apercu tient toujours : `app-preview-panel` n'existe que dans 3 apps quand `app-action-bar` en couvre 7, et `docs/ux/actions.md` §1 pose qu'« un onglet n'est pas une action ».

- **Le rail replie porte le resume** (`3 etapes · 100 → 8 lignes · 1 alerte`). Un etat ferme qui n'informe pas ne serait jamais ouvert.
- **Quatre onglets** : Constats (#1001 ; onglet ouvert quand un constat non-info existe, sinon Flux — jamais une page blanche), Flux (delta par arete), Champs (matrice champ × etape), Journal (chronologie, commandes remontantes, URL effective).
- **Une seule source de pannes (#1001)** : la propriete `constats`, posee par `mountDiagnosticPanel` a chaque trace (`evaluerConstats(trace, contexte, regles)`, option `constats` ; defaut : regles generiques). Pastille du rail (constats non-info), compte d'alertes, marqueurs des cartes d'etape et onglet Constats la lisent toutes ; le volet ne recalcule plus rien. « Me montrer » emet `constat-montrer { repere, constat }` (premier repere) ; l'app le resout (`onMontrer`, #1005). Arrivee d'une erreur : annonce `aria-live="polite"`, jamais d'ouverture spontanee ni de deplacement du focus (ADR-143 §7). `MountedDiagnostic.constats()` rend la derniere evaluation sans la refaire.
- **Deux modes** : `live` (observe une iframe) et `rapporte` (affiche une trace transmise). Le second existait pour l'ancien Assistant IA, qui dessinait avec `@gouvfr/dsfr-chart` en direct, sans composant dsfr-data, donc sans trafic sur le bus ; passe en mode live avec #609, il est retire depuis (#1081).
- **Piege de superposition** : sous 768 px, c'est `.app-action-bar__actions` — et non l'hote `app-action-bar`, qui reste dans le flux — qui passe en `position:fixed; bottom:0; z-index:800`. La description inverse figurait ici depuis #539 et explique vraisemblablement pourquoi l'epinglage sans garde de l'hote a survecu si longtemps : on croyait la barre deja fixee en bas. Le volet s'ancre a `bottom: var(--app-action-bar-fixed-h)` et reste en `z-index:780`. Il publie sa hauteur dans `--app-diagnostic-h`, et sa regle de `padding-bottom` sur `body` utilise une double `:has` pour depasser en specificite celle de la barre d'actions — sinon le gagnant dependrait de l'ordre d'injection des feuilles.
- **Empilement du mobilier bas** (du plus haut au plus bas) : raison de desactivation > rail du volet > barre d'actions fixe. Depuis que l'hote n'est plus un contexte d'empilement en mobile, `.app-action-bar__reason` (fixe, z-800, meme bande que le rail) le RECOUVRAIT et rendait son bouton inatteignable ; elle est reempilee au-dessus dans le bloc mobile de `app-diagnostic-panel`.
#### Le panneau Assistant qui cohabite avec le volet (#1011, ADR-143)

`app-assistant` est un **volet latéral droit en surimpression** au-dessus de l'aperçu (arbitrage du 2026-09-23 : un panneau d'aide qu'on ouvre et réduit, pas une zone de travail), dans le format des assistants de `proto-ecosysteme-sircom` et `proto-catalogue-donnees` : avatar, bulles, état vide à trois suggestions au plus (une suggestion remplit le champ sans l'envoyer), trois points, saisie en pilule, pied de panneau. Le panneau est un `role=dialog` non modal avec un fil `role=log`.

- **Empilement.** Le panneau a un `z-index` de 770 : SOUS le tiroir Diagnostic (780), SOUS la barre d'actions épinglée (775) et l'en-tête (776), dont les menus (« Plus d'actions », Mon espace, sélecteur d'app) sont enfermés dans leur contexte d'empilement — à 700, « Plus d'actions » s'ouvrait sous le volet et `#diagnostic-btn` devenait inatteignable. Avec un tiroir, quand le Diagnostic s'ouvre, l'assistant se réduit (`diagnostic-toggle`) ; ouvrir l'assistant ne ferme jamais le Diagnostic. Intégré, le Diagnostic est un onglet du panneau (§3.8). En-tête du panneau sur une ligne (titre, onglets, actions ; sous-titre en `fr-sr-only`) ; « Me montrer un réglage : Dire · Guider » sous le champ de saisie, **Guider par défaut** (`getReperageMode()`, arbitrage du 2026-09-23). Le bas du panneau s'arrête à `calc(--app-action-bar-fixed-h + --app-diagnostic-h)` : il ne recouvre jamais le rail ni la barre d'actions fixe. Le haut commence au bas de la barre d'actions, mesuré par `app-action-bar` et publié dans `--app-action-bar-bas` (ResizeObserver, défilement, redimensionnement) : la barre et sa primaire restent cliquables volet ouvert. Sans `app-action-bar` (Sources), `mountAssistant` publie la même variable depuis la rangée d'actions du bouton (`closest('[data-zone]')`) ; sans rien de tout cela, le haut suit `--app-header-h`, uniquement sous `PINNED`. Une languette (`.assistant-lanceur`, `fr-icon-sparkling-2-line`) collée au bord droit, à mi-hauteur de la zone libre, ouvre aussi le volet : elle est masquée volet ouvert, porte la même pastille que `#assistant-btn` (conservé, repère `<app>.actions.assistant`), et reprend le focus à la réduction si c'est elle qui a ouvert. Sous 35.98em, elle devient une pastille ronde en bas à droite, au-dessus de `--app-action-bar-fixed-h` et `--app-diagnostic-h`. Sous 35.98em, le panneau devient une feuille plein écran, mais toujours au-dessus du mobilier bas. Sous 48em, la raison de désactivation de la primaire est masquée à l'écran tant qu'il est ouvert. Tout cela est testé dans `tests/apps/app-ui/chrome-mobile.test.ts`.
- **`mountAssistant()` vit dans `shared/ui`, pas dans `app-ui`** (même raison que `mountDiagnosticPanel`). Il porte toute la logique. `trouverRepere()` passe toujours en premier : si le repère est `trouve`, l'assistant appelle `montrer()` ; s'il est `ambigu`, il propose des boutons. `repondre()`, qui est injecté par l'app (#1014), n'intervient que si le résultat est `aucun`. Le guidage fonctionne donc sans clé. `packages/app-ui/src` n'importe ni `ia/transport`, ni `agent-loop`, ni `reperes-matching` (test-garde).
- **Repères hors registre (#1105).** Une app peut montrer des repères absents du registre (Playground : les lignes du code, `playground.ligne.<n>.<balise>[.<attribut>]`). Trois options de `mountAssistant` : `correspondanceHorsRegistre(question)`, consultée AVANT le modèle quand le registre ne trouve rien ou seulement un repère de `reperesEnglobants` (l'éditeur de code, trop vague quand une ligne répond) ; `libelleHorsRegistre(id)`, le filtre : un id hors registre, du modèle comme de la correspondance, n'est accepté qu'après `estIdRepere()` ET si l'app rend un libellé (la ligne existe dans le code courant, y porte cette balise et l'attribut nommé) ; `montrerHorsRegistre(id)`, qui le montre. Côté Albert, `ProfilAssistant.contexte(etat)` ajoute un bloc au prompt (jetons d'URL masqués) et ses ids à l'enum de `montrer` seulement (le plan pas à pas suit le registre). Le Playground y met un plan compact du code (60 balises au plus, valeurs raccourcies, `headers`/clés masqués) : `apps/playground/src/assistant/correspondance-code.ts`.
- **Annonces.** Les messages passent par le `role=log` du fil. Le chemin d'un repère montré passe par la région unique de `reperage.ts`. Le résumé des constats est rendu HORS du log, parce que le volet Diagnostic annonce déjà les nouvelles erreurs. Le panneau ne s'ouvre jamais spontanément : un constat ne fait bouger que la pastille `data-count` du bouton. L'état ouvert ou réduit est mémorisé (`dsfr-data-assistant-ouvert`), et une réouverture après navigation ne prend pas le focus.

#### Ou le volet est monte, et sous quel mode (#606)

| App | Mode | Racine observee |
|---|---|---|
| Playground, Builder, Studio, Dashboard | live / iframe | `iframe srcdoc` |
| Carto | live / meme document | `#map-canvas` |
| Pipeline | live / meme document | conteneur d'execution (`document.body`) |
| Sources, Favoris, Suivi | **non monte** | aucun pipeline dsfr-data |

Un ecart assume :

- **Sources** ne rend aucun pipeline (apercu en table HTML) : y monter un
  volet live afficherait toujours « aucun composant », ce qui est pire que
  rien. Il n'en a pas.

- **`mountDiagnosticPanel()` vit dans `shared`, pas dans `app-ui`.** Les apps chargent le chrome par une balise `<script>`, jamais par un `import` : importer `@dsfr-data/app-ui` depuis une app embarquerait une seconde copie du bundle et enregistrerait les composants deux fois. Le helper cree donc l'element par son nom de balise.

---

## 4. Architecture proxy

Albert n'autorise pas les requetes cross-origin depuis le navigateur : un proxy est necessaire. **Grist, cela depend du document** : `grist.numerique.gouv.fr` repond `access-control-allow-origin: *` (requete et preflight, verifie le 2026-12-04 sur un document public, endpoint `records` — une page tierce le lit en direct, sans proxy), mais n'autorise en preflight que les en-tetes `Content-Type` et `X-Requested-With` : une requete portant `Authorization` (document a cle) est refusee par le navigateur, et le proxy `/grist-gouv-proxy` reste la voie — avec la source publiee (ADR-165), qui garde la cle cote serveur. Grist SaaS (`docs.getgrist.com`) n'a pas ete remesure. `tabular-api.data.gouv.fr` et `api.insee.fr`, eux, repondent `access-control-allow-origin: *` (requete et preflight, verifie le 2026-10-03, AM-087) — leurs endpoints `/tabular-proxy` et `/insee-proxy` servent le cache et le quota de l'operateur, pas le CORS. **`proxy-url` ne relaie que les hotes de `RELAYED_HOSTS`** (`packages/shared/src/api/proxy.ts`) : pose sur une source dont l'hote n'y figure pas (portail Opendatasoft en mode adaptateur, URL quelconque sans `use-proxy`), il est sans effet et la source l'ecrit une fois en console (`_warnUnrelayedProxy`, AM-114, #1232) — le journal console le porte au volet Diagnostic (§3.6). Pour ces hotes-la, la voie est le **relais cachable** fourni par le site hote (`relay-url`, ADR-155) : un autre contrat, decrit en §4.5. Le systeme supporte deux modes de **détection runtime** (dev / prod), determines automatiquement par `getProxyConfig()` dans `packages/shared/src/api/proxy-config.ts`.

> ⚠️ Ne pas confondre les **3 modes runtime** (ci-dessous) avec les **3 dimensions d'URL** au build
> (app / embed / beacon), décrites en §4.3 et §12. Feature vault transverse :
> `~/Documents/Obsidian/30-Knowledge/Features/proxy-cors-3-dimensions.md` (ADR-026, ADR-036, ADR-030).

### 4.1 Mode developpement (Vite proxy)

En local (`localhost:5173`), le serveur Vite agit comme proxy inverse. Les routes sont definies dans `vite.config.ts` :

| Route locale          | Cible                                  |
|-----------------------|----------------------------------------|
| `/grist-proxy/*`      | `https://docs.getgrist.com/*`          |
| `/grist-gouv-proxy/*` | `https://grist.numerique.gouv.fr/*`    |
| `/albert-proxy/*`     | `https://albert.api.etalab.gouv.fr/*`  |
| `/tabular-proxy/*`    | `https://tabular-api.data.gouv.fr/*`   |
| `/cors-proxy`         | URL dynamique (header `X-Target-URL`), **bornee** |
| `/ia-proxy`           | URL dynamique (header `X-Target-URL`), **bornee** |

`getProxyConfig()` retourne `baseUrl: ''` (URLs relatives) dans ce mode.

Les deux routes a cible dynamique sont montees par `creerRelais` (`scripts/lib/garde-proxy.cjs`), qui applique en developpement la meme regle que nginx en deploiement — voir §4.4.

### 4.2 Mode production (proxy externe)

En production, les requetes sont dirigees vers le proxy nginx dont l'URL est configurable via la variable d'environnement `VITE_PROXY_URL` (build time). **[REQUISE au build]** — cette variable n'a pas de valeur par defaut dans la lib. Elle est injectee automatiquement par les scripts `deploy.sh` / `deploy-server.sh` a partir de `APP_DOMAIN`. Pour un build local hors scripts, la definir explicitement ou passer `DSFR_DATA_DEV_BUILD=1`.

`PROXY_BASE_URL` (dans `packages/shared/src/api/proxy-config.ts`) lit `VITE_PROXY_URL` au build time et sert de source de verite unique pour l'URL du proxy. `getProxyConfig()` retourne `baseUrl: PROXY_BASE_URL`.

> **Contrainte technique** : l'acces a `import.meta.env.VITE_*` doit rester **direct** dans le code source (pas d'indirection type `const _meta = import.meta as any`). Vite effectue une substitution statique des variables `import.meta.env.*` a la compilation — toute indirection empeche cette substitution et laisse la variable non resolue en production. Ce comportement a ete a l'origine d'un bug latent corrige par la PR #172 (epic #168).

### 4.3 Les 3 dimensions d'URL (app · embed · beacon)

Au-delà des 3 modes runtime, l'URL de proxy existe en **3 dimensions distinctes au build**, parce que le même code de lib tourne dans 3 contextes : l'app, un widget embarqué sur un site tiers, et la télémétrie. Cascade de fallback (aucune régression sans changement `.env` explicite, #180) — `packages/shared/src/api/proxy-config.ts:74-94` :

```
PROXY_BASE_URL        = VITE_PROXY_URL                              // app runtime
PROXY_BASE_URL_EMBED  = VITE_PROXY_URL_EMBED || PROXY_BASE_URL      // code généré pour sites tiers
BEACON_BASE_URL       = VITE_BEACON_URL || PROXY_BASE_URL_EMBED     // télémétrie
```

**`getProxyConfig()` est repositionné sur `PROXY_BASE_URL_EMBED`** (`proxy-config.ts:133`, `:246`) : les adapters de `packages/core` tournent dans le bundle lib, chargé indifféremment dans l'app OU sur un site tiers → côté lib, c'est la dimension embed qui fait foi. Voir §12 pour le piège associé.

**Override runtime** (côté site déployeur, avant chargement des composants) :
- `window.DSFR_DATA_PROXY` : `'https://mon-proxy.fr'`, `{ baseUrl, endpoints }`, ou `false` pour forcer le mode `direct`.
- **Défaut sans configuration** (bundle npm/CDN sur un site tiers) : mode `direct` — les URLs externes sont fetchées telles quelles, aucun trafic ne transite par un domaine tiers.

**`VITE_LIB_URL`** (`proxy-config.ts:107-110`, `LIB_URL`) : source du JS dans le code généré — `"jsdelivr"` (défaut, `cdn.jsdelivr.net/npm/dsfr-data@0/dist`), `"unpkg"`, `"self"` (`${PROXY_BASE_URL}/dist`), ou URL custom.

`APP_DOMAIN` dans `.env` configure Traefik (compose) et les scripts de déploiement. Voir `.env.example`.

### 4.4 Proxy générique borné (`/cors-proxy`, `/ia-proxy`)

Toutes les routes de proxy ont une cible fixe, sauf deux, qui la lisent dans l'en-tête client `X-Target-URL` : `/cors-proxy` (`buildCorsProxyRequest` pour `dsfr-data-source use-proxy`, `buildProxiedRequest` pour l'explorateur d'API de l'app Sources, le Builder et le Studio IA — hôtes hors `RELAYED_HOSTS`) et `/ia-proxy` (`packages/shared/src/ia/transport.ts`, mode utilisateur du Studio IA). Une cible choisie par le client est **bornée avant tout appel amont** : `https` et nom DNS public seulement, ni adresse IP littérale, ni nom local, ni identifiants, ni port ; `GET` et `POST` ; corps de 1 Mo ; débit plafonné ; certificat de l'amont vérifié ; redirections jamais suivies ; cookies de l'instance jamais transmis. `/cors-proxy` garde `Access-Control-Allow-Origin: *` (widgets embarqués sur des sites tiers), `/ia-proxy` n'ouvre aucun CORS (apps de l'instance, même origine).

La règle vit à **quatre endroits** — `docker/nginx.conf`, `docker/nginx-db.conf`, `proxy/nginx/nginx.conf`, `vite.config.ts` — et n'a qu'une source de vérité, `scripts/lib/garde-proxy.cjs` : le serveur de développement l'exécute, les `map` nginx (`docker/garde-proxy.conf`, copié en `conf.d/00-garde-proxy.conf`) en recopient les motifs. Ce qu'elle couvre, ce qu'elle ne couvre pas (un nom public qui résout vers une adresse interne) et la mesure d'isolation réseau complémentaire : [`docs/SECURITY.md`](SECURITY.md#proxy-générique--bornage). Le relais cachable de `proxy/relay/` (ADR-155) est un autre contrat, sans rapport avec ces deux routes.

### 4.5 Relais cachable par le site hôte (`relay-url`, ADR-155)

Un **second contrat**, distinct de tout ce qui précède : un site qui a du cache fait passer les données de ses dataviz par son propre domaine, sous `<relais>/<hôte>/<chemin>?<requête>`. Lecture seule, hôtes d'une liste blanche tenue par le relais, clé d'API détenue par le relais, réponses cachables. Le contrat est [`docs/RELAY.md`](RELAY.md) ; deux relais sont livrés hors du paquet npm — `proxy/relay/node/` (référence, tout le contrat) et `proxy/relay/nginx/` (nginx seul, limites écrites). **Aucune route de relais sur l'instance publique** : `docker/nginx.conf` n'en porte pas.

Côté bibliothèque, **un seul point de passage** : `packages/shared/src/api/relay.ts`.

- `resolveTransportUrl(url, { proxyUrl, relayUrl }, method)` rend l'URL à appeler : celle du relais si un relais est résolu et que les règles R1 à R5 tiennent (GET, `https`, port par défaut, sans identifiants, autre origine, chemin que le relais ne refuserait pas), sinon exactement ce que rend `getProxiedUrl`. `resolveDataTransport` rend en plus `relayed` et la raison d'un refus.
- `transportFetch(url, init, options)` est le `fetch` des adaptateurs : sur une requête relayée il retire les en-têtes, pose `credentials: 'omit'` et réessaie le seul 503 du relais (trois fois au plus, selon `Retry-After`).
- Résolution du relais : attribut `relay-url` de `dsfr-data-source` (→ `AdapterParams.relayUrl`), puis `window.DSFR_DATA_RELAY`, puis rien (`resolveRelayUrl`). **Aucune variable de build** : ce n'est pas une quatrième dimension d'URL (§4.3), et aucun bundle ne contient d'URL de relais.
- Sans relais résolu, rien ne change : `proxy-url`, `use-proxy`, `X-Target-URL` et `RELAYED_HOSTS` se comportent comme en §4.1 à §4.4. Avec un relais, il prend toutes les requêtes GET vers une autre origine, hôtes connus du proxy compris ; `proxy-url` ne garde que ce que le relais ne porte pas (POST du mode SQL de Grist).

Les quatre adaptateurs de la bibliothèque et le mode URL de la source passent par ces deux fonctions (22 appels) ; un test-garde statique l'impose (`tests/source-relay.test.ts` : aucun `getProxiedUrl(` ni `fetch(` nu dans `packages/core/src/adapters/`, hors exceptions déclarées). Les apps du dépôt, elles, appellent toujours `getProxiedUrl` et `buildProxiedRequest` : elles ne sont pas relayées.

Tests : `tests/relay/` — suite de conformance (`conformance.test.mjs`, jouée contre le relais Node par `npm run test:run` et contre un vrai nginx par le job CI `relais-nginx`), relais de référence (`reference/`), bibliothèque à travers le relais (`library-through-relay.test.ts`), extrait nginx (`nginx/`) ; `e2e/relay-url.spec.ts` ; contrôles `relais-ods-*` du domaine `delegation` (ADR-122).

---

### 4.6 Source publiée (`/api/public/sources/<jeton>/records`, ADR-165)

Un **troisième contrat**, en mode serveur seulement, pour l'agent seul : une table Grist à clé ou non
publique est servie par l'instance après publication explicite par son propriétaire (app Sources,
partage `public` sur la ressource `source` dans `shares`). Clé déchiffrée côté serveur, **URL amont
fixée par la configuration de la source** (`server/src/utils/source-upstream.ts`, pur), jamais par la
requête — la règle qui interdit un attribut de clé sur `use-proxy` (cible libre). Route :
`server/src/routes/public-source.ts` ; jumelle authentifiée `GET /api/sources/:id/records`
(`routes/sources.ts`) pour l'aperçu des apps avant publication.

Côté apps, **aucun changement dans la bibliothèque** : le jeton est recopié sur la source
(`Source.publicToken`, dans `config_json` côté serveur), et `packages/shared/src/api/public-source.ts`
écrit l'adresse. Le Builder (`generateDynamicCode`) émet `url="<instance>/api/public/sources/<jeton>/records"
transform="records"` sans `proxy-url` ; non publiée mais à clé et session ouverte, seul l'APERÇU lit
la route authentifiée (`displayGeneratedCode(code, previewCode)`), le code copié garde l'adresse
Grist. L'export HTML (`generateSourceHTML`) émet la source brute `<id>__brut` + un
`dsfr-data-normalize id="<id>" flatten="fields"` : le JSON Grist arrive tel quel par la route, et
l'aval garde ses noms de champ. `favoriteNeedsPrivateProxy` tient une source publiée pour
partageable (#148 PR2). Ce que la route expose : `docs/SECURITY.md` §« Source publiée ».

## 5. Build system

### 5.1 Commandes principales

| Commande              | Description                                            |
|-----------------------|--------------------------------------------------------|
| `npm run build`       | Compile TypeScript + Vite lib mode (ESM + UMD)         |
| `npm run build:shared`| Compile `packages/shared/` via `tsc`                   |
| `npm run build:apps`  | Build app-ui puis les 12 apps sequentiellement via workspaces npm |
| `npm run build:all`   | Enchaine shared, bibliotheque, puis apps               |
| `npm run build:app`   | Assemble `app-dist/` (racine web, voir 5.3)            |

### 5.2 Build de la bibliotheque

Le script `scripts/build-lib.ts` produit trois bundles via Vite en mode `lib` :

| Bundle | Contenu | gzip (ESM) | gzip (UMD) |
|--------|---------|---|---|
| `dsfr-data.core.{esm,umd}.js` | Tous les composants sauf `dsfr-data-map*` (inclut `dsfr-data-join`) | ~70 Ko | ~63 Ko |
| `dsfr-data.map.{esm,umd}.js` | `dsfr-data-map` + `map-layer` + `map-popup` + `map-inset` + `map-legend` + `map-timeline` (Leaflet charge dynamiquement : chunks separes en ESM, inline en UMD) | ~35 Ko | ~85 Ko |
| `dsfr-data.{esm,umd}.js` | Tout-en-un | ~107 Ko | ~150 Ko |

**Lecteur Parquet (#1055)** — `hyparquet` + `fzstd`, pour le `fetch-mode="export"` d'une source
Tabular, sont chargés par `import()` (`packages/core/src/adapters/parquet-modules.ts`) et ne sont
**jamais** dans un bundle principal. En ESM : chunks `dist/hyparquet-*.js` + `dist/fzstd-*.js`
(~26 Ko gzip à eux deux, noms fixés par `chunkFileNames`). En UMD, qui ne se découpe pas (Vite y
inline tout `import()`, comme Leaflet dans `dsfr-data.map.umd.js`) : le build est fait **par format**,
ESM d'abord, et l'UMD substitue `parquet-modules-umd.ts` (alias), qui importe **ces mêmes chunks**
par rapport à l'URL de son propre script (`document.currentScript`, relevée à l'exécution) — sur le
CDN qui sert la lib comme en auto-hébergement, jamais depuis un hôte tiers (#292,
`tests/no-cdn-in-core.test.ts`). Leurs noms hachés sont relevés dans `dist/` après les builds ESM
et injectés par `define` (`__DSFR_DATA_PARQUET_CHUNKS__`). Un UMD ré-empaqueté hors balise
`<script>` ne connaît pas son URL : la source retombe alors sur la pagination, en le disant.
Garde : `tests/lib-parquet-lazy-guard.test.ts` (après build, CI).

La source du JS dans le code genere est configurable via `VITE_LIB_URL` :
- Non defini / `"jsdelivr"` → `https://cdn.jsdelivr.net/npm/dsfr-data@0/dist` (defaut)
- `"unpkg"` → `https://unpkg.com/dsfr-data@0/dist`
- `"self"` → self-hosted (`${PROXY_BASE_URL}/dist`)
- URL custom → utilisee telle quelle

### 5.3 Build des apps

Chaque application dans `apps/` possede son propre `vite.config.ts`. Le build produit un dossier `apps/{app}/dist/` contenant du HTML/JS/CSS statique.

L'ordre de build dans `build:apps` est : app-ui (chrome applicatif, en premier), puis favorites, playground, sources, builder, builder-carto, dashboard, monitoring, admin, pipeline-helper, grist-widgets.

### 5.4 Assemblage de app-dist/ (`scripts/build-app.js`)

Le script `build-app.js` assemble le dossier `app-dist/`, racine statique copiee dans l'image nginx (Docker) :

```
app-dist/
  index.html              Page d'accueil (hub)
  favicon.ico + favicon/  Favicons DSFR Marianne
  dist/                   Bibliotheque dsfr-data (ESM + UMD, depuis packages/core/dist/)
    app-ui.esm.js         Chrome applicatif (depuis packages/app-ui/dist/, hors lib npm)
  specs/                  Specifications des composants
  guide/                  Guide utilisateur et exemples
  apps/                   Builds des apps : favorites, playground, sources,
                          builder, builder-carto, dashboard, monitoring, admin,
                          pipeline-helper (grist-widgets n'est pas copie dans app-dist/)
  favoris.html            Redirection -> apps/favorites/index.html
  builder.html            Redirection -> apps/builder/index.html
  builderIA.html          Redirection -> apps/studio/index.html (#1081)
  apps/builder-ia/index.html  Redirection -> apps/studio/index.html (app retiree, #1081)
  playground.html         Redirection -> apps/playground/index.html
  sources.html            Redirection -> apps/sources/index.html
  dashboard.html          Redirection -> apps/dashboard/index.html
  monitoring.html         Redirection -> apps/monitoring/index.html
```

Les fichiers de redirection (`favoris.html`, `builder.html`, etc.) assurent la retrocompatibilite avec les anciennes URLs.

---

## 6. Cible desktop (retiree)

La cible desktop Tauri a ete retiree le 2026-07-31 (issue #403, ADR-070). Le savoir-faire
complet (configuration, workflow de release, pieges, procedure de restauration) est capsule
dans la note `30-Knowledge/dsfr-data-tauri-capsule-de-restauration.md` du vault (ex-ADR-095,
reclassee en note de connaissance le 2026-10-22) ; le dernier etat fonctionnel du code est au tag `v0.16.0`
(`src-tauri/`, `.github/workflows/release.yml`). Les binaires historiques restent sur les
releases GitHub `v0.4.1` a `v0.16.0`.

## 7. Tests

Les tests utilisent Vitest avec l'environnement happy-dom (fuseau épinglé sur `Europe/Paris`). La configuration se trouve dans `vitest.config.ts`.

**Ce que happy-dom ne voit pas : la mise en page.** Ni float, ni flex, ni grille, ni hauteur ne sont calculés. Deux régressions livrées (#822 : colonnage KPI, #825 : carte à 0 px en plein écran) sont passées au vert parce que leurs tests lisaient le **texte** des feuilles CSS (`cssText`, `textContent` d'un `<style>`). Règle depuis la revue du 2026-09-13 : **toute fonctionnalité visuelle a une contrepartie Playwright qui lit des rectangles** (`getBoundingClientRect`, éléments par rangée, deux largeurs d'écran). Elles vivent dans `e2e/` avec une page de fixture servie par le serveur de dev (`e2e/*.html`, lib depuis la source) et tournent **sur chaque PR** par `.github/workflows/e2e-layout.yml` — déterministes : tuiles coupées par `page.route`, DSFR Chart depuis `node_modules`. Specs : `map-fullscreen` (#825, `%` + ResizeObserver, encart `md:20%`), `layout-grid` (kpi-group `cols` / `span` / `per-row`, display, facets #788), `layout-map` (sélecteur de fonds, encarts flottants, légende, volet #782), `chart-legend` (#813 sur le vrai DSFR Chart : échoue si `.legend_dot` disparaît), `chart-axis-bounds` (#1273 : les ÉCHELLES Chart.js réellement appliquées par type de graphique, bornes `x-*` / `y-*` — la décision se teste sous happy-dom, pas l'axe dessiné), `mobile-chrome` (chrome des apps), `map-idle` (BUG-039 : couche vidée et message d'attente) et `map-insets` (BUG-034 : formes posées par carte, hôte et encarts, avant et après un filtre — ce sont des comptes d'objets Leaflet, que happy-dom ne trace pas). Les tests jsdom sur le texte des feuilles restent, comme contrat de classes. Chaque spec a été vérifié **en échec** sur le défaut qu'il garde (mutation `span = ''`, retrait du correctif plein écran).

### Vérification des données — tout chiffre affiché a un contrôle (ADR-122)

**Le principe.** Les tests unitaires éprouvent des fonctions, pas des chiffres : ils ne disent pas
qu'un KPI de la page montre bien la somme du jeu qu'il a reçu. Deux implémentations indépendantes
doivent donner **le même chiffre au même instant**. D'un côté la bibliothèque rend un balisage
`dsfr-data-*` et l'on lit ce qu'elle **affiche** ; de l'autre, une SECONDE implémentation
(`tools/oracle/`) repart des lignes **brutes** et recalcule en tableaux nus. Un écart à la
**précision affichée** est un échec. L'indépendance est le tout du dispositif : `tools/oracle` et
`tests/verif-donnees` n'importent rien de `packages/`, de `@dsfr-data/*` ni de l'alias `@/`
(test-garde `tests/oracle/guard.test.ts`, qui parcourt tout le graphe d'imports atteignable depuis
les deux dossiers — un fichier neuf y entre sans avoir rien à déclarer). Si la lib et l'oracle se
trompent, ce n'est pas de la même façon.

**Deux modes, un seul spec** (`e2e/verif-donnees.spec.ts`, qui charge les manifestes, rend, observe
et compare) :

| | déterministe (défaut) | vivant (`VERIF_MODE=live`) |
|---|---|---|
| Alimentation | fixtures du dépôt, servies par `page.route` | vraies API du banc d'essai, retéléchargées (mises en cache par URL pour la durée du run) |
| Attendu | recalculé dans le run, depuis les **mêmes** lignes — et, troisième voix, `tests/verif-donnees/attendus.json` (Python, **versionné**) | `tools/oracle/out/expected.json`, produit juste avant le rendu — avec l'empreinte du jeu et le recoupement serveur |
| Commande | `npm run verif` ; `npm run verif:attendus` régénère les attendus Python | `npm run verif:live` (`verif:expected` seul pour l'attendu) |
| Workflow | `.github/workflows/verif-donnees.yml` — **bloquant** sur chaque PR ; job `attendus` : un attendu Python qui change sans être committé est un échec | `.github/workflows/oracle.yml` — nuit, `workflow_dispatch`, label `oracle` ; **jamais** bloquant |
| Réseau | aucun (toute sortie inattendue fait échouer) | requis |

**Le moteur** — `tools/oracle/`, hors du périmètre de la lib : `manifest.ts` (la grammaire, types
seuls : `Feed`, `Step`, `Expect`, `Check`), `compute.ts` (le recalcul en tableaux nus),
`expression.ts` (les colonnes calculées, seconde implémentation de la grammaire ADR-105, écrite à
partir du JSDoc de `compute` et jamais importée), `observe.ts` (les lecteurs d'observation,
sérialisés par Playwright pour s'exécuter DANS la page), `expected.ts`, `stabilite.ts`,
`compare.ts`, `raw.ts` (les deux alimentations, avec le cache de téléchargement par URL et par run),
`report.ts`, `banc.ts` (le même rapport rangé par page du banc et par constat de son registre),
`run.ts`. Le moteur **n'importe jamais les manifestes** : le spec lui passe les fiches, le
test-garde d'indépendance le vérifie dans ce sens aussi.

**Les contrôles** — `tests/verif-donnees/`, un fichier par domaine, enregistré dans `index.ts` :
`query`, `adaptateurs`, `transformations`, `affichages`, `delegation`, `export-studio`, `contexte`
(déterministes), `banc`, `banc-adaptateurs` et `banc-pages` (vivants) — dix domaines, 191 contrôles
déterministes et 31 vivants, 445 observations. Ajouter un contrôle, c'est ajouter une entrée à
`checks` — jamais toucher au moteur. `banc-pages.ts` reprend le **balisage des reproductions** du
banc open-data-viz : chaque `Check` y porte `page` (la reproduction dont il vient) et `constats`
(les identifiants de registre qu'il rejoue), ce qui permet de rendre le résultat dans les termes du
banc. Un contrôle vivant peut nommer **plusieurs jeux bruts** (`Feed.source` pour le jeu principal,
`Feed.sources` pour les autres) : sans quoi la jointure et l'empilement, qui mettent deux jeux en
regard, resteraient hors du mode vivant.

**Ce qu'on observe** : jamais l'état interne qui a servi à produire un chiffre, ce que la page
**montre**. Texte fr-FR d'un KPI, lignes du cache de données d'un id, attributs `x`/`y`/`name` de
l'élément DSFR Chart **rendu**, `getLegendEntries()` d'une couche, lignes du tableau, valeurs et
compteurs d'une facette, classes décidées par un seuil, contenu du CSV exporté. Un seul lecteur ne
porte pas sur un chiffre, `lireUrls` : deux balisages peuvent montrer les mêmes chiffres en
demandant au serveur des choses opposées, et qu'une `dsfr-data-query` délègue ou non son `group_by`
ne se voit que là. Tableau complet des lecteurs : `tools/oracle/README.md`.

**Un contrôle tient en une quinzaine de lignes** — un `id`, son `origin` (d'où vient le cas, quelle
issue le motive), son alimentation, le balisage rendu, et ce qu'on attend :

```ts
// tests/verif-donnees/transformations.ts — le contrôle `where-gt-gte`, abrégé à une borne
{
  id: 'where-gt-gte',
  mode: 'deterministic',
  origin: 'gt et gte sur une population : la borne elle-même fait la différence entre les deux…',
  feed: { kind: 'fixture', datasets: { main: TERRITOIRES } },
  markup: `<dsfr-data-source id="s-terr" data='[…les mêmes lignes…]'></dsfr-data-source>
  <dsfr-data-query id="q-gte" source="s-terr" where="population:gte:1400000"></dsfr-data-query>
  <dsfr-data-kpi id="k-gte" source="q-gte" value="count" format="nombre" label="Lignes"></dsfr-data-kpi>`,
  expects: [
    {
      kind: 'kpi',
      id: 'k-gte',
      agg: 'count',
      pipeline: [{ op: 'filter', filters: [{ field: 'population', op: 'gte', value: 1400000 }] }],
    },
  ],
}
```

Un `Check` peut aussi porter une horloge fixe (`clock`, pour les bornes `today` /
`current-month` / `last-n-days`, sinon le contrôle serait vert 364 jours sur 365), des gestes joués
avant l'observation (`actions` : `click`, `fill`, `select`, `goto` — dont le `goto` sans valeur qui
recharge l'URL que la synchro d'URL vient d'écrire), et une chaîne de requête (`query`, pour ouvrir
la page de fixture sur `?page=2` : une pagination fausse ne se voit jamais sur la page 1).

**La preuve de mutation.** Un contrôle vert ne dit rien tant qu'on ne l'a pas vu **rouge** sur le
défaut qu'il garde : on injecte le défaut dans la lib, on rejoue le seul contrôle visé, on constate
les deux chiffres, on retire le défaut. Chaque contrôle déterministe du dépôt a été vérifié en
échec ; les mutations éprouvées sont consignées dans `tools/oracle/README.md`. Un contrôle légitime
que la bibliothèque ne passe pas ne se supprime pas et ne s'adoucit pas — il reste en `skip`, en
nommant les deux chiffres et LEQUEL des deux cas c'est : un **défaut** (le comportement contredit la
documentation, une issue s'ouvre) ou une **amélioration attendue** (la doc ne promet rien, le chiffre
affiché est juste, et le contrôle est écrit pour que le jour où la capacité arrive, elle arrive
juste). Confondre les deux coûte ce que #746 a mesuré.

**Le rapport** — `tools/oracle/out/report.json` et `out/report.txt` : par observation, la valeur
lib, la valeur oracle, l'écart, le nombre de lignes brutes, le mode, et le **nombre de valeurs
comparées**, parce qu'un contrôle vert qui n'a rien comparé ne garde rien. Le résumé texte part sur
la sortie standard, et les fichiers en artefact CI en cas d'échec. Un **troisième** fichier,
`out/banc.md`, range le même run non par contrôle mais par **page reproduite** et par **constat du
registre** (`AM-0XX`, `BUG-0XX`, `PG-0XX`) : le banc d'essai ne connaît ni nos domaines ni nos
identifiants de contrôle, et c'est le seul endroit qui relie un de ses constats à un chiffre mesuré
— le changeset dit « résout AM-0XX », `banc.md` dit à quel écart, sur quelle page, à quelle date.

**Ce que la catégorie rapporte.** Les contrôles en attente ne sont pas des contrôles perdus : chacun
a une issue à son nom. Les lots ont ouvert six issues que nul test unitaire n'aurait vues, toutes
portant sur ce que la page **affiche** au bout d'une chaîne — #852 (Tabular `server-side` ignore le
`group-by` et l'`aggregate` délégués), #853 (un lecteur non-query ajouté après l'initialisation ne
conteste pas la délégation), #854 (`require-where` en contradiction avec son JSDoc), #855 (la
délégation ne franchit pas `dsfr-data-normalize`), #859 (sur une source ODS à `select` explicite,
l'adaptateur perd les colonnes d'`aggregate`, KPI à 0), et #856 comme **amélioration** non promise
par la documentation (déléguer un `where` seul).

**Doctrine : l'oracle tient le contrat ÉCRIT.** Indépendant ne veut pas dire arbitraire. Là où la
bibliothèque **documente** un comportement (JSDoc d'un attribut, guide des skills, en-tête d'un
utilitaire de `shared`), l'oracle recalcule ce qui est **promis** ; un écart entre le code et sa doc
est un défaut, et c'est exactement ce qu'un contrôle doit faire tomber. Un oracle qui « corrigerait »
au passage un comportement qu'il juge discutable mesurerait l'écart entre la bibliothèque et l'avis
de son auteur, pas entre deux implémentations du même contrat — le débat sur le comportement se
tranche dans la lib (une issue, une ADR), pas dans `tools/oracle`. Et là où la documentation ne dit
rien, c'est l'oracle qui **énonce**, en toutes lettres, et la mutation qui garde.

**Trois voix, deux régimes** (epic #886, lots 1 à 7, amendement de l'ADR-122). Le garde d'imports
garantit que l'oracle n'emprunte rien à la lib ; il ne garantit pas qu'il ne *pense pas comme
elle* — mêmes auteurs, même langage. D'où ce que la catégorie a gagné depuis :

- **les silences** (#878) — un `Expect` `diagnostic` et le lecteur `lireDiagnostics` (marqueur
  `data-dsfr-config-error`, journal des `console.warn` / `console.error` de la lib) : un contrôle
  peut exiger que la bibliothèque **parle**, et dise quoi, ou qu'elle se taise. Les trois chiffres
  faux du 18/09 avaient zéro erreur console ;
- **la troisième voix** (#880) — `tools/oracle-py/oracle.py`, **Python standard, jamais pandas**
  (`sum` toute-NaN = 0 et `groupby` qui supprime le groupe null reproduiraient les bugs au lieu de
  les dénoncer) ; les jeux du régime déterministe en JSON partagés (`tests/verif-donnees/jeux/`,
  #879), les attendus **versionnés** (`tests/verif-donnees/attendus.json`, `npm run verif:attendus`),
  la rencontre TS ↔ Python sans navigateur (`tests/oracle/attendus.test.ts`) et le job `attendus`
  de `verif-donnees.yml` qui refuse un attendu non committé — sur les **valeurs** seules : l'en-tête
  du fichier gardé ne porte aucune métadonnée d'environnement, la version de l'interpréteur vit dans
  `tools/oracle/out/attendus-provenance.json` (ignoré par git) et le workflow épingle Python 3.11,
  faute de quoi le garde-fou rougissait sur cette seule ligne, toutes valeurs égales. Le régime
  déterministe seul : en vivant, un attendu figé se périme au premier changement de données ;
- **les invariants** (#881) — `sum-preserved`, `count-preserved`, `count-equals`, `null-group`,
  `bounded`, `null-stays-null`, `not-truncated`, évalués sur ce que la page montre **contre les
  lignes brutes, jamais contre l'attendu** ;
- **le canari** (#882) — `jeux/canari.json`, quarante lignes écrites à la main, un contrôle par
  piège payé par le banc, chacun citant le registre ;
- **le recoupement serveur** (#883, vivant) — l'agrégation Opendatasoft elle-même comme troisième
  voix vivante, clauses écrites à la main, sous quota, avec un **verdict à trois chiffres** ;
- **le verdict d'une nuit rouge** (#884, vivant) — empreinte du jeu et `data_processed` du portail :
  **bibliothèque** (l'échec est **gelé** en contrôle déterministe sous `tests/verif-donnees/gel/`,
  rouge sans réseau jusqu'au correctif), **donnée** (rejoué une fois dans le run), **indéterminé**.
  Règle de vie : une nuit rouge est gelée ou requalifiée sous 24 h, jamais un troisième état.

**Ce que la catégorie ne couvre pas**, écrit noir sur blanc :

- les erreurs d'auteur de page que la bibliothèque ne peut pas voir (source hors contexte, mauvais
  jeu de données) : le dispositif garde le *chiffre de la page réelle* en vivant, la garde durable
  est un oracle de page côté banc ;
- les pixels, la mise en page, l'accessibilité : `e2e/` et `e2e-layout.yml` ;
- les expressions `derive` (ADR-105) en Python, tant qu'une seconde réécriture de la grammaire n'est
  pas décidée — 21 attentes restent à deux voix ;
- la qualité de la donnée source (LIM-003, LIM-015, LIM-016) : aucun oracle ne répare un jeu faux ;
- les API sans métadonnée de fraîcheur (Tabular, Melodi) : verdict `indéterminé`.

> Procédure complète — ajouter un contrôle, un canari, un attendu Python, un recoupement, traiter
> une nuit rouge, prouver une mutation, lire le rapport :
> **[`tools/oracle/README.md`](../tools/oracle/README.md)**.

### Structure

```
tests/                       Vitest (happy-dom, fuseau Europe/Paris)
  *.test.ts                    ~130 fichiers a plat : un par composant dsfr-data-*, par
                               utilitaire et par comportement transverse (kpi-*, facets-*,
                               map-*, query-*, context-*, template-*, *-guard…)
  adapters/                    Les adaptateurs de sources (ODS, Tabular, Grist, INSEE…)
  shared/                      Le package @dsfr-data/shared
  utils/  components/  data/   Utilitaires, composants et jeux de test partages
  helpers/                     Outillage commun aux tests (montage, DOM, faux serveurs)
  debug/                       Le collecteur de trace et le volet Diagnostic (§3.6)
  server/  mcp/                Express + MariaDB, et le serveur MCP
  types/                       Types de test
  apps/                        Les applications (builder, builder-carto, studio,
                               dashboard, sources, playground, favorites, pipeline-helper, app-ui)
  oracle/                      Le MOTEUR de la verification des donnees : guard (independance),
                               compute, expression, observe, compare-urls, raw, stabilite
  verif-donnees/               Les MANIFESTES de controles, par domaine, + leurs fixtures
  builder-e2e/                 Playwright a part — recette MANUELLE, hors CI (§7.1)

e2e/                         Playwright (config e2e/playwright.config.ts, serveur de dev 5173)
  *.spec.ts                    Parcours applicatifs, accessibilite, captures
  layout-*.spec.ts             Mise en page MESUREE en navigateur (rectangles), + les pages
  map-fullscreen.spec.ts       de fixture *.html qui les accompagnent
  chart-legend.spec.ts
  verif-donnees.spec.ts        Le spec unique de la verification des donnees
  verif-donnees/               Les pages de fixture generees (gitignore)
```

### Commandes

| Commande                | Description                                    |
|-------------------------|------------------------------------------------|
| `npm run test`          | Vitest en mode watch                           |
| `npm run test:run`      | Execution unique                               |
| `npm run test:coverage` | Couverture de code (provider v8, format text+html) |
| `npm run test:e2e`      | Tests E2E Playwright                               |
| `npm run typecheck:tests` | Typage de la suite de tests (`tsconfig.tests.json`) |
| `npm run verif`         | Vérification des données, mode déterministe (bloquant sur PR) |
| `npm run verif:live`    | Vérification des données, mode vivant (vraies API)  |
| `npm run verif:expected` | L'attendu du mode vivant seul (`tools/oracle/out/expected.json`) |

### Configuration notable

- Les dependances `lit` et `@lit` sont inlinees par le serveur de test pour eviter les problemes de resolution ESM dans jsdom.
- La couverture inclut `packages/core/src/**/*.ts` et `packages/shared/src/**/*.ts` (sauf les barrels et `components/layout/**`), seuils 85 / 77 / 82 / 85 (#829).

### 7.1 `tests/builder-e2e/` — cinq specs bloquantes, le reste en recette MANUELLE

> **Cinq specs seulement tournent en CI** (`builder-e2e.yml`, #869, #1081) : `export-html-api-recette`
> (61 cas, vert depuis #866), `layout-diagnostic-recette`, `studio-recette` (les 16 types rendus
> comme blocs du Studio IA), `studio-navigation-recette` (nav → Studio IA) et
> `studio-parite-recette` (remplacant de la recette de l'ancien Assistant IA, retire en #1081 : le
> parcours d'une reponse du modele simule jusqu'a l'apercu, par l'interface, pour les 16 types).
> Moins d'une minute, aucune API tierce. **Tout le reste du dossier n'est pas vert** et ne tourne
> dans aucun workflow : 56 cas rouges par dérive de sélecteurs (#868). État mesuré par spec :
> `tests/builder-e2e/README.md`. Ne pas se fier au dossier entier comme à un garde-fou.

Les autres garde-fous BLOQUANTS : `vitest` (unitaires), `e2e-layout.yml` (mise en page
mesurée, §7 ci-dessus), `verif-donnees.yml` (ADR-122).

**Pré-requis** : le serveur de dev (port 5173) est démarré par Playwright lui-même (`webServer`
dans `tests/builder-e2e/playwright.config.ts`, `reuseExistingServer`) — un `npm run dev` déjà
lancé est réutilisé. `export-html-api-recette.spec.ts` n'en a pas besoin (tout par
`page.route()`) mais demande `npm run build`.

```bash
npx playwright test --config tests/builder-e2e/playwright.config.ts <un-spec>.spec.ts
```

Lancer le dossier entier dépasse l'heure et finit rouge : un spec à la fois.

Deux fichiers ne contiennent **aucune assertion** — ce sont des outils, pas des tests :
`inspect-builder.tool.ts` (imprime la structure du Builder) et `builder-exhaustive.tool.ts`
(génère `RESULTS.md` et `screenshots/`, tous deux ignorés par git, pour 4 sources × 11 types ×
modes). Le second passait toujours au vert, y compris quand il journalisait `code=false` : ses
110 cas n'ont jamais été de la couverture. Depuis #867 ils portent l'extension `.tool.ts` et
sortent du `testMatch` ; ils se lancent à la demande avec `BUILDER_E2E_OUTILS=1`.

**Exposition du state** : les specs historiques injectent leurs données dans
`(window as …).__BUILDER_STATE__`, exposé par `apps/builder/src/main.ts` (vérifié en place). Ce
n'est pas la cause de leurs échecs — ce sont les identifiants HTML des contrôles qui ont bougé.

**Données de test** (`field: population`) : `[Ile-de-France 12000, Provence 5000, Bretagne 3000,
Normandie 3300]` → SUM=23300, AVG=5825, MIN=3000, MAX=12000, COUNT=4.

---


## 8. Beacon de tracking

> Déplacé depuis `CLAUDE.md`. Code : `packages/core/src/utils/beacon.ts`.

Les beacons sont **désactivés par défaut** (opt-in). Pour les activer : `window.DSFR_DATA_BEACON = true` avant le chargement des composants, **ou** un élément déclaratif `<dsfr-data-beacon url="...">` dans la page (#345).

Quand actif, chaque composant `dsfr-data-*` envoie un beacon fire-and-forget à l'initialisation (`connectedCallback`) via `sendWidgetBeacon()`. Le beacon transmet le nom du composant, le type de graphique et l'origine de la page (`window.location.origin` via le paramètre `r=`) au proxy nginx qui les enregistre dans `beacon.log`. `scripts/parse-beacon-logs.sh` (cron 5 min ou trigger `/api/refresh-monitoring`) transforme ces logs en `monitoring-data.json` consommé par l'app monitoring.

- **`<dsfr-data-beacon url="...">` (#345)** — cible télémétrie **déclarative** (pendant de `proxy-url`). Sa présence vaut opt-in ET fournit l'URL de collecte. **Précédence de l'URL** : élément `url` > `window.DSFR_DATA_BEACON_URL` (#340) > URL bakée au build (`BEACON_BASE_URL`). **Kill switch** : `window.DSFR_DATA_BEACON = false` neutralise même un élément présent. L'élément est invisible, n'émet aucun beacon lui-même, vit dans le bundle **core**, et est consulté en **lookup paresseux** au moment de l'envoi (#156) → son ordre dans le DOM est indifférent (micro-defer `DOMContentLoaded`/microtask).
- **Exclusions d'affichage (`MONITORING_EXCLUDE`)** — variable d'environnement *runtime* du conteneur : motifs séparés par des virgules (`exemple.fr` = domaine et sous-domaines, `*.exemple.fr` = glob sur l'hôte, `exemple.fr/essais/` = préfixe de `hôte/chemin`, `*/brouillon/*` = glob sur `hôte/chemin`). Les pages qui en vérifient un ne sont plus **rendues** ; la collecte est inchangée (`beacon.log` et la table `monitoring` gardent tout), et la synthèse est calculée après le filtre. La règle est écrite **trois fois**, une par chaîne de production des données : `server/src/utils/monitoring-exclude.ts` (route `GET /api/monitoring/data`, mode serveur), `scripts/parse-beacon-logs.sh` (awk, conteneur) et `scripts/parse-beacon-logs.js`. `tests/monitoring-exclusions.test.ts` joue la même table de cas contre les trois : modifier la grammaire, c'est modifier les trois et la table. Le filtre est côté serveur parce que `public/monitoring-data.json` est servi sans authentification — un filtre dans l'app laisserait les pages lisibles dans le JSON.
- Le paramètre `r=` envoie `window.location.origin` (plus fiable que le header HTTP Referer). Les parsers (sh et js) préfèrent `$arg_r` et tombent en fallback sur `$http_referer` pour les anciens logs.
- Déduplication par `Set` en mémoire (1 beacon par composant+type par page). Skip en dev (localhost/127.0.0.1) et sur le domaine du proxy.
- Utilise un **pixel de tracking** (`new Image().src`) au lieu de `fetch()` : les requêtes image sont régies par `img-src` (CSP), quasi-toujours permissif, contrairement à `connect-src` qui bloque souvent les appels `fetch` cross-origin.

---

## 9. Build — pièges esbuild & DSFR Chart

> Déplacé depuis `CLAUDE.md`.

### 9.1 esbuild keepNames (obligatoire)

`vite.config.ts` contient `esbuild: { keepNames: true }`. **Obligatoire** : sans elle, esbuild supprime les méthodes privées non-décorées des prototypes de classes Lit lors de la minification (ex. `_processMapData`, `_createChartElement`), ce qui casse les composants en production. Overhead négligeable (~2 Ko).

### 9.2 DSFR Chart — attributs différés (deferred)

Les composants DSFR Chart (`map-chart`, `map-chart-reg`) sont des Web Components Vue qui écrasent certains attributs (`value`, `date`) avec leurs valeurs par défaut lors du montage Vue. `dsfr-data-chart` utilise un `setTimeout(500ms)` pour ré-appliquer ces attributs après le montage Vue (voir `_createChartElement` dans `packages/core/src/components/dsfr-data-chart.ts`). Pour un nouveau composant DSFR Chart au même comportement, ajouter les attributs concernés dans l'objet `deferred` de `_getTypeSpecificAttributes()`.

---

## 10. Serveur, base de données & déploiement

> Déplacé depuis `CLAUDE.md`. Voir aussi `docs/DEPLOYMENT.md`.

### 10.1 Communication inter-apps (sessionStorage)

Les builders et favoris envoient du code au playground via `sessionStorage` : (1) l'app source stocke `sessionStorage.setItem('playground-code', code)`, (2) navigue vers le playground avec `?from=builder` (ou `studio`, `favorites`), (3) le playground lit `from`, charge le code et le supprime. `from` ∈ { `builder`, `studio`, `favorites`, `pipeline-helper` }.

Vers le Studio IA, deux clés, lues et consommées par `recupererDiagnosticTransmis()` (`apps/studio/src/main.ts`) : `dsfr-data-diagnostic-handoff` (`transmettreDiagnostic`, #1016, toutes les apps à assistant) et, depuis le Playground seul, `dsfr-data-studio-passation` (`transmettrePassationStudio`, #1132 : le code, et l'**adresse publique** de sa source — jamais d'en-tête ni de clé). Le Studio valide la passation (entrée externe), charge la source par le chemin de `charger_source_url` (`chargerSourceDepuisUrl`), pose la consigne de reconstruction dans son champ sans l'envoyer, et garde le code (`studio-retour-playground`) pour son lien « Retour au Playground » (`?from=playground` → `playground-code` + `?from=studio`).

### 10.2 MariaDB

Le serveur Express utilise **MariaDB 11** via `mysql2/promise` (pool de connexions). Conteneur défini dans `docker-compose.db.yml` (healthcheck), données dans le volume `mariadb-data`.

- **Variables d'env** (générées par `deploy-server.sh`) : `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `ENCRYPTION_KEY` (AES-256-GCM, 64 hex).
- **Schéma** : `server/src/db/schema-mariadb.sql` (exécuté au démarrage, idempotent). **Helpers** : `server/src/db/database.ts` (`query()`, `queryOne()`, `execute()`, `transaction()`).
- **Migration SQLite → MariaDB** : `docker cp <container>:/app/server/data/dsfr-data.db ./dsfr-data.db` puis `DB_PASSWORD=xxx ENCRYPTION_KEY=xxx npx tsx scripts/migrate-sqlite-to-mariadb.ts --sqlite ./dsfr-data.db`.

### 10.3 Chiffrement des clés API

Les clés dans `connections.api_key_encrypted` sont chiffrées en AES-256-GCM (`server/src/utils/crypto.ts`), format `base64(iv):base64(authTag):base64(ciphertext)`. Sans `ENCRYPTION_KEY` : stockage en clair (compat).

### 10.4 Mots de passe utilisateur

- **Changement** (connecté) : `PUT /api/auth/me` `{ currentPassword, password }` (exige le mdp actuel) ; révoque toutes les autres sessions. UI : `<password-change-modal>`. Client : `changePassword()` dans `auth-service.ts`.
- **Oubli/reset** : `POST /api/auth/forgot-password` (token SHA-256 1h, ne révèle jamais l'existence du compte) → `POST /api/auth/reset-password` (valide, met à jour, révoque les sessions, connecte). Colonnes `reset_token_hash`/`reset_token_expires` (migration v5). Email : `sendPasswordResetEmail()` dans `mailer.ts` (lien `/?reset-password=TOKEN`). UI : lien dans la modale de login, détection auto du paramètre URL dans `app-header.ts`. Client : `forgotPassword()`/`resetPassword()`. Rate limit : 10 / 15 min / IP ; throttle 1 token / 5 min / email.

### 10.5 mcp-server

`mcp-server/` est **hors workspace npm** (pas dans `workspaces` du root). Il a son propre `package-lock.json` et `node_modules`. SDK en `1.29.0` (le pin 1.12.1 pour zod v4 ne s'applique plus). Dans `Dockerfile.db`, son build fait `npm ci && npm run build` depuis son répertoire.

### 10.6 Déploiement VibeLab (production miweb.run)

Mode canonique. Le repo expose à la **racine** : `compose.yml` (stack mode DB `web` + `mariadb`, agnostique : réseau `proxy` externe, labels Traefik en `${APP_NAME}`/`${DOMAIN}`, aucun domaine/hébergeur en dur) et `deploy.sh` (génère secrets/`.env` une seule fois, dérive `VITE_PROXY_URL`/`APP_URL`/`SMTP_FROM` du `DOMAIN`, build + up sous `-p ${APP_NAME}`).

```bash
ssh vps "spawn up chartsbuilder git@github.com:bmatge/dsfr-data.git --dns api --mail real --keep"
# → https://chartsbuilder.miweb.run (cert dédié DKIM, mail réel signé)
```

DB **vierge** : le premier compte inscrit reçoit le rôle admin. Les secrets (`ENCRYPTION_KEY`, `JWT_SECRET`, `DB_*`) vivent dans `/opt/apps/chartsbuilder/.env` sur le VPS — à sauvegarder hors serveur, **ne JAMAIS les régénérer en place**.

### 10.7 Déploiement legacy (ancien VPS, dual-mode)

Le repo s'appelle `dsfr-data` mais le projet Docker historique s'appelle `datasource-charts-webcomponents`. Le `.env` doit contenir `COMPOSE_PROJECT_NAME=datasource-charts-webcomponents` pour réutiliser les volumes existants. Déploiement : `./docker/deploy-server.sh` (ou `./docker/deploy.sh` en mode statique).

**Self-hosting** (domaine arbitraire, reverse externe) : procédure complète dans `docs/DEPLOYMENT.md` §"Configuration self-hosted" (3 scénarios + contrat exhaustif des chemins `/grist-proxy/`, `/tabular-proxy/`, `/albert-proxy/`, etc.). Chaque bloc `location /*-proxy/` dans `docker/nginx.conf` et `nginx-db.conf` est annoté `DESACTIVABLE`.

---

## 11. Notes importantes

- Les fichiers `.js` dans `packages/core/src/` sont des artefacts de build — **ne pas les modifier**.
- Toujours lancer `npm run build` après modification des composants.
- Docker : `docker compose up -d --build` (volume `beacon-logs` pour persister le monitoring entre redémarrages).
- APIs externes : Grist (docs.getgrist.com, grist.numerique.gouv.fr), Albert (albert.api.etalab.gouv.fr), ODS (`*.opendatasoft.com`), Tabular (tabular-api.data.gouv.fr), INSEE Melodi (api.insee.fr/melodi).

---

## 12. Couplages non-évidents ⚠️

> **Le cœur de cette carte** ([ADR-053]). Ce qu'on oublie en touchant le code et qui casse à distance.
> Liens `chemin:ligne` sans code copié — vérifier la source si un numéro a glissé.
>
> **On ne cite qu'un numéro d'issue.** Les lettres de lot (D1…D5 du plan de vérification,
> DA…DF d'une session) sont locales à un plan et à une session : trois schémas différents ont
> déjà désigné les mêmes issues, et une entrée de cette carte les a mélangés (#874). Seul le
> numéro d'issue est stable.

- **Une source n'a qu'UN regroupement serveur** (#765) — `dsfr-data-source.ts` (`_groupByOverlay`, `_aggregateOverlay`, `_orderByOverlay`) : ces overlays ne sont pas clés par émetteur (le `where` l'est, ADR-031) et la source sert ses lignes à tous ses abonnés. Une query qui délègue son `group-by` sur une source partagée réécrivait les données des voisins (mesuré : KPI à 11 au lieu de 3 080, deux graphiques au même regroupement). `dsfr-data-query` ne délègue donc group-by / aggregate / order-by que si elle est la seule lectrice de la chaîne de relais (`_otherChainReaders`) ; le `where`, lui, est clé par émetteur (ADR-031) et part **avec ou sans group-by** dès que la query est seule lectrice (#856) — c'est ce qui lève l'attente d'un `require-where` (#854). **Qui lit la chaîne se lit dans un registre d'instances** (`utils/instance-registry.ts`, #836), pas dans le document : chaque composant qui s'abonne s'y inscrit à `connectedCallback` (les deux mixins, `TransformerMixin` et `SourceSubscriberMixin`) et s'en retire à `disconnectedCallback`, là où `readersOf()` faisait un `document.querySelectorAll('*')` par saut de chaîne, à chaque négociation. Deux conséquences non évidentes : (a) l'inscription **notifie**, et tout abonné qui arrive sur une chaîne déjà déléguée la fait renégocier — plus seulement une autre query, qui était le seul émetteur de `dsfr-data-delegation-contested` (#853) ; (b) l'inscription a lieu au **rehaussement**, et l'ordre des `customElements.define` (l'ordre des exports de `index.ts`) définit `dsfr-data-query` avant `dsfr-data-normalize` : à sa première négociation, une query derrière un relais voyait un `HTMLElement` nu, sans `getAdapter()`, et ne déléguait rien (#855). C'est le signal du registre qui refait la négociation — dans la même tâche que l'évaluation du module, donc avant le premier fetch, différé d'une macro-tâche par `_scheduleFetch`. Un composant `dsfr-data-*` qu'aucune définition ne rehausse n'est plus compté comme lecteur. **Couplage à ne pas casser** : l'inscription a lieu APRÈS l'initialisation du composant, donc après sa négociation — sur une page à deux queries, la première renégocie sans voir encore la seconde et redélègue, et c'est l'inscription de la seconde qui libère ; aucun `group_by` transitoire ne part au serveur uniquement parce que tout cet enchaînement tient dans une seule tâche, le fetch étant différé d'une macro-tâche par `_scheduleFetch`. Déplacer l'inscription ou le fetch dans une autre tâche ferait lire des lignes agrégées aux voisins le temps d'un aller-retour. Côté export (`shared/dashboard/export-html.ts`, `dedicatedSourcePlan`), un graphique agrégé sur une source à adaptateur partagée reçoit sa **source dédiée** (`<base>--<widget>`), ajoutée aux cibles des blocs de filtres — c'est ce qui garde l'agrégation serveur. Les facettes n'exposant pas `getAdapter`, une query derrière elles ne délègue jamais. **KPI** (#810) : sur Opendatasoft, l'export lui donne une source dédiée à agrégat serveur (`select="sum(x) as x__sum"`, `where` ODSQL via `filterToOdsql`), sur Tabular un comptage lit `meta:total` — la source partagée plafonne ses lignes à `max-records`. Côté adaptateur ODS, un `select` purement agrégé sans `group_by` part en UNE requête `limit=1` (`_fetchAggregateOnly`) : l'API répète la valeur sur chaque ligne et rend `[]` quand le filtre ne garde rien (ligne synthétisée, `count` 0).
- **La délégation se juge au BOUT de la chaîne** (#1199) — `dsfr-data-query.ts` (`fetchingSourceOf`, `sourceIsGrouped`, `sourceAliases`, `transformsSchema`). Une query qui délègue à travers un relais (normalize, facettes…) ne regardait que le maillon immédiat. Trois conséquences mesurées par le banc : (a) une source qui porte déjà son regroupement (`group-by`, `aggregate`, ou `count(*) as n` dans son `select`) voyait le sien REMPLACÉ par celui de la query — chiffre faux de deux ordres de grandeur (BUG-026) ; (b) un `where` sur un alias que la source fabrique partait au portail, avant le regroupement : 400, et l'adaptateur ODS condamnait l'export de TOUT le jeu — il ne le fait plus que sur un 404 (BUG-027) ; (c) `dsfr-data-query` n'implémentait pas `transformsSchema()`, et la remontée s'y arrêtait : une query en aval déléguait sous des noms renommés (BUG-036). La query y répond désormais : `true` si elle regroupe, agrège ou éclate, sinon la réponse de sa source.
- **Un regroupement gardé côté client ne se calcule pas sur UNE page** (#1242) — `dsfr-data-query.ts` (`_refusePagedAggregate`, `_clientAggregationAttrs`), `transformer-mixin.ts` (`emitTransformedData`). Une query garde son regroupement côté client pour une dizaine de raisons (part ou cumul, `explode`, agrégat sans `group-by`, fonction que l'adaptateur ne traduit pas, transformateur amont qui change le schéma, chaîne partagée #765, source déjà regroupée #1199, `needsClientProcessing`), et calcule alors sur les lignes REÇUES ; or une source qui pagine au serveur n'en livre qu'une page. Mesuré sur 137 lignes en pages de 40, à l'identique sur Opendatasoft, Tabular et Grist : part de la France 15,03 % au lieu de 14,62 %, somme 39 220 000 au lieu de 127 684 000, sans un mot. La règle est CONDITIONNELLE (arbitrage du 2026-10-04) et se juge **au traitement**, sur la meta de l'amont (`serverSide`, relayée par les transformateurs) et l'état de délégation — pas à la négociation, qui ne sait pas encore si l'adaptateur rendra des groupes : (a) la source qui CHARGE (`fetchingSourceOf`) porte `server-side` → des attributs corrigent le montage (sans `server-side`, la même source charge le jeu entier ; le regroupement délégable peut être porté par une source dédiée) : **erreur de configuration**, `data-dsfr-config-error` + `emitTransformerError`, aucun chiffre ; (b) sinon — mode URL `paginate`, émetteur tiers — aucun attribut ne charge le jeu entier (sans `paginate`, l'API rend sa page par défaut : 20 lignes sur l'API tabulaire) : **statu quo**, calcul sur la page, `console.warn` une fois et réserve `aggregate-on-page`. Quatre choses non évidentes : (1) jugé sur le MONTAGE, jamais sur le nombre de lignes — une page qui contient par chance tout le jeu passe en erreur aussi, parce que le `total` d'une réponse regroupée ment (#641) et qu'un chiffre juste aujourd'hui serait faux au premier ajout de lignes ; (2) une query qui délègue réellement (`_serverDelegated.groupBy` et pas de `needsClientProcessing`) ou qui ne regroupe pas n'est pas touchée — c'est l'usage normal de `server-side` ; (3) le marqueur est posé au traitement, donc retiré par la query elle-même quand la source cesse de paginer (les autres erreurs de la query sont posées à la négociation et retirées par le mixin à la réinitialisation) ; (4) `caveats` est désormais une réserve **par étape** : le mixin retire celles de l'amont AVANT `transformMeta`, pour que la query puisse poser la sienne — un transformateur ne relaie toujours pas celles de sa source. Ce que la règle ne couvre pas : un `dsfr-data-kpi` ou un `dsfr-data-chart` branché DIRECTEMENT sur une source paginée agrège toujours la page reçue (c'est l'export qui l'évite, `serverPaginatedSources`, ADR-109) ; un `where`, un `order-by` ou un `limit` de query restés côté client derrière une page n'opèrent que sur elle ; une jointure dont le côté DROIT pagine ne le dit pas (la meta relayée est celle du côté gauche).
- **Une page réécrite par `innerHTML` connecte AVANT de déconnecter** (#1164, mesuré dans Chrome) — `dsfr-data-query.ts` (`readersOf`, `_onInstanceRegistered`, `_clearsOnDeparture`). Le Builder carto régénère son aperçu par `canvas.innerHTML = code` : source et query renaissent **sous les mêmes ids**, et les `connectedCallback` des nouvelles instances courent avant les `disconnectedCallback` des anciennes (jsdom fait l'inverse : un test unitaire ne reproduit pas le défaut, d'où des contrôles `delegation/where-delegue-apres-regeneration` et `where-garde-quand-seule-la-query-renait` en vrai navigateur). Trois règles en découlent : (a) un élément **détaché** n'est pas un lecteur, même s'il est encore au registre — sinon la nouvelle query se croit partagée (#765) et garde son `where` côté client ; (b) une query détachée ne **renégocie** plus — sa renégociation envoyait à la source homonyme l'effacement de son `where` ; (c) la libération au départ est portée par **instance** : rien si la source déléguée a été remplacée, et rien de ce qu'une query homonyme délègue encore à la même source (elle a repris la clé `query-<id>`). Même famille que la garde de purge de `dsfr-data-source.disconnectedCallback` (#893).

- **Piège `import.meta.env` (substitution statique Vite)** — `packages/shared/src/api/proxy-config.ts:74` (et `:84`, `:94`, `:107`, `:149`). Vite substitue `import.meta.env.VITE_*` par **string-matching** à la compilation. Toute indirection (`const m = import.meta as any; m.env.VITE_PROXY_URL`) **casse le match silencieusement** → le bundle embarque l'ancienne valeur en dur (l'URL d'une ancienne instance a fui pendant des mois ; corrigé par PR #172, epic #168). **Toujours** accès direct `import.meta.env.VITE_*`. Cf. ADR-026.
- **Le mode du build de la lib ne se déduit pas de `NODE_ENV`** (#716) — `scripts/build-lib.ts` est lancé par `vite-node`, qui pose `NODE_ENV=development`. Vite en déduisait `import.meta.env.DEV === true` et **pliait à la compilation** la garde de `isViteDevMode()` (`packages/shared/src/api/proxy-config.ts:149`) : le **paquet npm publié** ne testait plus que l'hôte, et tout intégrateur développant sur `http://localhost:3000` recevait des chemins `/…-proxy/` relatifs inexistants chez lui — exactement ce que la frontière #319 excluait. Le signal est désormais **explicite** dans `build-lib.ts` (`mode` + `define` de `import.meta.env.DEV`), et `DSFR_DATA_DEV_BUILD=1` rouvre le chemin de développement. Conséquence à connaître : `docker compose up -d --build` en local **sans** `VITE_PROXY_URL` appelle désormais les API en direct au lieu de passer par les routes `/…-proxy/` de nginx (`docker/nginx.conf`) — poser `VITE_PROXY_URL=http://localhost:8080`, ou `window.DSFR_DATA_PROXY = { baseUrl: '' }` au runtime. Garde-fou : `tests/lib-dev-mode-guard.test.ts` grep les bundles produits (rejoué **après** le build dans la CI, sinon `dist/` n'existe pas encore et il est ignoré). Détail : `docs/DEPLOYMENT.md` §« Servir un bundle construit sur localhost ».

- **Cascade proxy 3 dimensions** — `proxy-config.ts:74-94`. `BEACON_BASE_URL = VITE_BEACON_URL || (PROXY_BASE_URL_EMBED = VITE_PROXY_URL_EMBED || (PROXY_BASE_URL = VITE_PROXY_URL))`. Aucune régression sans changement `.env` explicite (#180). Si tu modifies une variable, vérifie l'effet en cascade sur les deux dimensions en aval.

- **`getProxyConfig()` repositionné sur la dimension EMBED** — `proxy-config.ts:133` et `:246` utilisent `PROXY_BASE_URL_EMBED`, **pas** `PROXY_BASE_URL` runtime. Raison : les adapters de `packages/core` tournent dans le bundle lib, chargé **indifféremment** dans l'app OU sur un site tiers → côté lib c'est l'embed qui fait foi. Modifier ça sans comprendre fait pointer les widgets tiers vers le mauvais proxy.

- **Le relais n'est PAS une quatrième dimension d'URL** (ADR-155, #1232) — `packages/shared/src/api/relay.ts` (`resolveRelayUrl`). `relay-url` et `window.DSFR_DATA_RELAY` se lisent au runtime, jamais dans `import.meta.env` : ajouter une `VITE_RELAY_URL` ferait entrer une URL dans le bundle publié et rouvrirait le piège de la cascade ci-dessus. `proxy-url` et `relay-url` désignent **deux contrats** (endpoints dédiés et `/cors-proxy`, toutes méthodes, en-têtes transmis — contre liste blanche, GET seul, aucun en-tête) : un `proxy-url` pointé sur un serveur qui n'a pas de route de relais ne relaie rien, et inversement.

- **Un adaptateur n'est relayé que s'il passe par `resolveTransportUrl` et `transportFetch`** (ADR-155) — `packages/shared/src/api/relay.ts`, garde statique dans `tests/source-relay.test.ts`. La réécriture vers le relais n'est pas dans la source : elle est à l'unique point où chaque adaptateur transforme son URL cible en URL à appeler. Un adaptateur **tiers** enregistré par `registerAdapter` qui appelle `fetch` ou `getProxiedUrl` lui-même part en direct, relais ou pas — et sous une CSP `connect-src 'self'` il est bloqué. Même chose pour tout nouvel appel réseau ajouté à un adaptateur de la bibliothèque : le garde le refuse. L'export Parquet de Tabular ne passe pas par ce point (deux hôtes, pas de `getProxiedUrl`) : avec un relais, la source retombe sur la pagination.

- **Les contrôles de chemin du relais existent en TROIS exemplaires** (ADR-155) — `proxy/relay/node/target.mjs` (`isSafePath`, `isSafeSearch`), `packages/shared/src/api/relay.ts` (`isRelaySafePath`, `isRelaySafeSearch` : la bibliothèque n'envoie pas au relais ce qu'il refuserait) et la `map $request_uri $relais_cible` de `proxy/relay/nginx/relais-http.conf`. Rien ne les partage — le relais est hors workspace, nginx n'exécute pas de JavaScript — : `tests/relay/library-through-relay.test.ts` et `tests/relay/nginx/extrait-nginx.test.ts` les gardent égaux sur un corpus. Modifier l'un sans les deux autres fait partir au relais des requêtes qu'il refuse (400), ou l'inverse.

- **Deux règles du relais nées de la relecture de sécurité** (#1254, `docs/RELAY.md` §4), à connaître avant de toucher à un relais ou à ce qui est placé devant : **C-DOS-5** — derrière un mandataire, l'adresse du visiteur se lit dans un en-tête que le mandataire *pose* (`proxy_set_header X-Forwarded-For $remote_addr;`), jamais dans un en-tête qu'il transmet ; un `proxy_pass` nu avec `trustedProxies` donne un quota par adresse forgée. **C-CACHE-6** — une 401, 403, 404 ou 410 de l'amont purge l'entrée du cache, sinon la panne suivante ressert en « périmé » la donnée que le portail vient de retirer. Le relais Node tient les deux ; nginx seul ne tient la seconde qu'en régime établi (`proxy/relay/nginx/README.md`).

- **Skills validées par introspection Lit** — `packages/shared/src/skills/skills.ts` ⇒ couvert par `tests/skills/skills-reference.test.ts` (partie générée) et `tests/skills/skills.test.ts` (partie rédigée). Depuis #512 la référence des composants est **générée** depuis le custom-elements manifest : le test introspecte les `elementProperties` Lit de chaque composant `dsfr-data-*` et vérifie que la référence générée les couvre exactement, puis que le fichier commité est bien le rendu du manifeste. **Tout attribut ajouté sans `npm run build:skills` fait casser le test.** Les types de graphiques, opérateurs de filtre, fonctions d'agrégation et palettes restent vérifiés sur le texte rédigé à la main.

- **`@customElement` enregistre les tags par side-effect (issue #177)** — l'import d'un fichier décoré `@customElement('app-…')` (chrome interne, `packages/app-ui/src/*.ts`) enregistre le tag dès l'évaluation du module. Conséquence : les `app-*` peuvent embarquer dans le bundle npm public **même sans export** si la chaîne d'imports les atteint. Surveiller l'arbre d'imports du point d'entrée lib (`packages/core/src/index.ts`) et la frontière lib/app (#319) ; valider en grepant les bundles produits.

- **Modales DSFR — `data-fr-opened` ne suffit pas** — `packages/app-ui/src/auth-modal.ts:278-282` : il faut forcer `style="display:flex;opacity:1;visibility:visible"` inline en plus de `data-fr-opened="true"`, sinon la modale reste invisible (CSS DSFR). Reproduire ce pattern pour toute nouvelle modale (`password-change-modal.ts`, `share-dialog.ts`, etc.).

- **`check:accents` matchait dans le CHANGELOG généré** — `scripts/check-french-accents.sh` (pré-filtre `git grep`, exclusions ligne 109 ex. `grist.numerique.gouv.fr`). Garde-fou CI : le script peut produire des faux positifs sur du contenu généré (CHANGELOG, sous-repos). Si un nouveau fichier généré contient des mots ciblés, ajouter une exclusion plutôt que de désactiver le check.

- **`tsc` et Vite ne resolvent pas `@dsfr-data/shared` au meme endroit** — `apps/*/vite.config.ts:13` aliase `@dsfr-data/shared` vers `packages/shared/**src**`, mais `tsc` ignore cet alias et suit les `exports` du `package.json` (`packages/shared/package.json`), qui pointent vers `dist/*.d.ts`. Les deux moities de `tsc && vite build` voient donc **deux versions differentes du meme package** : le bundle est toujours a jour, le typage peut dater. Consequences en local, dans les deux sens : un `dist/` perime fait apparaitre des **erreurs de type fantomes** (une signature elargie dans `src` que `tsc` ne voit pas encore — cas vecu sur `confirmDialog`, #543), et inversement un nouvel export ajoute dans `src` reste invisible a `tsc` (`has no exported member`) alors que Vite le bundle sans broncher. Meme piege avec `packages/app-ui` (`main: dist/app-ui.esm.js`), ou un `dist/` perime a produit un **echec e2e fantome** (« position: static », session du 2026-09-02). **Reflexe : `npm run build:shared && npm run build:app-ui` apres un `git pull` ou une modif de `packages/shared/src`, avant de croire un `tsc` local.** La CI n'est pas exposee : `ci.yml:69` lance `build:shared` avant `typecheck` (`:72`) et `build:apps` (`:94`).

- **Deux chemins d'import, un seul aplatissement** — `packages/shared/src/providers/flatten.ts`. Un jeu de donnees entre dans l'app par deux routes independantes : le **chemin composant** (adapters de `packages/core`, ex. `insee-adapter.ts:234`) et le **chemin connexion** (`apps/sources/src/connections/api-explorer.ts:267`). Les providers dont les enregistrements sont imbriques (INSEE en `attributes`/`dimensions`/`measures`, Grist sous `fields`) doivent produire **exactement les memes noms de colonnes** par les deux routes, sinon un graphique construit depuis une connexion casse quand la meme source est rechargee par un composant. La strategie est donc declaree une fois dans `ProviderConfig.response` (`flattenRecord`, sinon `nestedDataKey`) et appliquee par `flattenProviderRecords()`, partage par les deux. **Piege historique** : `requiresFlatten` et `nestedDataKey` ont existe pendant des mois **sans aucun consommateur** — les observations INSEE arrivaient en `[object Object]` dans les tables du chemin connexion (#586). Ajouter un provider imbrique sans renseigner l'un des deux champs reproduit le bug en silence.
  **Troisieme route, le mode URL de `dsfr-data-source` (#1136)** : `detectProvider(url)` une fois en tete de `_fetchViaUrl`, puis `flattenProviderRecords(lignes, provider.response)` — le fournisseur est reconnu au CHEMIN (`/api/docs/…/tables/…` pour Grist, `melodi/data/…` pour INSEE), donc aussi derriere un proxy. L'ancien `flattenGristEnvelope` (test de forme dans le composant, #482) est supprime. L'`id` Grist : `GristAdapter._flattenRecords` et le mode URL (`stripEnvelopeKeys` dans la source) le retirent — une liste sans `fields` n'affiche pas d'`id` technique (arbitrage #1136) ; seul le chemin connexion de l'app Sources (`flattenNestedKey`) le garde. La convention `paginate` du mode URL (`page`/`page_size` en requete, `data` + `meta.{page,page_size,total}` en reponse) est declaree dans `GENERIC_CONFIG.pagination` (`params`, `serverMeta`) et lue par la source.

- **La version est estampillee a deux endroits, un seul etait synchronise** — `scripts/sync-versions.ts` propage la version de `packages/core/package.json` vers `packages/core/src/version.ts`, mais la skill Claude Code `skills/dsfr-data/SKILL.md` l'estampille **aussi**, depuis `scripts/build-skills-claude.ts:20-26`. Son test-garde `tests/skills-export.test.ts:50` compare le fichier commite a une generation fraiche : apres le bump de `changeset version`, le SKILL.md commite portait encore l'ancienne version et **toute PR de release echouait sur ce test** (vecu sur la 0.19.0, PR #528 — 4070 tests verts, 1 rouge). `version-packages` enchaine donc `build:skills-claude` apres `sync-versions`. **Tout nouvel artefact commite qui embarque la version doit etre ajoute a cette chaine**, pas seulement a `sync-versions.ts`. Second etage du piege : `build:skills-claude` chargeait le guide depuis l'ancien Assistant IA, qui importait `@dsfr-data/shared` — donc `packages/shared/dist` (voir le point precedent sur tsc vs alias Vite). Depuis #1081 le guide vit dans `packages/shared/src/skills/` et n'importe plus qu'en relatif : la chaine ne lit plus `dist/`, mais la regle ci-apres reste. Le workflow Release ne fait que `npm ci`, sans `build:shared` : la chaine a echoue en CI sur `Cannot find package '@dsfr-data/shared'` alors qu'elle passait en local, ou le `dist/` trainait d'un build precedent. `version-packages` lance donc `build:shared` lui-meme, comme le fait deja `release-publish`. **Un script de release doit etre autosuffisant : ne jamais supposer qu'un `dist/` existe.**

- **INSEE Melodi : les donnees et leurs libelles sont deux ressources** — `packages/shared/src/providers/insee-labels.ts`. `/melodi/data/{id}` ne renvoie que des codes SDMX (`AGE: "Y65T74"`, `GEO: "2025-DEP-01"`) ; les libelles vivent sur `/melodi/range/{idDataset}`, qui liste **les seules modalites presentes dans le jeu**. Ne pas confondre avec `/datastructure/{id}` : il renvoie `GEO` **vide** (referentiel geographique servi ailleurs) et les listes de codes completes — 281 modalites d'age contre les 7 utilisees. Cle de jointure selon `type` : `code` pour les modalites, **`id`** pour le geo (les observations portent `2025-DEP-01`, pas `01`). Comme pour l'aplatissement, la resolution est appliquee **par les deux chemins d'import** (adapter `packages/core` et `apps/sources/src/connections/api-explorer.ts`) via le meme index, sinon les colonnes divergent (#586). Le cache est **en memoire seule** et memorise la promesse, pas le resultat, pour mutualiser les chargements concurrents ; `/range` annonce `cache-control: max-age=600` et le cache HTTP prend le relais. **Jamais de `localStorage` ici** : son quota est ce que le volet A de #592 vient de desaturer.

- **Les encarts de carte sont des flottants : jamais de `display: flex` sur l'hôte `dsfr-data-map`** (#643, #825, revue 2026-09-13) — `packages/core/src/components/dsfr-data-map.ts:1185` (commentaire « flux normal, pas de flex ») et `:1284` (règle `dsfr-data-map:fullscreen`). Les `dsfr-data-map-inset` s'écoulent SOUS le volet principal par `float` ; dans un conteneur flex le `float` est ignoré, chaque encart devient un item empilé et la somme de leurs hauteurs écrase le volet (mesuré : 1400×0 au lieu de 1400×704). La contrainte était écrite en commentaire dans le fichier même que #780 modifiait — elle vit désormais ici. En plein écran, la hauteur du volet est donc posée en JS (`_layoutFullscreenPane` : écran moins l'enveloppe des encarts) et **rejouée par le `ResizeObserver`** tant que le plein écran dure : en mode ratio (`height="60%"`), le rappel `applyRatio` reposait largeur × ratio dès l'entrée (#830). Tout changement de la mise en page de la carte se mesure en navigateur (`e2e/map-fullscreen.spec.ts`) — happy-dom ne calcule ni float, ni flex, ni hauteur, et les tests unitaires de #780/#825 étaient verts sur le défaut.

- **Une `dsfr-data-map` contient d'autres `dsfr-data-map` : toute recherche de couches se borne à SA carte** (BUG-034, #1229) — `packages/core/src/components/dsfr-data-map.ts` (`_ownChildren`), `dsfr-data-map-layer.ts` (`_onMapReady`, `_updateMapDescription`, `_insetFrame`) et `dsfr-data-map-inset.ts` (`_build`). Un encart pose une mini-carte DANS la carte hôte, avec un clone de chaque couche : un `this.querySelectorAll('dsfr-data-map-layer')` écrit sur l'hôte atteint donc aussi les clones. C'est ce qui produisait le défaut : à son initialisation, l'hôte redisait « prête » aux couches d'encarts **déjà** initialisés (l'ordre dépend de la reprise après l'`import()` de Leaflet, donc intermittent), et `_onMapReady` refaisait son groupe Leaflet sans retirer le précédent — un groupe orphelin, plein, que plus aucun rendu ne vidait : 8 cercles pour 4 lignes, puis 6 pour 2 après un filtre. Deux défenses, l'une sans l'autre ne suffit pas à le garantir : l'hôte ne notifie que les éléments dont `closest('dsfr-data-map')` est lui-même, et `_onMapReady` est **idempotente** (même carte : rien ; autre carte : les groupes de l'ancienne sont retirés). Trois autres conséquences du même emboîtement, tenues au même endroit : la description de l'hôte ne compte pas les clones ; un clone perd `bbox` (il poussait la clause de SON emprise sous la clé `map-bbox` de la couche d'origine, et la source se retrouvait filtrée sur le dernier encart prêt) ; un clone garde l'id de sa couche d'origine dans `data-inset-clone-of` (`utils/map-inset-clone.ts`), sans quoi le `for` d'une timeline ne le retrouve pas. Le coût, lui, se règle dans le rendu : la couche d'un encart ne trace que son cadre élargi de la portée des symboles (`_symbolReachPx`), **après** le plafond et les échelles — filtrer avant donnerait à chaque encart ses propres classes et ses propres rayons, et la légende de la carte hôte mentirait sur l'encart. Garde-fous : `tests/map-inset-clone.test.ts`, `e2e/map-insets.spec.ts` (ordre réel d'initialisation, formes posées par carte, une seule requête), contrôles `affichages/carte-encarts-entites-par-emprise-bug-034` et `canari/canari-encart-entites-remplacees`.

- **L'empilement de la carte se joue sur l'HÔTE, jamais sur le conteneur Leaflet** — `packages/core/src/components/dsfr-data-map.ts` (règles `dsfr-data-map` et `.dsfr-data-map__container` de la feuille injectée) et `dsfr-data-map-popup.ts` (`.dsfr-data-map-popup__panel`). Le mobilier flottant de la carte — sélecteur de fond (#744), bouton de plein écran (#780), bandeau max-items — est posé **en frère** du conteneur Leaflet, pour être atteint au clavier avant la carte ; le volet latéral d'un popup en `mode="panel-*"` est posé **dedans**, pour ne pas recouvrir les encarts. Les deux ne concourent donc dans le même contexte d'empilement que si le conteneur n'en ouvre pas : Leaflet lui pose `position: relative` en style en ligne, et un `z-index: 0` suffisait à sceller tout son sous-arbre sous le mobilier — le volet, pourtant à 1001, passait sous le sélecteur à 1000, dont il masquait le titre et les premières lignes. **Aucun z-index de descendant ne rattrape cela** : la frontière est portée par l'hôte (`isolation: isolate`), qui garde en plus le mobilier à 1000 de recouvrir l'en-tête de la page hôte — la Carto a dû se construire la sienne (`.carto-canvas`, `tests/apps/builder-carto/stacking.test.ts`). **Corollaire, mesuré** : le mobilier recouvre nécessairement les bulles Leaflet, et aucune valeur ne l'en empêche — `.leaflet-map-pane` est lui-même un contexte d'empilement (`position: absolute` + `z-index: 400` + `transform`), ses volets internes (popups à 700) n'ordonnent qu'entre eux ; au-dessus de 400 on couvre tout, en dessous on passe sous les tuiles. Ce qui doit couvrir le mobilier se pose donc hors du conteneur, ou l'accepte. Garde-fous : `tests/map-empilement.test.ts` lit la **structure** (aucun z-index sur le conteneur, `isolation` sur l'hôte) — l'ordre des nombres seul était déjà juste et n'a rien vu — et `e2e/layout-map.spec.ts` mesure l'empilement réel par `elementFromPoint`.

- **`reflect: true` reflète aussi la valeur initiale** (#822, 0.29.0 → 0.29.1) — `packages/core/src/components/dsfr-data-kpi.ts:227` (`col`) et `:241` (`span`), les DEUX seules propriétés reflétées de la lib. Une valeur initiale `''` posait `span=""` sur chaque KPI, et la largeur par défaut du groupe — `::slotted(*:not([col]):not([span]))`, `dsfr-data-kpi-group.ts:208-214` — cessait de s'appliquer : tous les KPI en `grid-column: auto`, `per-row` et `cols` historique compris. Sous 768 px, le `!important` de `kpi-group.ts:181` masquait tout. **Règle** : une propriété reflétée n'a pas de valeur initiale (`string | undefined`), et **tout test de colonnage s'exécute à ≥ 768 px et lit le style calculé ou l'attribut**, jamais le texte de la feuille (`cssText`) — c'est ce que les tests de #790 faisaient, vert sincère et inutile.

- **`cols` a deux sens, `per-row` et `span` priment** ([ADR-112], #790, #789) — `packages/core/src/utils/grid-layout.ts:111` (`BREAKPOINTS`) et `:145` (`parseScale`, grammaire commune `"1 md:2 lg:3"`). Sur `dsfr-data-facets` (`:309`) `cols` est une **largeur** en colonnes DSFR ; sur `dsfr-data-display` et `dsfr-data-kpi-group` c'est un **nombre par ligne**. Les deux harmonisations possibles cassaient un des deux camps en silence : d'où deux noms neufs, `per-row` (nombre par ligne, `kpi-group.ts:55`, `display.ts:103`, `facets.ts:327`) et `span` (largeur d'un KPI), l'ancien gardé sans échéance et sans avertissement. `per-row` prime sur `cols` s'ils sont posés ensemble (message de conflit commun). Bornes différentes et assumées : `display` ≤ 6, `kpi-group` diviseurs de 12. `dsfr-data-map-inset.width` réutilise `BREAKPOINTS` avec des longueurs CSS (`parseLengthScale`, `map-inset.ts`) : un texte portant un espace **ou** un point de rupture est une échelle (`"md:20%"` seul est valide, #830).

- **Tabular : un tri délégué sur plusieurs pages doit être TOTAL, et l'ordre total passe par une forme non documentée de l'API** (#1202, #1233, PG-033 / PG-034 du banc) — `packages/core/src/adapters/tabular-adapter.ts` (`_fetchAllPaged`, `_settlePagedSort`, `_totalOrder`, `_splitWhere`). L'API pagine par offset et n'applique qu'UNE clé de tri : de plusieurs `champ__sort`, seul le premier compte (mesuré le 2026-10-03). Sur une clé non unique, les ex-æquo changent d'ordre d'une page à l'autre — des lignes en double, d'autres jamais, **et un compte juste**, donc invisible à toute recette qui compte. La première page, triée, sert de sonde ; ensuite, dans l'ordre : (a) tri déjà total (regroupement sur la seule colonne triée, tri sur `__id`) → rien ne change ; (b) tout le jeu est voulu et tient sous `max-records` → relu SANS `__sort` et trié par `sortRows`, lignes brutes comme groupes (une requête de plus) ; (c) `limit` ou plafond → la lecture repart avec un ordre total écrit dans la VALEUR du tri, `champ__sort=asc,"__id".asc` (ou les autres colonnes du `group-by`), que l'API passe telle quelle au `order=` de PostgREST. **Cette forme (c) n'est écrite dans aucune documentation de l'API** : si elle est refusée (400, sans en-tête CORS), l'adaptateur le retient, relit des groupes sans tri, garde le tri simple pour des lignes brutes et pose la réserve `unstable-sort` (meta `caveats`, constat `pipeline/reserve-serveur`). Si elle venait à être IGNORÉE sans erreur, rien ne rougirait ici : c'est le contrôle vivant `banc-adaptateurs/tabular-ssmsi-pertes-silencieuses-vivant` qui la garde, chaque nuit. Conséquences : (1) l'ordre d'un chargement complet multi-pages est celui du comparateur du pipeline (vides, nombres, textes — `2A` après `976`), celui d'un chargement d'une page ou tronqué est celui de PostgreSQL ; (2) en pagination serveur (`fetchPage`, #1274) le jeu n'est jamais relu, donc seul (c) existe : le tri demandé est complété de la même clé (`_pageSortKey`), page par page ; refusée, la page est redemandée avec le tri simple, le refus est retenu (`_totalOrderRefused`, jamais après une acceptation : `_totalOrderAccepted`) et la réserve `unstable-sort` posée. SANS tri, rien n'est ajouté : l'API sert alors les lignes dans l'ordre de `__id`, stable d'une page à l'autre (mesuré le 2026-10-12, SSMSI `annee = 2025`, cinq pages de 50 : mêmes 250 lignes, même ordre, même temps que `__id__sort=asc` ; remesuré le 2026-10-13 sur tout `annee = 2025`, 1 818 lignes en dix pages de 200, deux passages, et sur 300 lignes d'une ressource de 34 826) — c'est l'hypothèse de (b). **Elle n'est écrite dans aucune documentation, mais elle est posée par le code de l'API** (#1279) : `api_tabular/core/query.py` ajoute `order=__id.asc` à toute requête qui ne porte ni tri ni agrégat (`if not sorted and not aggregators`). Demander `__id__sort=asc` n'apporterait donc rien, et changerait toutes les URL sans tri. **Ce code ne couvre pas les GROUPES** : une requête regroupée sans tri part sans `order`, et l'ordre de ses groupes est celui que PostgreSQL choisit (mesuré : 1 818 groupes en dix pages de 200, tous distincts, dans un ordre de hachage, le même sur deux passages). La relecture de (b) et la pagination de groupes sans tri reposent sur cette stabilité mesurée, non garantie — choix laissé ouvert dans #1279 ; (3) un `order-by` à plusieurs clés délégué sur une seule page n'est trié que sur la première. Même fichier, même famille, **seconde forme non documentée** (#1233, arbitrage du 2026-10-04) : une liste `in` / `notin` dont une valeur porte `(`, `)`, `,` ou `"` part au serveur avec cette valeur ENTRE GUILLEMETS (`quoteInValue`, `\` et `"` échappés par `\`) — nue, `__in` l'écarterait sans erreur et `__notin` n'exclurait plus rien ; citée, l'API la passe telle quelle au `in.(…)` de PostgREST, qui la lit (mesuré le 2026-10-04 : `indicateur__in=Homicides,"Usage de stupéfiants (AFD)"` → 202 lignes en une requête, `__notin="…"` → 1 717, `"Elève, étudiant","Contremaître, agent de maîtrise"` → 789 = 38 + 751). Seules les valeurs qui en ont besoin sont citées : tout citer marcherait (`nombre__in="3","11"` rend les 18 lignes de `3,11`), mais étendrait la dépendance à toutes les listes, qui marchent aujourd'hui par la forme documentée. La clause part ainsi de la source comme d'une query (`supportsServerWhere` ne la refuse plus), en chargement complet comme en pagination serveur, et un `group-by` posé à côté reste délégué. **Le repli, si l'API refuse la forme** (400 — sans en-tête CORS, donc une erreur réseau opaque dans le navigateur : les deux sont traitées pareil) : `fetchAll` retire la clause du `where`, charge les lignes des autres clauses et la calcule (`_fetchAllFilteredLocally`, `matchesInClause`, sémantique du filtre de `dsfr-data-query` — le chemin ordinaire de la 0.45.0) ; un `group-by` à côté n'est alors plus délégué (`needsClientProcessing`), et la réserve `in-quoted-refused` le dit au Diagnostic. `fetchPage`, qui n'a pas de repli côté client, redemande la page avec la liste NUE : résultat incomplet, réserves `in-quoted-refused` et `in-values-dropped`. Un refus n'est retenu (`_quotedIn`, par hôte) que si le repli, lui, aboutit — une panne réseau ou une requête fautive pour une autre raison échoue aussi au repli et remonte telle quelle — et jamais après qu'une réponse a lu la forme (`accepted` : une panne en cours de pagination n'est pas un refus). Comme pour l'ordre total, une API qui IGNORERAIT la forme sans erreur ne rougirait rien ici : le même contrôle vivant la garde (202 et 1 717). Le faux serveur (`tests/builder-e2e/api-fixtures.ts`, `repondreTabular`, `lireListeTabular`) reproduit les comportements mesurés — ex-æquo instables, un seul `__sort` lu, valeur de tri composée, parenthèse NUE écartée de `__in` / `__notin`, valeur citée lue d'un seul tenant, échappement par `\`, guillemet jamais refermé qui ne rend rien : l'adoucir rend verts des contrôles qui ne gardent plus rien.
- **Opendatasoft : `/records` pagine par offset SANS AUCUN ordre garanti — au-delà d'une page, l'adaptateur relit sur un ordre total fait des colonnes du jeu** (#1274) — `packages/core/src/adapters/opendatasoft-adapter.ts` (`_fetchRecords`, `_totalOrder`, `_composeTotalOrder`, `_sortableColumns`, `fetchPage`). Même famille que l'entrée Tabular ci-dessus, en pire : le défaut n'attend pas un tri non total, il touche un chargement SANS `order_by`. Mesure de l'issue (jeu `dgfip-taux-de-change`, Haïti, 321 lignes par pages de 100) : 297 à 303 lignes distinctes, faux dix fois sur dix ; par pages de 10, 237 à 254. **Le défaut est intermittent** — rejoué le 2026-10-12, 321 distinctes cinq fois sur cinq, pages de 100 comme de 10 : une page juste un jour est fausse le lendemain, et aucune recette ponctuelle ne le voit. `total_count` reste juste. **La règle** : (a) une seule page (≤ 100 lignes) → rien ne change, ni tri ajouté ni requête de plus ; (b) plusieurs pages (chargement complet ou tronqué par `limit` / `max-records`) → la première page, émise comme avant, sert de SONDE et est écartée ; la lecture repart du début sur un ordre total = le tri demandé, inchangé et en tête, puis la clé de départage. Coût : deux requêtes de plus (la sonde, et `/datasets/ID` lu une fois par jeu, mémorisé avec `describeFieldTypes`) ; (c) `server-side` → chaque page part sur cet ordre, la première comprise (les métadonnées sont lues avant elle) ; (d) `fetch-mode="export"` → une requête, non touché ; (e) requête regroupée SANS tri → non touchée : les groupes sortent ordonnés par leur clé (mesuré : 262 groupes sur trois pages, tous distincts, déjà triés) ; regroupée ET triée → les clés du `group_by` que le tri ne nomme pas départagent (`odsqlGroupKey` : l'alias d'une clé aliasée). **La clé de départage des lignes brutes est faite de TOUTES les colonnes triables du jeu**, dans l'ordre de ses champs — liste BLANCHE des types texte, nombre, date, booléen : un tri sur une géométrie est refusé (`order_by=geom`, `order_by=geo_point_2d` → 400 « Invalid field to sort on »), et un seul champ refusé fait tomber toute la requête, même en dernière clé. Pourquoi pas un identifiant de ligne : l'API en a un, `_record_id` (aussi `recordid`), triable et sélectionnable (mesuré sur data.economie.gouv.fr et data.opendatasoft.com ; `_id`, `_timestamp`, `_size`, que la documentation nomme dans son schéma, rendent 400 « Unknown field »), mais **il n'est écrit dans aucune documentation**, et son tri coûte le parcours de toutes les lignes retenues : 29,7 s à froid sur 1,7 million de lignes (`signalconso`), 3,6 s sur 171 000, 5,4 s sur 24 000, contre 0,2 s sans tri. Le tri sur toutes les colonnes : 0,15 s sur 24 000 lignes (sept colonnes), **5,5 s à froid puis 0,7 s sur 1,7 million (quinze colonnes)** — le coût réel de ce garde-fou sur un très gros jeu sans filtre, payé par la première page d'un tableau `server-side` ou d'un chargement plafonné. Sur un jeu filtré à quelques centaines de lignes, rien de mesurable. **Ce que la clé ne garantit pas** : deux lignes égales sur toutes les colonnes triables et distinctes par une colonne non triable (géométrie, fichier) restent ex-æquo. **Conséquences pour une page existante** : (1) sans `order-by`, les lignes d'un chargement de plus d'une page arrivent triées sur les colonnes du jeu (la première, puis la deuxième…) et non plus dans l'ordre arbitraire de l'API — un cumul (`running_sum`) calculé sans tri change avec lui, de même que les lignes retenues par un plafond (les N premières de la clé, et non N lignes quelconques) et l'ordre d'un tableau `server-side` non trié ; (2) deux requêtes de plus par chargement de plus d'une page. **Le repli** : la première requête qui porte la clé échoue (400, ou erreur réseau) → `TotalOrderRefused` ; l'adaptateur le retient par jeu (`_totalOrderRefused`), continue la pagination d'avant depuis la sonde (`fetchAll`) ou redemande la page sans la clé (`fetchPage`), avertit une fois en console et pose la réserve `unstable-pagination` (constat `pipeline/reserve-serveur`). Même issue quand les métadonnées sont illisibles ou qu'une clé de regroupement est une expression sans alias. Jamais un échec de la source là où elle marchait ; une panne APRÈS une première acceptation (`_totalOrderAccepted`) n'est pas un refus et remonte. Effet de bord assumé : avant toute acceptation, une page `server-side` qui échoue pour une autre raison est tentée deux fois. `buildServerSideUrl` reste synchrone : sans troisième argument (URL de diagnostic), il recompose l'ordre total dès que les colonnes du jeu ont été lues — l'URL montrée est celle qui part. Le faux portail (`tests/builder-e2e/api-fixtures.ts`, `repondreOdsRecords`) reproduit le défaut de façon déterministe : sur une page de rang impair, les lignes que le tri ne départage pas sortent dans l'ordre inverse ; il refuse un tri sur un champ inconnu ou non triable, et ses métadonnées (`repondreOdsMetadonnees(jeu)`) nomment TOUS les champs du jeu servi — un champ oublié manquerait à la clé et rendrait rouges des contrôles justes. Contrôles : `delegation/ods-pagination-*`, `ods-page-unique-inchangee`, `tabular-tri-serveur-page-deux`, `canari/canari-ods-pagination-sans-ordre`, et le vivant `banc-adaptateurs/ods-taux-de-change-pagination-vivant`, qui garde aussi l'acceptation de la clé par le vrai portail. Les autres adaptateurs qui paginent (Grist, INSEE Melodi, mode URL `paginate`) : entrée suivante.
- **Grist, INSEE Melodi, mode URL `paginate` : ce que la mesure a établi, chemin par chemin** (#1279, mesures du 2026-10-13) — `packages/core/src/adapters/grist-adapter.ts` (`buildServerSideUrl`, `fetchPage`, `_pageOrder`, `_sqlResultToObjects`), `insee-adapter.ts` (`_repeatedObservations`), `dsfr-data-source.ts` (JSDoc de `paginate`). L'issue listait ces chemins par lecture du code, comme « exposés en structure » à un ordre non total. La mesure a trouvé autre chose. **(1) Grist, `/records` : `offset` n'existe pas.** `limit=5&offset=5` rend les ids 1 à 5, comme `limit=5`, sans erreur (document public de grist.numerique.gouv.fr, 101 lignes) ; le source de grist-core (`app/server/lib/DocApiUtils.ts`, `QueryParameters`) ne lit que `sort` et `limit`, en paramètre ou en en-tête `X-Sort` / `X-Limit`. L'adaptateur demandait la page N par `limit` + `offset` : **un tableau `server-side` branché sur Grist montrait la première page à toutes les pages**, sans erreur, et « suivant » ne s'éteignait jamais. La page N part désormais en `limit = N × taille` et l'adaptateur n'en garde que la dernière tranche — la page N coûte N pages de transfert (Grist charge de toute façon la table entière pour trier), c'est le prix d'une API sans décalage. Un tri demandé est complété par `id`, l'identifiant de ligne de toute table Grist (`sort=-nombre,id` ; mesuré : `sort=-id&limit=3` → 101, 100, 99 ; colonne inconnue → 500 « unknown key ») : `/records` trie toute la table en mémoire par un tri stable, l'ordre y était déjà déterministe, mais il est ainsi le MÊME que celui du mode SQL, que l'adaptateur choisit à la place de `/records` selon les opérateurs du `where`. Sans tri : rien n'est ajouté, la table sort dans l'ordre des `id`. **(2) Grist, `/sql` : la réponse n'était pas lue.** L'API rend `{ statement, records: [{ fields: {…} }] }` (mesuré en GET et en POST), l'adaptateur attendait `{ records: [[v1, v2]], columns: [...] }` : chaque ligne d'un regroupement délégué, d'un agrégat ou d'un filtre à opérateur avancé devenait un objet VIDE, et les facettes serveur (`fetchFacets`, lecture positionnelle) n'avaient aucune valeur. `_sqlResultToObjects` lit désormais `fields` (l'ancienne forme reste lue) ; `SELECT *` rend `id` et `manualSort` avec les colonnes, ce que `/records` ne fait pas — non corrigé, voir #1279. **(3) Grist, `/sql` paginé** : `LIMIT` / `OFFSET` marchent (mesuré), mais le total d'une page était dit égal à son nombre de lignes — jamais de page deux — et l'`ORDER BY` n'avait pas de clé de départage, quand SQLite ne promet rien de l'ordre des ex-æquo d'une requête à l'autre, et rien du tout sans `ORDER BY`. Une page part désormais sur le tri demandé + `id` (lignes brutes) ou + les colonnes du `group-by` que le tri ne nomme pas (groupes) ; sans tri, sur `id` ou sur les clés de groupe. Le total est inconnu (`undefined`) tant que la page est pleine, comme en mode Records (#270). Le chargement complet (une requête) n'est pas touché, dans aucun des deux modes. **(4) INSEE Melodi : aucun tri n'existe.** La documentation n'en nomme pas, `sort=` et `order_by=` rendent 400 « La DSD ne possède pas le composant sort », `orderBy=` est accepté et sans effet. L'ordre est arbitraire (ni chronologique ni lexicographique, et il CHANGE selon que le résultat tient ou non dans `maxResult`) mais stable : `DS_EC_DECES`, trois départements en mensuel, 1 678 observations — 1 678 distinctes en trois passages par pages de 1 000, deux par pages de 200, même ordre à chaque fois, et encore une heure plus tard. Aucun levier, aucun défaut constaté : l'adaptateur ne change ni ses requêtes ni ses lignes. Il CONSTATE : une observation s'identifie par ses dimensions, et celle qui revient sur une page différente de sa première apparition se compte après la boucle (zéro requête de plus, un passage sur les observations, seulement au-delà d'une page). Constatée, elle pose la réserve `repeated-rows` et un avertissement console qui dit combien ; une clé répétée DANS une page, ou une observation sans dimensions, ne déclenche rien. La pagination serveur (`fetchPage`) ne voit qu'une page et ne constate rien. **(5) Mode URL `paginate`** : la source injecte `page` / `page_size` dans l'URL de l'intégrateur et ne lit qu'une page ; elle ne connaît ni l'API, ni un identifiant de ligne, ni les pages précédentes. Elle ne peut rien garantir et rien détecter sans crier au loup (deux lignes identiques sur deux pages sont légitimes dans un jeu sans identifiant) : la JSDoc de `paginate`, le guide et la spec disent que le tri total est à poser dans l'URL. Le faux Grist (`tests/verif-donnees/fixtures-grist.ts`) reproduit les comportements mesurés — `offset` ignoré, tri stable sur toute la table, réponse SQL en `{ fields }`, et sur `/sql` les lignes que l'`ORDER BY` ne départage pas retournées sur une page de rang impair : l'adoucir rend verts des contrôles qui ne gardent plus rien. Contrôles : `delegation/grist-pagination-serveur-page-deux`, `grist-pagination-sql-page-deux`, `grist-regroupement-delegue-sql`, `adaptateurs/insee-melodi-plusieurs-pages`, `canari/canari-grist-page-deux-egale-page-un`, et trois vivants, `banc-adaptateurs/grist-pagination-serveur-vivant`, `grist-sql-reponse-et-pagination-vivant` (document public de grist.numerique.gouv.fr) et `insee-melodi-deux-pages-vivant`, qui remesure chaque nuit la stabilité de Melodi.
- **L'adaptateur Tabular ne pagine que depuis son hôte par défaut** (appris au lot L2 de la vérification des données, #849 / #850) — `packages/core/src/adapters/tabular-adapter.ts:185`. `_getBaseUrl` (`:424`) honore bien `params.baseUrl`, mais la page suivante est résolue par `new URL(json.links.next, 'https://tabular-api.data.gouv.fr')` : l'hôte est **écrit en dur** à cet endroit. Une source Tabular pointée sur un hôte fictif charge donc sa première page et **retombe sur le vrai domaine** dès la seconde — au mieux une sortie réseau que le mode déterministe fait échouer, au pire une pagination silencieusement tronquée. Conséquence pour les fixtures : là où chaque lot ODS s'isole sur son propre hôte réservé (`*.invalid`, RFC 2606), **toutes** les fixtures Tabular du dépôt se disputent le même hôte `tabular-api.data.gouv.fr` (`tests/builder-e2e/api-fixtures.ts:65`, réutilisé par `fixtures-adaptateurs.ts` et `fixtures-delegation.ts`). Deux jeux Tabular ne se distinguent donc que par le **chemin** (identifiant de ressource) et par la route posée pour le contrôle courant, jamais par l'hôte. Ne pas ajouter de `base-url` à une source Tabular de fixture en croyant l'isoler : c'est ce qui la casse.

- **Un seul tronc pour « être lié à un contexte »** (#837, revue 2026-09-13) — `packages/core/src/utils/context-binding.ts` (`ContextBindingMixin`). Le geste — écouter `dsfr-data-context-connected`, différer la première liaison d'un `queueMicrotask` (le contexte peut être déclaré APRÈS dans le même fragment `innerHTML`), résoudre par id, poser puis lever l'erreur de configuration, libérer à la déconnexion, refaire la liaison quand l'attribut change à chaud — était écrit **trois fois** : `dsfr-data-facets.ts`, `dsfr-data-search.ts` et `utils/selection-filter.ts` (le mixin #734 des afficheurs), plus une variante dans `dsfr-data-context-value.ts`. Les corrections #678 et #805 devaient donc être portées trois fois, et ne l'ont pas toujours été (une facette au contexte introuvable ne signalait rien, là où la recherche le signalait). Les quatre passent désormais par le mixin et ne gardent que ce qui leur est propre, par crochets : `onContextBound` / `onContextUnbound` (un filtre unique pour la recherche et la sélection, **un filtre par champ** pour les facettes, aucun pour `context-value` qui ne fait que lire), `onContextAlreadyBound` (les facettes resynchronisent les champs apparus depuis), `validateContextBinding` (la recherche exige un champ unique), `contextTargetId` (`context-value` vise `for`, pas `context`). **Corollaire** : une correction du cycle de liaison se fait dans `context-binding.ts`, jamais dans un composant. Deux voisins du même lot : la construction de l'URL de page vit dans `utils/page-url.ts` (`currentUrl` / `replaceUrl`, #683 — la leçon `//chemin` → `SecurityError` était recopiée trois fois), et la délégation `getAdapter` / `getEffectiveWhere` / `getAdapterParams` vers l'amont vit dans `TransformerMixin` (`delegateGet*`, cible = `transformerCommandTarget()`, donc `left` pour le join) — les sept transformateurs n'en gardent qu'une ligne chacun. `dsfr-data-concat` n'a **pas** de triplet et ne doit pas en gagner un : son `transformerCommandTarget()` est `null` (aucun amont naturel), et l'exposer ferait répondre `''` à un `getEffectiveWhere` qu'une query en aval interroge — d'où des helpers appelés explicitement plutôt que des méthodes publiques posées par le mixin.

- **`dsfr-data-facets` : la classe orchestre, les modules calculent** (#838, revue 2026-09-13) — `packages/core/src/components/facets/`. Le composant faisait 2 736 lignes pour quatre responsabilités ; la liaison au contexte était déjà sortie (`ContextBindingMixin`, #837). Les trois autres le sont désormais, en **fonctions pures** : `facets-client.ts` (lecture des cellules, poids #739, comptage, filtrage croisé, auto-détection, sélections orphelines #310), `facets-sort.ts` (grammaire de `sort`, #645/#741), `facets-static.ts` (`static-values`), `facets-server.ts` (découverte mémorisée `ServerFacetsDiscovery` #680/#676, paramètres de la source #274, regroupement par clause #271/#313, cycle de fetch #309) ; s'y ajoutent `facets-attributes.ts` (`labels`, `display`, `cols`, `span`, `per-row`), `facets-url.ts` (#312/#773 — pas entièrement pur : `findUrlParamConflicts` lit le DOM, `document.querySelectorAll('dsfr-data-context')`), `facets-styles.ts` et `facets-types.ts`. La classe (2 177 lignes) garde ce qui ne peut pas sortir sans élargir ses membres privés : les attributs et leur JSDoc (source du manifeste), le rendu Lit, les gestes d'interaction, l'orchestration (quand fetcher, que faire du résultat). Trois règles tiennent l'ensemble : (1) **aucun module n'importe le composant** — `_parseCSV` y est réexporté depuis `facets-types.ts`, jamais l'inverse ; (2) **les avertissements restent dans la classe** : les modules reçoivent des rappels, et le dédoublonnage par instance (`_deprecatedSortWarned`, `_grammarWarned`) ne bouge pas ; (3) **la résolution des champs serveur reste écrite dans `_fetchServerFacets`** — avec `discoverFacets`, l'`AbortController` était déjà posé après l'`await` de la découverte sur `main` ; sans, tout ce qui précède sa pose est synchrone, et l'extraire dans une méthode `async` à part ajoute des microtâches même à corps synchrone. Le risque est l'**entrelacement des microtâches entre deux cycles concurrents** : l'ordre abort / jeton de génération que #309 garantit n'est plus celui que les tests éprouvent (mesuré au découpage : deux tests de `facets-fetch-hardening` tombés). **Corollaire pour les preuves de mutation** : une mutation se pose là où vit la logique, pas sur un délégué mince — `_rowWeight` a été retiré du composant (plus aucun appelant) et la ligne correspondante de `tools/oracle/README.md` vise `rowWeight` dans `facets-client.ts` ; `_getDataFilteredExcluding` reste dans la classe parce que `_computeFacetValues` l'appelle encore. Le même lot a découpé les quatre autres fonctions de plus de 150 lignes (`_negotiateServerSide`, `_fetchViaAdapter`, `_getTypeSpecificAttributes`, `render()` de la liste) en méthodes de moins de 80 lignes, sans déplacer aucun geste d'une tâche à l'autre : `_otherChainReaders()` reste appelé inconditionnellement dans la négociation (point #765 ci-dessus).

- **Facettes en mode `context` + `server-facets` : qui relance la cascade** (#840) — `dsfr-data-facets.ts`, `_afterSelectionChange` / `_sourceRefetchedByContext`. Après une sélection, les valeurs de facettes doivent être recalculées sous le nouveau `where`. Deux chemins y mènent, et **un seul** doit servir : si la source de la facette est une cible du contexte (ou en aval d'une cible par une chaîne d'attributs `source`), le contexte lui diffuse la clause, elle refetche, émet, et `_onData` relance la cascade ; sinon rien ne la refetcherait et la facette relance elle-même. Le code relançait **toujours** en direct : la requête `/facets` partait deux fois par clic, la première annulée par `_facetsAbort` (invisible, mais payée). Les amonts multiples (`join`, `concat`) ne sont pas remontés — on y retombe sur la relance directe, c'est-à-dire l'ancien comportement.

- **`reuseExistingServer` fait tester le worktree du voisin** (appris aux lots de la vérification des données) — `e2e/playwright.config.ts:16`, port 5173 (`:15`). Playwright démarre `npm run dev` lui-même, **sauf** si le port répond déjà : il réutilise alors ce serveur, quel que soit le checkout qui le sert. Avec plusieurs worktrees ouverts en parallèle (le cas normal d'un plan en lots), `npm run verif`, `npm run test:e2e` et les specs de mise en page éprouvent les **sources d'un autre worktree** — et une preuve de mutation passe au vert à tort, puisque le défaut injecté ici n'est pas dans le code servi là-bas. Le symptôme est muet : tout est vert. **Réflexe** : `lsof -i :5173` avant de lancer ; si le port est pris par un autre checkout, démarrer son propre serveur sur un port libre et jouer le spec avec une copie temporaire de la configuration Playwright.

- **Le gabarit d'un `dsfr-data-display` peut contenir des composants `dsfr-data-*`** (voie native « un graphique par ligne », documentée dans `docs/USER-GUIDE.md`, la skill `attributeGrammars` et `specs/components/dsfr-data-display.html`, verrouillée par `tests/dsfr-data-display.test.ts`) — `packages/core/src/components/dsfr-data-display.ts:444-449` (`.innerHTML` du conteneur Lit). Une `dsfr-data-query id="q-{{clé}}" where="clé:eq:{{clé}}"` par ligne scope une source chargée une fois ; N lectrices ⇒ chaîne partagée ⇒ `where` client, sans avertissement (point #765 ci-dessus). Mesuré en 0.30.0 : 119 × (query + chart) en 410 ms, refiltre en 29 ms. **Trois couplages à connaître avant de toucher display ou les mixins** : (a) toute émission de la source répétée réécrit l'`innerHTML` entier, donc détruit et recrée les instances (≈ 640 ms pour 119 graphiques) — toujours vrai ; (b) à cette re-création, le navigateur connecte les NOUVELLES instances **avant** de déconnecter les anciennes (mesuré sous Chromium ; happy-dom ordonne l'inverse, donc un test qui se contente de réécrire l'`innerHTML` ne voit rien), si bien que la purge de cache au `disconnectedCallback` emportait celui de l'instance homonyme qui venait de le remplir — **corrigé en 0.31.0** (#893) : `TransformerMixin.disconnectedCallback` (`utils/transformer-mixin.ts:462-470`) et `dsfr-data-source.disconnectedCallback` (`dsfr-data-source.ts:360-367`) ne purgent que si `document.getElementById(this.id)` ne rend plus rien ; (c) `_captureTemplate` lit le `<template>` à `connectedCallback` (`display.ts:227-241`) : bundle chargé dans `<head>` sans `defer`, le gabarit n'est pas encore analysé — le repli de `render()` ne rattrape que s'il y a un rendu ultérieur, d'où **une seconde capture à `DOMContentLoaded`, corrigée en 0.31.0** (#894), sur le modèle de `dsfr-data-map-popup.ts:77-80`. Un display dans le gabarit d'un display ne fonctionne pas : la passe unique de `renderTemplate` (`utils/template-expression.ts:337-357`) substitue aussi les `{{…}}` du `<template>` intérieur avec la ligne extérieure, sans échappement possible.

- **`dsfr-data-repeat` : Lit ne rend pas dans `this`** (#890) — `dsfr-data-repeat.ts`, `createRenderRoot()`. Le composant est en light DOM comme les autres, mais sa racine de rendu Lit est un `<div class="dsfr-data-repeat__status">` enfant, pas `this` : une `ChildPart` Lit s'etend de son marqueur a la **fin du parent**, et tout noeud rattache apres (les lignes, gerees a la main par `_renderRows`) serait emporte au re-rendu suivant — vu en test : `empty` rendu puis `nothing`, lignes disparues. Les lignes vivent dans un frere (`__rows`), hors de portee de Lit. **Second couplage** : le clone d'un `<template>` est **rehausse des `importNode`** (constructeur execute, `id` encore egal a `q-{{code}}`) — c'est l'init a `connectedCallback` des deux mixins (#281) qui garantit qu'aucun abonnement ne part sous un placeholder ; un composant qui lirait `source` ou `id` dans son constructeur verrait le placeholder. Verifie en Chromium par `e2e/repeat.spec.ts` ; happy-dom connecte avant de rattacher les enfants, d'ou le `MutationObserver` sur `childList` qui attend le `<template>` (aussi le cas reel du bundle dans `<head>`, #894).
- **Le bornage du proxy générique est écrit quatre fois, et n'a qu'une source** — `scripts/lib/garde-proxy.cjs` (motifs, méthodes, taille), recopié dans `docker/garde-proxy.conf` (pour `docker/nginx.conf` et `docker/nginx-db.conf`) et dans `proxy/nginx/nginx.conf`, exécuté tel quel par `vite.config.ts`. Modifier un motif à un seul endroit ouvre un écart entre le développement et le déploiement, ou entre deux modes de déploiement : `tests/proxy/garde-proxy-coherence.test.ts` échoue au premier (motifs comparés au module, blocs `location` comparés entre fichiers, table de cas évaluée sur les `map` relues), et le job CI `proxy-nginx` rejoue la table sur un vrai nginx sans réseau. Les motifs doivent rester lisibles par PCRE **et** par JavaScript. Toute nouvelle route à cible dynamique (`proxy_pass $…`) doit être bornée de la même façon — le test compte les `proxy_pass` à variable et les blocs bornés. Détail : §4.4, `docs/SECURITY.md`.
- **Validation empirique post-build (anti-fuite d'URL)** — après **tout** changement touchant proxy/URL/dimensions/beacon : `grep` les bundles produits dans `packages/core/dist/` pour vérifier qu'**aucune URL ne fuit dans la mauvaise dimension** (ex. une URL embed dans le bundle runtime, ou l'inverse). C'est le seul moyen fiable d'attraper une régression de substitution Vite (cf. premier point). Décommission d'un ancien domaine (#353) : vérifier qu'aucun bundle/`.env` ne le référence avant de couper.
- **Un repère est un littéral, et sa complétude n'est que lexicale** (#997) — `scripts/lib/reperes-lexer.ts`, `scripts/lib/reperes-extract.ts`. `check:reperes` lit le source, il ne rend rien : (a) un contrôle produit par une **fonction non déclarée comme helper** (`popupFieldsHtml(layer)` dans la carto) est invisible pour la règle 1 — soit la fonction est déclarée dans `helpers` de `reperes.config.ts`, soit ses contrôles portent leur repère en dur ; la preuve de complétude par rendu est `tests/apps/builder-carto/reperes-completude.test.ts` (#1002), qui rend chaque panneau (`LayerType` × `PopupMode` × options) et compare les `data-repere` du DOM au registre. (b) Renommer un helper déclaré (`fieldInput`) sans mettre à jour la config fait échouer le check (« aucun data-repere="${…}" dans son corps »), c'est voulu. (c) `prerequis.ts` est lu **statiquement** : les clés de `PREREQUIS` et leur `repereQuiLeve` doivent rester des littéraux, sans calcul ni spread. (d) Un `data-attribut` casse la CI quand l'attribut de la lib est renommé : relancer `npm run build:skills` puis `npm run build:reperes`, dans cet ordre (le registre lit le manifeste commité). (e) Un contrôle créé par `document.createElement` n'a **aucun littéral** à lire : il manque au registre sans que rien ne rougisse côté extracteur. Le builder graphique rend donc ses lignes de filtre depuis un squelette `innerHTML` **constant** (`FILTER_ROW_SKELETON`, `filter-builder.ts`, aucune donnée interpolée) qui porte les repères, les valeurs étant posées ensuite par `createElement`/`value` ; sa preuve de rendu est `tests/apps/builder/reperes-completude.test.ts` (chaque `ChartType`, séries, filtres, modales).
- **Composition par échelle de la Carto : la couche agrégée a SA source, sans `limit` ni `select`** (#1021) — `apps/builder-carto/src/composition-echelle.ts`, `ui/code-generator.ts` (`agregatTags`, `layerOutputId`). La choroplèthe compte par code de département/région avec une `dsfr-data-query` qui doit rester **seule lectrice** de sa source, sinon le regroupement n'est plus délégué et la couche de points recevrait des lignes agrégées (#765) ; d'où une copie de la source, jamais partagée, et un compagnon a11y qui lit les points ou le comptage, jamais la source agrégée. Pas de `limit` (le comptage porte sur tout le jeu) ni de `select` (Tabular refuse `columns` à côté d'un agrégateur). Le fond joint est celui du paquet (`geo/*.json`, par le CDN npm : une instance auto-hébergée ne sert pas `geo/`), et la jointure compare la clé **brute** : la détection du champ refuse les codes numériques (`1` pour `01`). Le déclencheur est le `total` de `dsfr-data-map-layer-render` rapporté par l'aperçu (#1020), jamais persisté. Contrôle : `affichages/carte-composition-echelle`.
  L'assistant la propose (lot 2) par le constat **`carte/jeu-tronque`** (`constats-carto.ts`) : la source que lit une couche porte `meta.truncated` — le cas ordinaire d'un gros jeu depuis que le builder aligne `limit` sur `max-items` (#1020), où `carte/tronque-max-items` ne parle pas puisque la couche dessine tout ce qu'elle reçoit. Il remplace `pipeline/tronque` sur cette source et porte des **`remedes`** (champ optionnel de `Constat` : `{ libelle, repere }`, repères identiques à `reperes` et dans le même ordre) : composer par échelle (pas sur une couche de zones ni déjà composée, `min-zoom`), filtrer en amont, relever le plafond (seulement quand la coupe est le `limit` d'une source). Pas de « zone visible » : sur Tabular, `bbox` reste un filtre client tant que #1023 n'est pas implémenté. `app-assistant` rend un bouton par remède à la place de « Me montrer » ; le Diagnostic, lui, montre le premier repère, l'encart. Le bouton de l'encart porte le prérequis `composition-proposee` (champ territoire détecté, couche ni agrégée ni composée), levé par la liste des couches.
- **`chart.update('none')` ne rafraîchit pas les options PARTAGÉES de Chart.js** (#1230, BUG-033) — `packages/core/src/utils/color-map.ts` (`refreshSeriesColors`). Quand tous les éléments d'un jeu de données ont les mêmes options (les points d'une courbe, les barres d'un `bar-line`), Chart.js leur fait partager UN objet d'options, gardé d'une mise à jour à l'autre et réécrit seulement par ses animations ; les modes directs (`none`, `resize`) sautent cette étape. Poser une couleur sur un jeu de données puis appeler `update('none')` recolore donc le trait (options propres) et PAS les points — même avec `pointBackgroundColor` correctement posé, ce qui rend le défaut invisible à la lecture des propriétés. Les barres d'un `bar-chart` y échappent par accident : DSFR Chart leur donne un tableau de couleurs par barre, donc non partagé. D'où la transition nommée de durée nulle (`options.transitions.dsfrDataColorMap`), mécanisme documenté de Chart.js : toute écriture future sur les couleurs d'un jeu de données doit passer par elle, pas par `update('none')`. Garde : `e2e/chart-legend.spec.ts` compte les pixels restés à la palette, sur les quatre types à points.
- **Un tableau de couleurs posé sur un TRAIT n'est pas « une couleur par point »** (#1244) — `packages/core/src/utils/color-map.ts` (`applyColorMap`, branche « modalité »). Chart.js n'indexe un tableau de couleurs que pour ce qui se dessine élément par élément : barres, parts, POINTS (`pointBackgroundColor`…). Posé sur `borderColor` / `backgroundColor` d'une courbe ou d'un radar, il est lu à son premier élément : le trait entier prenait la couleur de la première modalité, l'aire d'un radar devenait opaque, la pastille de légende suivait (via `colorParse`, #968) — et les points, qui ont leurs propres propriétés, gardaient la palette. Mesuré : 652 px de trait rouge et 0 px vert sur une courbe à `color-map="1:#ff0000,3:#00aa00"`. Sur un jeu qui porte des couleurs de point, la branche « modalité » écrit donc les tableaux sur les propriétés de point et laisse le trait, l'aire et la légende à la série. Garde : même spec, trois types, bornes haute ET basse sur les pixels de chaque couleur.
- **Une borne d'axe relayée à DSFR Chart n'est pas une borne, et elle part sur l'échelle du même NOM** (#1273) — `packages/core/src/utils/chart-axis-bounds.ts` (`planAxisBounds`, `applyAxisBounds`). DSFR Chart pose `x-min` / `x-max` / `y-min` / `y-max` en `suggestedMin` / `suggestedMax` sur `scales.x` / `scales.y`, quel que soit ce que l'axe porte. Trois conséquences, toutes mesurées dans un navigateur et invisibles à la lecture des attributs : (1) sur un axe d'ÉTIQUETTES (`category`), Chart.js ne trouve pas la borne parmi les libellés et l'AJOUTE — une catégorie fantôme par borne (`x-*` sur des barres, une courbe à étiquettes texte ou un `bar-line` ; `y-*` sur des barres horizontales, dont l'axe des valeurs est `scales.x`) ; (2) `<bar-line-chart>` ne lit ni `y-min` ni `y-max`, seulement `y-bar-*` et `y-line-*` ; (3) une borne suggérée ne fait qu'élargir et s'arrondit à la graduation (`y-min="5"` → axe depuis 0). Le composant ne relaie donc plus rien tel quel : `planAxisBounds` décide par type et par données ce qui est relayé (base déclarative, sous le nom que DSFR Chart lit pour CETTE échelle), ce qui est posé en borne dure sur l'instance après le rendu, et ce qui est signalé. Le type de l'axe horizontal d'une courbe ou d'un nuage se devine comme le fait DSFR Chart (`xAxisType` : la première étiquette est-elle numérique ?) ; `applyAxisBounds` relit le type réel de l'échelle et ne borne jamais un axe `category`. **Et la borne dure se pose par une transition de durée nulle, pas par `update('none')`** : elle arrive dès que l'instance est prête, donc pendant l'animation d'entrée ; un mode direct écrit la nouvelle géométrie sans arrêter les animations en vol, qui finissent sur les positions de l'ANCIENNE échelle (barres d'un `bar-line` décollées de zéro sous un axe correct). Même mécanisme que `refreshSeriesColors` ci-dessus, autre symptôme. `chart-radial-scale.ts` (radar) appelle encore `update('none')` : à surveiller. Gardes : `e2e/chart-axis-bounds.spec.ts` (échelles lues par type) et les contrôles `graphique-bornes-*` de `tests/verif-donnees/affichages.ts` (genre `scale`).
- **DSFR Chart pose deux attributs par `innerHTML`, et un nettoyeur maison n'est sûr que s'il lit une balise comme le navigateur** (#1289) — `packages/core/src/utils/chart-databox.ts`, `packages/shared/src/dashboard/sanitize-template.ts`. Le `<data-box>` rend sa fenêtre (`modal-content`) par `innerHTML` **dès l'affichage du cadre**, téléportée dans `body` : une charge s'y exécutait sans clic. Les six types à canvas font de même de l'unité (`unit-tooltip`, `unit-tooltip-bar` / `-line`) dans leur infobulle, au survol. Tout le reste — titre, source, date, tendance, infobulle du cadre, libellés d'action, noms de séries, libellés lus dans les données — est rendu comme du texte (`e2e/chart-cadre-html.spec.ts` le mesure, attribut par attribut, et rougit si une montée de version change un puits). `dsfr-data-chart` nettoie donc ces deux valeurs par `nettoyerGabarit` avant de les relayer (`_htmlRelaye`) ; **tout nouvel attribut relayé à DSFR Chart se sonde d'abord** (une charge `<img onerror>`, dans un navigateur). Trois pièges non évidents : (a) le nettoyeur est un analyseur maison parce que l'export du Studio tourne sous Node — onze contournements mesurés dans Chromium tenaient à un écart de lecture (élément à texte brut qui avale sa fermeture, nom d'attribut en `=`, `&#106avascript:` sans point-virgule, animation SVG d'un `href`) ou à un **recollement** après retrait (`<<script></script>img onerror=…>`) : la sortie est relue jusqu'au point fixe, et happy-dom ne voit RIEN de tout cela (il n'exécute pas `onerror` et ne lit pas `<textarea>` comme Chromium) ; (b) le serveur de dev sert `@dsfr-data/shared` depuis `packages/shared/dist` : une modification du nettoyeur n'atteint l'e2e qu'après `npm run build:shared` — une preuve de mutation faite sans rebuild passe au vert à tort ; (c) `actions` passe par `JSON.parse` puis `libelle.normalize()` dans DSFR Chart : toute valeur qui n'est pas un tableau de chaînes y lève et **emporte le cadre entier** — `parseDataboxActions` ne relaie que les entrées valides, re-sérialisées. Le menu, l'infobulle et la fenêtre du cadre sont des composants du DSFR : sans `dsfr.module.min.js` ils ne s'ouvrent pas (critère : `typeof window.dsfr === 'function'`, vérifié après `load` + délai, jamais à chaud — un module différé s'exécute après un composant chargé en UMD).
- **Le tri du pipeline d'une query passe AVANT ses colonnes de fenêtre** (#1244) — `dsfr-data-query.ts` (`_processClientSide` : 3 tri, 3 bis fenêtres, 3 ter tri rejoué ; `_delegateOrderBy`, `_orderByReadsWindowColumn`). Un cumul se calcule après le tri, donc une part, un cumul ou un écart n'existent pas encore quand `order-by` est appliqué : un tri qui les nomme ne trouvait rien à trier, et côté négociation il partait au serveur, qui ne les connaît pas (`order_by=n__share_percent`, refusé par Tabular). Deux règles en découlent : une clé de tri qui nomme une colonne de fenêtre interdit la délégation du tri ENTIER, et le tri est rejoué après les fenêtres, avant `limit`. Les clés qui portent sur des colonnes déjà là gardent seules le premier passage — ce sont elles qui ordonnent un cumul. Toute nouvelle colonne produite par la query après le tri doit entrer dans `_windowColumns()`. Garde : `tests/query-order-by-client-column.test.ts` (cinq adaptateurs) et les contrôles `delegation/tri-sur-*`.
- **Un faux Tabular ou un faux Grist qui lit `contains` comme une sous-chaîne littérale ne garde rien** (#1285, lot 2) — `tests/builder-e2e/sql-like.ts`, lu par `filtrerTabular` (`api-fixtures.ts`) et `filtrer` (`fixtures-grist.ts`). Les vraies API lisent `%`, `_` (et `*` pour Tabular) comme des jokers, `\` comme un échappement (Grist : seulement sous `ESCAPE`), et écartent les valeurs absentes sous `NOT LIKE`. Le faux Tabular ignorait `__notcontains` ; il lit désormais les deux comme l'API (mesures du 2026-10-14, `shared/query/sql-like.ts`). Avec un faux complaisant, seuls les contrôles d'URL du domaine `delegation` (`libelle__contains=50\%`) voient une valeur partie sans échappement.
- **Un faux portail qui lit `like` comme une sous-chaîne ne garde rien** (#1285) — `tests/builder-e2e/ods-like.ts`, lu par `filtrerOdsql` (`api-fixtures.ts`) et `filtrerOdsqlContexte` (`fixtures-contexte.ts`). Le `like` d'un portail Opendatasoft compare des MOTS (`like "%aliment%"` : 0 ligne pour 14 366 « alimentation ») ; le faux portail du dépôt lisait `like "%x%"` comme une sous-chaîne, et tous les contrôles d'un `contains` délégué étaient verts sur un comportement que le vrai n'a pas. Même famille que le faux serveur de #958, qui rendait 52 comme le client divergent. Règle : toute forme de clause qu'un faux serveur apprend à lire se lit comme le VRAI la lit, mesurée, et son test (`api-fixtures.test.ts`) le fixe. Le contrôle vivant `banc-adaptateurs/ods-rappelconso-contains-vivant` est le seul juge contre le vrai portail.
- **Une clause peut être calculée par la SOURCE, et `getEffectiveWhere()` ne la rend pas** (#1285) — `dsfr-data-source.ts` (`_clientWhereOverlays`, `getClientWhere()`, `_clientWhereConfigError`), `utils/client-where.ts`, champ `clientWhere` de `SourceCommandEvent`. Qui lit `getEffectiveWhere()` pour interroger l'API à côté de la source (facettes serveur, carte) n'a donc PAS le filtre entier : `dsfr-data-facets server-facets` le refuse (`_refuseClientWhere`, erreur de configuration). Un nouvel émetteur de filtre colon doit passer par `splitWhere` et envoyer les DEUX parts sous le même `whereKey` ; une commande `where` sans `clientWhere` LIBÈRE la part cliente de cet émetteur. `translateWhere` seul, sur une clause `contains` vers Opendatasoft, rend une chaîne vide et un avertissement : la clause serait perdue.
- **Un afficheur qui garde sa copie des lignes doit la lâcher à l'erreur** (#1288) — `packages/core/src/utils/source-subscriber.ts`, et tout hôte de `SourceSubscriberMixin`. Le mixin pose `_sourceError` mais **ne vide pas `_sourceData`**, et ne purge l'état dérivé de l'hôte (`onSourceReset`) qu'au réabonnement et au retour en attente : un composant dont le `render()` ne teste pas `_sourceError` AVANT de lire ses lignes continue de les montrer, sous des voisins qui disent « indisponible ». C'est ce qui est arrivé au tableau équivalent, à la couche de carte et à leurs exports. Tout nouvel afficheur implémente donc `onSourceError` (ou teste `_sourceError` en tête de rendu) et s'ajoute à `e2e/panne-partout.spec.ts`. Trois pièges à distance : (a) `_sourceError` **survit à `dsfr-data-loading`** (il n'est levé que par un chargement réussi ou une attente), mais le registre d'erreur, lui, est effacé — un bloc qui garde son rendu de panne pendant l'essai lit `resolveSourceErrorKept`, pas `resolveSourceError`, sinon `error-message` disparaît et la cause est reclassée ; (b) après un changement de page refusé, **la source reste sur la page demandée** : lui renvoyer la même page est une commande dédupliquée (#276) qui ne produit rien — `PaginationController.changePage` envoie alors `requestSourceRetry` ; (c) un contrôle `aria-disabled` **n'est pas désactivé pour le navigateur** : `dsfr-data-facets` arrête les gestes en phase de capture (`_blockUnavailableGesture`), et un contrôle ajouté hors d'un `.dsfr-data-facets__group` y échapperait. Gardes : `tests/panne-partout.test.ts`, `e2e/panne-partout.spec.ts`, contrôles `tableau-equivalent-source-en-panne`, `carte-couche-source-en-panne`, `liste-page-refusee`, `filtres-source-en-panne`.
- **Un afficheur qui montre un relevé teste `_sourceStale` AVANT tout autre état** (#1288, `stale-if-error`) — `packages/core/src/utils/source-subscriber.ts`, `stale-reading.ts`, et tout hôte du mixin. Pendant un nouvel essai `_sourceLoading` est vrai ET `_sourceStale` est posé : un `render()` qui teste le chargement d'abord fait clignoter la page à chaque `refresh` raté. Six pièges à distance : (a) **l'empreinte se lit au DÉPART du fetch** (`_requestKey()`), pas à son retour — une commande arrivée pendant le vol rebaptiserait la réponse, et le relevé d'« Occitanie » s'afficherait sous un filtre « Bretagne » ; tout nouveau chemin de chargement de la source passe `requestKey` à `dispatchDataLoaded` ET à `_errorOptions`, sinon `sameRequest` vaut faux et le relevé n'apparaît jamais ; (b) **une ré-émission n'est pas un chargement** : `dispatchDataLoaded(id, data)` sans `{ reemit: true }` date les lignes de maintenant, et l'heure affichée pendant la panne suivante serait celle de la dernière commande sans effet ; (c) **jamais de `filter` CSS sur un ANCÊTRE du tracé** : l'infobulle de DSFR Chart (`.tooltip`) et la fenêtre du cadre officiel sont en `position: fixed`, un filtre sur le conteneur en fait leur bloc englobant — le gris se pose sur `canvas`, `svg` et `.chart_legend` ; (d) **jamais `border-style` tout court sur la tuile de KPI** : ses côtés sans liseré ont une largeur (`medium`) que seul leur style `none` retient, la tuile prenait 6 px et quittait ses 140 px ; (e) **un bouton dans une enveloppe en ligne crée une boîte de ligne** (+9 px sur la tuile) : la classe de placement va sur le bouton lui-même (`renderStaleRetryButton(…, extraClass)`) ; (f) **la ligne d'état et les bandeaux « N affichés sur M » de la carte sont sœurs du conteneur Leaflet**, donc positionnés dans l'hôte : une légende ou des encarts sous la carte l'allongent — `placeOverlays()` de `dsfr-data-map` les place TOUS au bas du volet (bandeaux empilés, ligne d'état au-dessus), appelé par les couches quand leur bandeau change et rejoué au `ResizeObserver` (#1307 : les bandeaux, posés par chaque couche, restaient à `bottom: 10px` de l'hôte). Un nouveau mobilier du bas de carte passe par lui, sinon il retombe sur la légende. Côté contrôles de donnée : faire échouer LE MÊME appel demande `avecPanne()` (`tests/verif-donnees/fixtures.ts`) — viser un jeu retiré change d'adresse, donc de requête, et le relevé est refusé pour cette raison-là, pas pour celle qu'on croit tester.
- **Les lignes d'une étape en panne ne sont plus dans `__dsfrDataCache`** (#1272) — `packages/core/src/utils/data-bridge.ts` (`retireDataCache`, `getLastKnownData`, `isDataStale`), `transformer-mixin.ts` (`_unusableInput`, `_refuseStaleEmission`), `dsfr-data-source.ts` (`_hasCurrentData`). `dispatchDataError` DÉPLACE les lignes vers `__dsfrDataStale` (datées, cause du barème) au lieu de les laisser au cache : tout lecteur du chemin par défaut reçoit `undefined`, y compris un bundle d'une version antérieure chargé sur la même page et le collecteur de diagnostic. Trois pièges à distance : (a) **un composant qui garde SA copie des lignes doit se taire pendant la panne** — c'est `emitTransformedData` qui s'y refuse pour tous les transformateurs, et un hôte qui appellerait `dispatchDataLoaded` lui-même effacerait l'erreur de l'étape (l'aval repasse de « indisponible » à l'ancien chiffre) ; (b) **`dispatchDataLoading` efface l'erreur mais pas le marquage** : pendant un nouvel essai, « pas d'erreur » ne veut pas dire « lignes à jour » — lire `isDataStale` ; (c) **`getData()` d'une source ou d'un transformateur rend vide quand `isStale()`**, et la ré-émission d'une commande dédupliquée (#276) est suspendue : un test qui pose `_data` à la main sur une source dont un vrai fetch a échoué en arrière-plan ne verra plus de ré-émission. Tout nouvel adaptateur qui teste `!response.ok` passe par `httpError` / `releaseBody` (`utils/http-error.ts`) : un corps d'erreur non lu laisse la requête ouverte, et `networkidle` n'arrive jamais. Gardé par `tests/cache-perime-date.test.ts`, `tests/debug/lignes-perimees.test.ts` et trois contrôles de `tests/verif-donnees/affichages.ts`.
- **Une comparaison d'ordre sur Grist suit le TYPE de la colonne, appris AVANT le partage du filtre** (#1325, ADR-159) — `packages/core/src/adapters/grist-adapter.ts` (`prepareClauses`, `supportsServerClause(clause, table)`, `_ordreTexteABorneNumerique`), `dsfr-data-source.ts` (`_resolveAdapterFetch` attend `adapter.prepareClauses?.()`, `_overlaySplit`), `where-dialect.ts` / `utils/where.ts` (`splitWhere(adapter, where, table)`). SQLite compare des TEXTES sur une colonne Text à contenu numérique (`'50' < 5` est faux, `'10' < 5` vrai : `code_dept:lt:5` → 50 lignes au serveur, 6 dans le navigateur, mesuré sur grist.numerique.gouv.fr), le navigateur des nombres. L'adaptateur lit `/columns` une fois par table — seulement si le filtre porte une telle clause, jamais pour une source sans comparaison d'ordre — et ne confie `gt` `gte` `lt` `lte` à borne numérique qu'à une colonne `Numeric`, `Int`, `Date`, `DateTime`, `Ref` ; ailleurs, la clause reste au navigateur, ou devient une erreur de configuration derrière `server-side` (règle de #1312). Trois choses non évidentes : (1) `supportsServerClause` est SYNCHRONE et l'adaptateur un singleton — d'où le troisième argument `table` (`AdapterParams.baseUrl`), que query, contexte et source passent ; (2) la query et le contexte partagent à la NÉGOCIATION, souvent avant que les types soient lus : la source RELIT chaque clause confiée au chargement (`_overlaySplit`, `getEffectiveWhere` / `getClientWhere`), et c'est cette relecture qui fait foi ; (3) table jamais lue ou `/columns` en échec : la règle générale s'applique (serveur), une colonne absente de la table : navigateur. Faux Grist : `/columns` et l'affinité TEXT (`fixtures-grist.ts`). Contrôles : `delegation/grist-ordre-colonne-texte-*`, vivant `banc-adaptateurs/grist-ordre-colonne-texte-vivant`.

---

## 13. Liens

- **ADR** : elles vivent dans le vault, `~/Documents/Obsidian/30-Knowledge/ADR/` (ADR-053) ; la liste complete est
  dans la fiche projet (section « ADRs liees »), la revue de coherence du 2026-10-22 dans
  `30-Knowledge/dsfr-data-revue-adr-2026-10-22.md`. Les sept lignes de force a connaitre avant de toucher au code :
  1. **Un chiffre ne depend de rien d'invisible** — ADR-139 (le client s'aligne sur le portail), ADR-158 (une ligne
     perimee ne revient pas), ADR-159 (structure identique ou calcul local), ADR-122 (tout chiffre a un oracle).
  2. **Etendre, jamais dupliquer ; un seul bus** — ADR-104 (facets, search, carte dans le contexte), ADR-105 (pas de
     `dsfr-data-compute`), ADR-112 (`per-row` / `span`), ADR-135 (`display` feuille, `repeat` structure).
  3. **La donnee fournit un nom, jamais une capacite** — ADR-138 (`picto-base`), ADR-143 (`montrer(id)` a enum ferme),
     ADR-145 (bloc libre valide par le manifeste), ADR-031 (valeurs d'URL repassant par le chemin UI).
  4. **Souverainete par defaut, injection au runtime** — ADR-036 (aucun domaine dans le bundle), ADR-155 (`relay-url`),
     ADR-026 (`import.meta.env` direct), ADR-030 (knobs de deploiement), ADR-061 (OIDC opt-in), ADR-164 (export ODS opt-in).
  5. **Genere depuis le code, jamais ecrit a la main** — ADR-107 (specs), ADR-143 §4 (reperes), ADR-137 (catalogue du
     playground), ADR-136 (skill markdown servie par `skills.json`).
  6. **Ids conserves, validation empirique** — ADR-096, ADR-101, ADR-108 (mesure avant decision).
  7. **Web-first, poste de bureau** — ADR-070 (plus de desktop), ADR-108 (apps de creation hors mobile).
- Dispositif de travail avec Claude Code (contrat, mémoire, garde-fous, boucle externe, manques) : `docs/AGENTIC-CODING.md` (état des lieux du 2026-11-25).
- Feature vault (cross-repo) : `~/Documents/Obsidian/30-Knowledge/Features/proxy-cors-3-dimensions.md`.
- Fiche projet : `~/Documents/Obsidian/10-Projects/dsfr-data.md`.
- Déploiement / self-hosting : `docs/DEPLOYMENT.md`.
