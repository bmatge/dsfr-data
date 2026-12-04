/**
 * Exclusions d'affichage du monitoring (`MONITORING_EXCLUDE`).
 *
 * La regle est ecrite trois fois — la route du mode serveur
 * (`server/src/utils/monitoring-exclude.ts`), le parseur awk du conteneur
 * (`scripts/parse-beacon-logs.sh`) et le parseur Node
 * (`scripts/parse-beacon-logs.js`). La meme table de cas est jouee contre les
 * trois : une divergence entre elles est une ligne rouge ici.
 */

import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildMonitoringExclusion,
  parseMonitoringExclusions,
} from '../server/src/utils/monitoring-exclude.js';

interface Cas {
  motifs: string;
  url: string;
  exclue: boolean;
}

const CAS: Cas[] = [
  // Domaine nu : le domaine et ses sous-domaines, rien d'autre
  { motifs: 'cdpn.io', url: 'https://cdpn.io/pen/abc', exclue: true },
  { motifs: 'cdpn.io', url: 'https://s.cdpn.io/pen/abc', exclue: true },
  { motifs: 'cdpn.io', url: 'https://notcdpn.io/pen', exclue: false },
  { motifs: 'cdpn.io', url: 'https://cdpn.io.exemple.fr/', exclue: false },
  { motifs: 'cdpn.io', url: 'https://site.gouv.fr/cdpn.io', exclue: false },
  // Casse et schema ignores, espaces autour des virgules
  { motifs: ' HTTPS://Exemple.FR , autre.fr', url: 'http://www.exemple.fr/a', exclue: true },
  { motifs: ' HTTPS://Exemple.FR , autre.fr', url: 'https://autre.fr/', exclue: true },
  { motifs: ' HTTPS://Exemple.FR , autre.fr', url: 'https://tiers.fr/', exclue: false },
  // Glob sur l'hote seul
  { motifs: '*.preprod.gouv.fr', url: 'https://app.preprod.gouv.fr/page', exclue: true },
  { motifs: '*.preprod.gouv.fr', url: 'https://preprod.gouv.fr/page', exclue: false },
  { motifs: 'recette-*', url: 'https://recette-3.site.fr/x', exclue: true },
  { motifs: 'recette-*', url: 'https://site.fr/recette-3', exclue: false },
  // Prefixe de hote/chemin
  { motifs: 'site.gouv.fr/essais/', url: 'https://site.gouv.fr/essais/carte', exclue: true },
  { motifs: 'site.gouv.fr/essais/', url: 'https://site.gouv.fr/stats/essais/', exclue: false },
  { motifs: 'site.gouv.fr/essais/', url: 'https://www.site.gouv.fr/essais/carte', exclue: false },
  // Glob sur hote/chemin entier
  { motifs: '*/brouillon/*', url: 'https://a.fr/x/brouillon/y', exclue: true },
  { motifs: '*/brouillon/*', url: 'https://a.fr/x/brouillon', exclue: false },
  { motifs: 'site.fr/*/test.html', url: 'https://site.fr/a/b/test.html', exclue: true },
  { motifs: 'site.fr/*/test.html', url: 'https://site.fr/a/test.html.bak', exclue: false },
  // Un point reste un point, pas un joker
  { motifs: 'a.b.fr', url: 'https://axb.fr/', exclue: false },
  // Liste vide : rien n'est exclu
  { motifs: '', url: 'https://site.gouv.fr/', exclue: false },
  { motifs: ' , ', url: 'https://site.gouv.fr/', exclue: false },
];

/** Joue un parseur de logs sur une ligne et dit si la page a disparu du JSON. */
function exclueParLeParseur(commande: string, script: string, cas: Cas): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'monitoring-excl-'));
  const log = join(dir, 'beacon.log');
  const out = join(dir, 'monitoring-data.json');
  const r = encodeURIComponent(cas.url);
  writeFileSync(
    log,
    [
      `2026-02-07T10:23:45+00:00|-|dsfr-data-chart|bar|1.2.3.4|${r}`,
      '2026-02-07T10:23:46+00:00|-|dsfr-data-kpi|-|1.2.3.4|https%3A%2F%2Ftemoin.example%2Fpage',
      '',
    ].join('\n')
  );
  execFileSync(commande, [script, log, out], {
    env: { ...process.env, MONITORING_EXCLUDE: cas.motifs },
    stdio: 'pipe',
  });
  const data = JSON.parse(readFileSync(out, 'utf-8')) as {
    entries: { referer: string }[];
    summary: { totalSites: number; totalComponents: number };
  };
  const referers = data.entries.map((e) => e.referer);
  // La ligne temoin doit toujours rester : un parseur qui vide tout ne passe pas.
  expect(referers).toContain('https://temoin.example/page');
  const presente = referers.includes(cas.url);
  // La synthese est calculee APRES le filtre.
  expect(data.summary.totalComponents).toBe(presente ? 2 : 1);
  expect(data.summary.totalSites).toBe(presente ? 2 : 1);
  return !presente;
}

describe('MONITORING_EXCLUDE', () => {
  it('decoupe et normalise les motifs', () => {
    expect(parseMonitoringExclusions(' HTTPS://Exemple.FR , ,cdpn.io/Pen ')).toEqual([
      'exemple.fr',
      'cdpn.io/pen',
    ]);
    expect(parseMonitoringExclusions(undefined)).toEqual([]);
  });

  describe.each(CAS)('motifs « $motifs » sur $url', (cas) => {
    it('route du mode serveur', () => {
      expect(buildMonitoringExclusion(cas.motifs)(cas.url)).toBe(cas.exclue);
    });

    it('parseur awk (parse-beacon-logs.sh)', () => {
      expect(exclueParLeParseur('sh', 'scripts/parse-beacon-logs.sh', cas)).toBe(cas.exclue);
    });

    it('parseur Node (parse-beacon-logs.js)', () => {
      expect(exclueParLeParseur('node', 'scripts/parse-beacon-logs.js', cas)).toBe(cas.exclue);
    });
  });
});
