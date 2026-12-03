// Zero-Key Public Fantasy Football Data Feeds & Offline Deterministic Parsers
// Sources:
//   - Sleeper weekly projections: api.sleeper.com/projections/nfl/{season}/{week}
//   - FantasyCalc consensus trade values: api.fantasycalc.com/values/current
//   - nflverse schedules (opponents, Vegas totals, spreads, kickoffs, bye weeks)
//   - nflverse trailing snap counts (offense_pct)
// All feeds cache politely on disk and degrade gracefully offline or in the offseason.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { LeagueConfig } from "../config.ts";

export interface ScoringProfile {
  ppr: number;
  tePremium: number;
  passTd: number;
  isSuperflex: boolean;
}

export interface SleeperProjectionEntry {
  playerId: string;
  proj: number;
  floor: number;
  ceil: number;
  opponent?: string;
}

export interface FantasyCalcEntry {
  sleeperId?: string;
  name: string;
  pos: string;
  team: string;
  value: number;
  overallRank: number;
  positionRank: number;
  trend30Day: number;
}

export interface TeamGameContext {
  team: string;
  opponent: string;
  gameKey: string;
  vegasTotal: number;
  spread: number;
  kickoff: string;
  isHome: boolean;
}

const TEAM_ALIASES: Record<string, string> = {
  JAC: "JAX",
  LA: "LAR",
  STL: "LAR",
  SD: "LAC",
  OAK: "LV",
  WSH: "WAS",
};

const USER_AGENT = "sleeper-gm/0.2 (+https://github.com/opensquash/sleeper-gm)";

export function normalizeTeam(team: string | null | undefined): string {
  const clean = (team || "").trim().toUpperCase();
  if (!clean) return "FA";
  return TEAM_ALIASES[clean] ?? clean;
}

export function normalizePlayerKey(name: string, pos?: string): string {
  const normName = name
    .toLowerCase()
    .replace(/\b(?:jr|sr|ii|iii|iv|v)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
  const normPos = (pos || "").trim().toUpperCase();
  return normPos ? `${normName}|${normPos}` : normName;
}

export function parseScoringProfile(cfg: LeagueConfig): ScoringProfile {
  const text = cfg.scoring || "";
  let ppr = 0.5;
  if (/full\s*ppr/i.test(text)) {
    ppr = 1;
  } else {
    const pprMatch = /(\d+(?:\.\d+)?)\s*ppr/i.exec(text);
    if (pprMatch) {
      ppr = Number(pprMatch[1]);
    } else if (/std|standard|0\s*ppr/i.test(text)) {
      ppr = 0;
    }
  }

  const teMatch = /\+?(\d+(?:\.\d+)?)\s*te/i.exec(text);
  const tePremium = teMatch ? Number(teMatch[1]) : 0;

  const passTdMatch = /(\d+(?:\.\d+)?)\s*pt\s*pass\s*td/i.exec(text);
  const passTd = passTdMatch ? Number(passTdMatch[1]) : 4;

  const isSuperflex =
    /\bsf\b|super[\s_-]?flex|2qb/i.test(text) ||
    cfg.rosterSlots.some((s) => s.toUpperCase() === "SUPER_FLEX");

  return { ppr, tePremium, passTd, isSuperflex };
}

/**
 * Minimal RFC 4180 CSV parser handling quoted fields and escaped quotes without dependencies.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = (rows[0] || []).map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r]!;
    if (cols.length === 1 && cols[0] === "") continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (key) obj[key] = (cols[c] ?? "").trim();
    }
    out.push(obj);
  }
  return out;
}

/**
 * Parse raw Sleeper projection rows (from api.sleeper.com/projections/nfl/{season}/{week})
 * applying league PPR, TE premium, and passing TD scoring adjustments.
 */
export function parseSleeperProjections(
  rawRows: unknown,
  scoring: ScoringProfile,
): Record<string, SleeperProjectionEntry> {
  const out: Record<string, SleeperProjectionEntry> = {};
  if (!Array.isArray(rawRows)) return out;

  for (const item of rawRows) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const playerId = typeof rec.player_id === "string" ? rec.player_id : "";
    if (!playerId) continue;

    const stats = (rec.stats && typeof rec.stats === "object"
      ? rec.stats
      : {}) as Record<string, unknown>;
    const playerMeta = (rec.player && typeof rec.player === "object"
      ? rec.player
      : {}) as Record<string, unknown>;
    const pos = String(playerMeta.position || "").toUpperCase();

    const ptsPpr = Number(stats.pts_ppr);
    const ptsHalf = Number(stats.pts_half_ppr);
    const ptsStd = Number(stats.pts_std);
    const receptions = Number(stats.rec || 0);
    const passTds = Number(stats.pass_td || 0);

    let base = Number.NaN;
    if (scoring.ppr >= 0.9 && Number.isFinite(ptsPpr)) {
      base = ptsPpr;
    } else if (scoring.ppr >= 0.4 && scoring.ppr < 0.9 && Number.isFinite(ptsHalf)) {
      base = ptsHalf;
    } else if (scoring.ppr < 0.1 && Number.isFinite(ptsStd)) {
      base = ptsStd;
    } else if (Number.isFinite(ptsStd) && Number.isFinite(receptions)) {
      base = ptsStd + receptions * scoring.ppr;
    } else if (Number.isFinite(ptsHalf)) {
      base = ptsHalf + receptions * (scoring.ppr - 0.5);
    } else if (Number.isFinite(ptsPpr)) {
      base = ptsPpr + receptions * (scoring.ppr - 1);
    }

    if (!Number.isFinite(base) || base <= 0) continue;

    if (pos === "TE" && scoring.tePremium > 0 && Number.isFinite(receptions)) {
      base += receptions * scoring.tePremium;
    }
    if (scoring.passTd !== 4 && Number.isFinite(passTds)) {
      base += passTds * (scoring.passTd - 4);
    }

    const proj = Number(Math.max(0, base).toFixed(1));
    if (proj <= 0) continue;

    const opponent = typeof rec.opponent === "string" && rec.opponent.trim()
      ? normalizeTeam(rec.opponent)
      : undefined;

    out[playerId] = {
      playerId,
      proj,
      floor: Number((proj * 0.62).toFixed(1)),
      ceil: Number((proj * 1.48).toFixed(1)),
      opponent,
    };
  }
  return out;
}

