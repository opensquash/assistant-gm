import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface LeagueConfig {
  key: string;
  name: string;
  platform: "sleeper" | "custom";
  leagueId: string;
  format: "dynasty" | "redraft";
  scoring: string;
  teams: number;
  faabBudget: number;
  tradeDeadlineWeek: number | null;
  rosterSlots: string[];
}

export interface LeaguesFile {
  owner: { handle: string; displayName: string };
  season: number;
  week: number;
  leagues: LeagueConfig[];
}

export interface LeagueStrategy {
  horizon: "win-now" | "balanced" | "rebuild";
  lineupPolicy: string;
  protectCore: string[];
  protectPicks: string[];
  tradeTargets: string[];
  surplusPositions: string[];
  notes: string;
}

export interface StrategyFile {
  version: number;
  gmStyle: {
    defaultPosture: string;
    citationPolicy: string;
    acceptanceDisplayCap: number;
    neverAutoMutate: boolean;
  };
  leagues: Record<string, LeagueStrategy>;
}

export const ROOT_DIR = resolve(import.meta.dir, "..");
export const CONFIG_DIR = process.env.FANTASY_CONFIG_DIR
  ? resolve(process.env.FANTASY_CONFIG_DIR)
  : process.env.XDG_CONFIG_HOME
    ? resolve(process.env.XDG_CONFIG_HOME, "assistant-gm")
    : resolve(ROOT_DIR, "config");
export const DATA_DIR = process.env.DATA_DIR
  ? resolve(process.env.DATA_DIR)
  : process.env.XDG_DATA_HOME
    ? resolve(process.env.XDG_DATA_HOME, "assistant-gm")
    : resolve(ROOT_DIR, "data");
export const DEFAULT_HOST = process.env.HOST || "127.0.0.1";
export const DEFAULT_PORT = Number(process.env.PORT || 31345);
export const DEFAULT_LLM_BASE_URL = (process.env.LLM_BASE_URL || "http://localhost:8080/v1").replace(/\/+$/, "");

function loadJsonWithFallback<T>(primary: string, fallback: string, repoFallback?: string): T {
  const path = existsSync(primary)
    ? primary
    : existsSync(fallback) || !repoFallback
      ? fallback
      : repoFallback;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function loadLeagues(): LeaguesFile {
  const explicitCfg = Boolean(process.env.FANTASY_CONFIG_DIR);
  return loadJsonWithFallback<LeaguesFile>(
    resolve(CONFIG_DIR, "leagues.json"),
    resolve(CONFIG_DIR, "leagues.example.json"),
    explicitCfg ? undefined : resolve(ROOT_DIR, "config", "leagues.example.json"),
  );
}

export function loadStrategy(): StrategyFile {
  const explicitCfg = Boolean(process.env.FANTASY_CONFIG_DIR);
  return loadJsonWithFallback<StrategyFile>(
    resolve(CONFIG_DIR, "strategy.json"),
    resolve(CONFIG_DIR, "strategy.example.json"),
    explicitCfg ? undefined : resolve(ROOT_DIR, "config", "strategy.example.json"),
  );
}
