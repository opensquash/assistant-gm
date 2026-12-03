export interface CitedValue {
  raw: number;
  display: string;
  cite: string;
}

export interface LineupSlot {
  slot: string;
  player: string;
  pos: string;
  team: string;
  opp: string;
  proj: number;
  floor: number;
  ceil: number;
  vegasTotal: number;
  spread: number;
  status: "OK" | "Q" | "D" | "OUT" | "BYE";
  kickoff: string;
  wopr?: number;
  snapPct?: number;
  cite: string;
}

export interface RunbookAction {
  id: string;
  pri: 0 | 1 | 2;
  league: string;
  kind: "lineup" | "waiver" | "trade";
  title: string;
  why: string;
  lock: { display: string; iso: string };
  impact: CitedValue;
  copy?: string;
}

export interface TradePackage {
  rank: number;
  with: string;
  withRecord: string;
  give: string[];
  get: string[];
  dTitle: CitedValue;
  pAccept: CitedValue;
  why: string;
  pitch: string;
}

export interface WaiverTarget {
  rank: number;
  player: string;
  pos: string;
  team: string;
  drop: string;
  proj: number;
  bid: number;
  winBidProb: number;
  dTitle: CitedValue;
  why: string;
}

export interface RivalDossier {
  league: string;
  manager: string;
  record: string;
  faabLeft: number;
  tendency: string;
  needs: string[];
  surplus: string[];
  tradeCount: number;
  cite: string;
}

export interface MarketRow {
  league: string;
  player: string;
  pos: string;
  team: string;
  engineValue: number;
  marketValue: number;
  edge: number;
  tag: "BUY" | "SELL" | "HOLD";
  cite: string;
}

export interface LeagueOdds {
  league: string;
  name: string;
  record: string;
  rank: number;
  teams: number;
  playoffProb: CitedValue;
  byeProb: CitedValue;
  titleProb: CitedValue;
  matchup: {
    opponent: string;
    oppRecord: string;
    setPts: number;
    optPts: number;
    oppPts: number;
    setWinProb: number;
    optWinProb: number;
  };
  startersSet: LineupSlot[];
  startersOpt: LineupSlot[];
  bench: LineupSlot[];
}

export interface EngineSnapshot {
  stamp: string;
  season: number;
  week: number;
  owner: string;
  leagues: LeagueOdds[];
  runbook: { open: RunbookAction[]; later: RunbookAction[]; nextLock: { display: string } };
  trades: Record<string, { league: string; name: string; deadlinePassed: boolean; packages: TradePackage[] }>;
  waivers: Record<string, WaiverTarget[]>;
  market: Record<string, MarketRow[]>;
  rivals: RivalDossier[];
}