/**
 * Parse FantasyCalc consensus value response into lookup maps by sleeperId and normalized name|pos.
 */
export function parseFantasyCalcValues(rawRows: unknown): {
  bySleeperId: Record<string, FantasyCalcEntry>;
  byNamePos: Record<string, FantasyCalcEntry>;
} {
  const bySleeperId: Record<string, FantasyCalcEntry> = {};
  const byNamePos: Record<string, FantasyCalcEntry> = {};
  if (!Array.isArray(rawRows)) return { bySleeperId, byNamePos };

  for (const row of rawRows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const p = (r.player && typeof r.player === "object"
      ? r.player
      : {}) as Record<string, unknown>;
    const name = typeof p.name === "string" ? p.name.trim() : "";
    const pos = typeof p.position === "string" ? p.position.trim().toUpperCase() : "";
    const value = Number(r.value);
    if (!name || !Number.isFinite(value) || value <= 0) continue;

    const sleeperId =
      typeof p.sleeperId === "string" && p.sleeperId.trim()
        ? p.sleeperId.trim()
        : typeof p.sleeperId === "number"
          ? String(p.sleeperId)
          : undefined;

    const entry: FantasyCalcEntry = {
      sleeperId,
      name,
      pos: pos || "FLEX",
      team: normalizeTeam(typeof p.maybeTeam === "string" ? p.maybeTeam : ""),
      value,
      overallRank: Number(r.overallRank || 999),
      positionRank: Number(r.positionRank || 99),
      trend30Day: Number(r.trend30Day || 0),
    };

    if (sleeperId) bySleeperId[sleeperId] = entry;
    byNamePos[normalizePlayerKey(name, pos)] = entry;
  }

  return { bySleeperId, byNamePos };
}

/**
 * Parse nflverse schedules/games.csv for a target season & week into per-team game context.
 * nflverse convention: spread_line > 0 means home team is favored by spread_line points.
 * Output convention: team.spread < 0 means that team is favored (standard sportsbook notation).
 */
export function parseNflverseScheduleCsv(
  csvText: string,
  season: number,
  week: number,
): Record<string, TeamGameContext> {
  const rows = parseCsv(csvText);
  const out: Record<string, TeamGameContext> = {};

  for (const row of rows) {
    if (Number(row.season) !== season || Number(row.week) !== week) continue;
    const home = normalizeTeam(row.home_team);
    const away = normalizeTeam(row.away_team);
    if (!home || !away || home === "FA" || away === "FA") continue;

    const totalRaw = Number(row.total_line);
    const vegasTotal = Number.isFinite(totalRaw) && totalRaw > 20 ? Number(totalRaw.toFixed(1)) : 45.5;
    const spreadRaw = Number(row.spread_line);
    const homeFavBy = Number.isFinite(spreadRaw) ? spreadRaw : 0;

    const dayShort = (row.weekday || "Sun").slice(0, 3);
    const gametime = row.gametime ? ` ${row.gametime}` : "";
    const kickoff = `${dayShort}${gametime}`.trim();
    const gameKey = `${away}@${home}`;

    out[home] = {
      team: home,
      opponent: `vs ${away}`,
      gameKey,
      vegasTotal,
      spread: Number((-homeFavBy).toFixed(1)),
      kickoff,
      isHome: true,
    };
    out[away] = {
      team: away,
      opponent: `@${home}`,
      gameKey,
      vegasTotal,
      spread: Number(homeFavBy.toFixed(1)),
      kickoff,
      isHome: false,
    };
  }

  return out;
}

