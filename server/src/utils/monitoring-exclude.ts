/**
 * Exclusions d'affichage du monitoring (`MONITORING_EXCLUDE`).
 *
 * Une liste de motifs separes par des virgules, lue dans l'environnement :
 * les pages qui en verifient un ne sont plus RENDUES par le monitoring. Rien
 * n'est supprime ni refuse a la collecte : retirer un motif fait reapparaitre
 * les lignes.
 *
 * Grammaire d'un motif (casse ignoree, `http(s)://` initial ignore) :
 *   - `exemple.fr`          sans `/` ni `*` : ce domaine et ses sous-domaines ;
 *   - `*.exemple.fr`        sans `/`, avec `*` : glob sur l'hote seul ;
 *   - `exemple.fr/essais/`  avec `/`, sans `*` : prefixe de `hote/chemin` ;
 *   - `*.fr/brouillon/*`    avec `/` et `*` : glob sur `hote/chemin` entier.
 *
 * La meme regle est ecrite trois fois, une par chaine de production des
 * donnees : ici (route `GET /api/monitoring/data`, mode serveur),
 * `scripts/parse-beacon-logs.sh` (awk, conteneur) et
 * `scripts/parse-beacon-logs.js`. `tests/monitoring-exclusions.test.ts` joue la
 * meme table de cas contre les trois.
 */

export type MonitoringExclusion = (url: string) => boolean;

function stripScheme(value: string): string {
  const lower = value.toLowerCase();
  if (lower.startsWith('https://')) return lower.slice(8);
  if (lower.startsWith('http://')) return lower.slice(7);
  return lower;
}

/** Glob ancre : `*` vaut n'importe quelle suite de caracteres, le reste est litteral. */
function globMatch(pattern: string, target: string): boolean {
  const parts = pattern.split('*');
  if (parts.length === 1) return pattern === target;
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!target.startsWith(first)) return false;
  let pos = first.length;
  for (let i = 1; i < parts.length - 1; i++) {
    const idx = target.indexOf(parts[i], pos);
    if (idx === -1) return false;
    pos = idx + parts[i].length;
  }
  return target.length - pos >= last.length && target.endsWith(last);
}

function matchesPattern(pattern: string, target: string): boolean {
  const slash = target.indexOf('/');
  const host = slash === -1 ? target : target.slice(0, slash);
  const hasSlash = pattern.includes('/');
  const hasStar = pattern.includes('*');
  if (!hasSlash && !hasStar) return host === pattern || host.endsWith(`.${pattern}`);
  if (!hasSlash) return globMatch(pattern, host);
  if (!hasStar) return target.startsWith(pattern);
  return globMatch(pattern, target);
}

/** Decoupe la valeur de `MONITORING_EXCLUDE` en motifs normalises. */
export function parseMonitoringExclusions(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((p) => stripScheme(p.trim()))
    .filter((p) => p !== '');
}

/** Rend le predicat « cette page est exclue de l'affichage ». */
export function buildMonitoringExclusion(raw: string | undefined): MonitoringExclusion {
  const patterns = parseMonitoringExclusions(raw);
  if (patterns.length === 0) return () => false;
  return (url: string) => {
    const target = stripScheme(url.trim());
    return patterns.some((p) => matchesPattern(p, target));
  };
}
