/**
 * Parse beacon.log (nginx) and produce monitoring-data.json
 *
 * Log format (pipe-delimited, one line per beacon hit):
 *   $time_iso8601|$http_referer|$arg_c|$arg_t|$remote_addr|$arg_r
 *
 * Field 6 ($arg_r) = explicit page URL sent by JS (preferred over $http_referer).
 * Old logs (5 fields) are still supported via fallback to $http_referer.
 *
 * Example:
 *   2026-02-07T10:23:45+00:00|https://ministere.gouv.fr/stats|dsfr-data-chart|bar|1.2.3.4|https://ministere.gouv.fr/stats
 *
 * MONITORING_EXCLUDE (environnement) : motifs separes par des virgules ; les
 * pages qui en verifient un ne sont pas ecrites dans le JSON. Meme grammaire
 * que server/src/utils/monitoring-exclude.ts, qui la decrit.
 *
 * Usage:
 *   node scripts/parse-beacon-logs.js [beacon.log] [output.json]
 *
 * Defaults:
 *   beacon.log  -> /var/log/nginx/beacon.log
 *   output.json -> /usr/share/nginx/html/public/monitoring-data.json
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname } from 'path';
import { mkdirSync } from 'fs';

const DEFAULT_LOG = '/var/log/nginx/beacon.log';
const DEFAULT_OUT = '/usr/share/nginx/html/public/monitoring-data.json';

const logPath = process.argv[2] || DEFAULT_LOG;
const outPath = process.argv[3] || DEFAULT_OUT;

if (!existsSync(logPath)) {
  console.error(`Log file not found: ${logPath}`);
  process.exit(1);
}

console.log(`Parsing ${logPath} ...`);
const raw = readFileSync(logPath, 'utf-8');
const lines = raw.split('\n').filter((l) => l.trim());

// Exclusions d'affichage — meme regle que server/src/utils/monitoring-exclude.ts
function stripScheme(value) {
  const lower = value.toLowerCase();
  if (lower.startsWith('https://')) return lower.slice(8);
  if (lower.startsWith('http://')) return lower.slice(7);
  return lower;
}
function globMatch(pattern, target) {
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
const exclusions = (process.env.MONITORING_EXCLUDE || '')
  .split(',')
  .map((p) => stripScheme(p.trim()))
  .filter((p) => p !== '');
function isExcluded(url) {
  const target = stripScheme(url.trim());
  const slash = target.indexOf('/');
  const host = slash === -1 ? target : target.slice(0, slash);
  return exclusions.some((p) => {
    const hasSlash = p.includes('/');
    const hasStar = p.includes('*');
    if (!hasSlash && !hasStar) return host === p || host.endsWith(`.${p}`);
    if (!hasSlash) return globMatch(p, host);
    if (!hasStar) return target.startsWith(p);
    return globMatch(p, target);
  });
}
let excludedLines = 0;

// Aggregate: key = referer|component|chartType
const agg = new Map();

for (const line of lines) {
  const parts = line.split('|');
  if (parts.length < 4) continue;

  const [timestamp, httpReferer, component, chartType, _remoteAddr, argR] = parts;

  // Prefer explicit JS origin ($arg_r) over HTTP Referer
  // $arg_r may be URL-encoded by URLSearchParams (e.g. https%3A%2F%2F…) — decode it
  let referer = argR && argR !== '-' ? argR : httpReferer;
  try {
    referer = decodeURIComponent(referer.trim());
  } catch {
    /* keep as-is */
  }

  if (!referer || referer === '-' || !component) continue;
  if (isExcluded(referer)) {
    excludedLines++;
    continue;
  }

  const ct = chartType && chartType !== '-' ? chartType : '';
  const key = `${referer}|${component}|${ct}`;
  const existing = agg.get(key);

  if (existing) {
    existing.callCount++;
    if (timestamp < existing.firstSeen) existing.firstSeen = timestamp;
    if (timestamp > existing.lastSeen) existing.lastSeen = timestamp;
  } else {
    agg.set(key, {
      referer,
      component,
      chartType: chartType && chartType !== '-' ? chartType : null,
      firstSeen: timestamp,
      lastSeen: timestamp,
      callCount: 1,
    });
  }
}

const entries = [...agg.values()].sort((a, b) => b.callCount - a.callCount);

// Build summary
const sites = new Set(
  entries.map((e) => {
    try {
      return new URL(e.referer).hostname;
    } catch {
      return e.referer;
    }
  })
);

const byComponent = {};
const byChartType = {};
for (const e of entries) {
  byComponent[e.component] = (byComponent[e.component] || 0) + 1;
  if (e.chartType) {
    byChartType[e.chartType] = (byChartType[e.chartType] || 0) + 1;
  }
}

const data = {
  generated: new Date().toISOString(),
  entries,
  summary: {
    totalSites: sites.size,
    totalComponents: entries.length,
    byComponent,
    byChartType,
  },
};

// Ensure output directory exists
const outDir = dirname(outPath);
mkdirSync(outDir, { recursive: true });

writeFileSync(outPath, JSON.stringify(data, null, 2));
console.log(`Written ${entries.length} entries to ${outPath}`);
if (exclusions.length) console.log(`  Excluded by MONITORING_EXCLUDE: ${excludedLines} log lines`);
console.log(`  Sites: ${sites.size}`);
console.log(`  Components: ${Object.keys(byComponent).join(', ')}`);
console.log(`  Chart types: ${Object.keys(byChartType).join(', ') || '(none)'}`);