/**
 * Parse nflverse snap_counts_{season}.csv and average trailing 3-week offensive snap percentage
 * (0..100) keyed by normalized player|pos.
 */
export function parseNflverseSnapsCsv(
  csvText: string,
  upToWeek: number,
): Record<string, number> {
  const rows = parseCsv(csvText);
  const minWeek = Math.max(1, upToWeek - 3);
  const acc = new Map<string, { sum: number; count: number }>();

  for (const row of rows) {
    const wk = Number(row.week);
    if (!Number.isFinite(wk) || wk < minWeek || wk > upToWeek) continue;
    const name = row.player || "";
    const pos = (row.position || "").toUpperCase();
    const pctRaw = Number(row.offense_pct);
    if (!name || !Number.isFinite(pctRaw) || pctRaw < 0) continue;
    const pct = pctRaw <= 1 ? pctRaw * 100 : pctRaw;
    const key = normalizePlayerKey(name, pos);
    const cur = acc.get(key) ?? { sum: 0, count: 0 };
    cur.sum += pct;
    cur.count += 1;
    acc.set(key, cur);
  }

  const out: Record<string, number> = {};
  for (const [k, v] of acc) {
    out[k] = Number((v.sum / v.count).toFixed(1));
  }
  return out;
}

async function fetchTextCached(
  url: string,
  cachePath: string,
  ttlMs: number,
): Promise<string | null> {
  if (existsSync(cachePath)) {
    const age = Date.now() - statSync(cachePath).mtimeMs;
    if (age < ttlMs) {
      return readFileSync(cachePath, "utf8");
    }
  }
  try {
    const res = await fetch(url, {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return existsSync(cachePath) ? readFileSync(cachePath, "utf8") : null;
    const text = await res.text();
    mkdirSync(resolve(cachePath, ".."), { recursive: true });
    writeFileSync(cachePath, text, "utf8");
    return text;
  } catch {
    return existsSync(cachePath) ? readFileSync(cachePath, "utf8") : null;
  }
}

export async function fetchSleeperProjections(
  season: number,
  week: number,
  cacheDir: string,
  scoring: ScoringProfile,
): Promise<Record<string, SleeperProjectionEntry>> {
  const url = `https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE&position[]=K&position[]=DEF`;
  const raw = await fetchTextCached(
    url,
    resolve(cacheDir, `sleeper-proj-${season}-w${week}.json`),
    2 * 60 * 60 * 1000,
  );
  if (!raw) return {};
  try {
    return parseSleeperProjections(JSON.parse(raw), scoring);
  } catch {
    return {};
  }
}

export async function fetchFantasyCalcValues(
  cfg: LeagueConfig,
  cacheDir: string,
): Promise<{
  bySleeperId: Record<string, FantasyCalcEntry>;
  byNamePos: Record<string, FantasyCalcEntry>;
}> {
  const scoring = parseScoringProfile(cfg);
  const isDynasty = cfg.format === "dynasty";
  const numQbs = scoring.isSuperflex ? 2 : 1;
  const pprParam = scoring.ppr >= 0.9 ? 1 : scoring.ppr >= 0.4 ? 0.5 : 0;
  const teams = Math.max(8, Math.min(16, cfg.teams || 12));
  const url = `https://api.fantasycalc.com/values/current?isDynasty=${isDynasty}&numQbs=${numQbs}&numTeams=${teams}&ppr=${pprParam}`;
  const cacheName = `fantasycalc-${isDynasty ? "dyn" : "red"}-${numQbs}qb-${teams}t-${pprParam}ppr.json`;
  const raw = await fetchTextCached(url, resolve(cacheDir, cacheName), 12 * 60 * 60 * 1000);
  if (!raw) return { bySleeperId: {}, byNamePos: {} };
  try {
    return parseFantasyCalcValues(JSON.parse(raw));
  } catch {
    return { bySleeperId: {}, byNamePos: {} };
  }
}

export async function fetchNflverseSchedule(
  season: number,
  week: number,
  cacheDir: string,
): Promise<Record<string, TeamGameContext>> {
  const url = "https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv";
  const raw = await fetchTextCached(url, resolve(cacheDir, "nflverse-games.csv"), 12 * 60 * 60 * 1000);
  if (!raw) return {};
  return parseNflverseScheduleCsv(raw, season, week);
}

export async function fetchNflverseSnaps(
  season: number,
  week: number,
  cacheDir: string,
): Promise<Record<string, number>> {
  const url = `https://github.com/nflverse/nflverse-data/releases/download/snap_counts/snap_counts_${season}.csv`;
  const raw = await fetchTextCached(url, resolve(cacheDir, `nflverse-snaps-${season}.csv`), 12 * 60 * 60 * 1000);
  if (!raw) return {};
  return parseNflverseSnapsCsv(raw, week);
}
