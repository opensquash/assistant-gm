import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const KIT_GATE_PATH = resolve(ROOT, "..", "_kit", "src", "gate.ts");
const KIT_DRIFT_PATH = resolve(ROOT, "..", "_kit", "src", "check-drift.ts");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

describe("Public Air-Gap & Hygiene Verification", () => {
  test("example configs use strictly synthetic placeholders and read-only safety posture", () => {
    const leagues = JSON.parse(readFileSync(join(ROOT, "config", "leagues.example.json"), "utf8"));
    expect(leagues.owner.handle).toBe("your_sleeper_handle");
    expect(leagues.leagues.every((l: { leagueId: string }) => /^0+\d+$/.test(l.leagueId))).toBe(true);

    const strategy = JSON.parse(readFileSync(join(ROOT, "config", "strategy.example.json"), "utf8"));
    expect(strategy.gmStyle.neverAutoMutate).toBe(true);
  });

  test("standalone repository scan finds zero secret shapes, private hosts, or legacy leak-test artifacts", () => {
    const legacyMarker = ["FORBIDDEN", "B64"].join("_");
    const secretShapes: RegExp[] = [
      /\b[s]k-[p]roj-[A-Za-z0-9_-]{16,}\b/,
      /\bA[K]IA[0-9A-Z]{16}\b/,
      /-----BEGIN (?:[R]SA |[E]C |[O]PENSSH |[D]SA |[P]GP )?PRIVATE [K]EY-----/,
      /\.[t]s\.net\b/i,
      /~\/[s]quish\b/i,
    ];

    const dirs = ["src", "scripts", "config", "extension", "tests"];
    for (const d of dirs) {
      for (const file of walkFiles(join(ROOT, d))) {
        if (file.endsWith(".png")) continue;
        const text = readFileSync(file, "utf8");
        expect(text.includes(legacyMarker)).toBe(false);
        for (const re of secretShapes) {
          expect(re.test(text)).toBe(false);
        }
      }
    }
  });

  test("llms.txt exists with lexicographically sorted verified entries", () => {
    const llmsPath = join(ROOT, "llms.txt");
    expect(existsSync(llmsPath)).toBe(true);
    const raw = readFileSync(llmsPath, "utf8");
    const lines = raw.trimEnd().split(/\r?\n/);
    expect(lines[0]).toBe("# sleeper-gm");
    expect(lines).toContain("## Index");
    const paths: string[] = [];
    for (const line of lines) {
      const m = /^- \[([^\]]+)\]\(([^)]+)\): .+$/.exec(line);
      if (!m) continue;
      expect(m[1]).toBe(m[2]);
      expect(existsSync(join(ROOT, m[2]!))).toBe(true);
      paths.push(m[2]!);
    }
    expect(paths.length).toBeGreaterThan(5);
    const sorted = [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(paths).toEqual(sorted);
  });

  if (existsSync(KIT_GATE_PATH)) {
    test("open-gate passes clean across sleeper-gm and catches synthetic negative fixtures", async () => {
      const { runGate } = await import(KIT_GATE_PATH);
      const report = runGate({ root: ROOT, allowNoPatterns: true, patternsOverride: null });
      expect(report.summary.fail).toBe(0);
      expect(report.ok).toBe(true);

      const sandbox = mkdtempSync(join(tmpdir(), "sgm-gate-synthetic-"));
      try {
        const cleanDir = join(sandbox, "clean");
        mkdirSync(cleanDir, { recursive: true });
        writeFileSync(join(cleanDir, "README.md"), "# Synthetic Clean Fixture\n", "utf8");
        const cleanReport = runGate({ root: cleanDir, allowNoPatterns: true, patternsOverride: null });
        expect(cleanReport.ok).toBe(true);

        const badDir = join(sandbox, "bad");
        mkdirSync(badDir, { recursive: true });
        const syntheticHost = ["demo-node", String.fromCharCode(116, 115), "net"].join(".");
        const syntheticSecret = [
          String.fromCharCode(115, 107),
          "proj",
          "AbCdEfGhIjKlMnOpQrStUvWxYz123456",
        ].join("-");
        const syntheticPattern = ["sgm-unit", "canary", "marker"].join("-");
        writeFileSync(
          join(badDir, "fixture.txt"),
          `host=${syntheticHost}\nkey=${syntheticSecret}\npat=${syntheticPattern}\n`,
          "utf8",
        );

        const badReport = runGate({
          root: badDir,
          patternsOverride: {
            private: [syntheticPattern],
            identity: [],
          },
        });
        expect(badReport.ok).toBe(false);
        const failedChecks = new Set(
          badReport.results.filter((r: { status: string }) => r.status === "FAIL").map((r: { check: string }) => r.check),
        );
        expect(failedChecks.has("no-internal-hosts")).toBe(true);
        expect(failedChecks.has("no-secrets")).toBe(true);
        expect(failedChecks.has("private-patterns")).toBe(true);
      } finally {
        rmSync(sandbox, { recursive: true, force: true });
      }
    });
  }

  if (existsSync(KIT_DRIFT_PATH)) {
    test("open-check-drift confirms zero template or llms.txt drift", async () => {
      const { checkDrift } = await import(KIT_DRIFT_PATH);
      const drift = checkDrift({ root: ROOT });
      expect(drift.template.status).toBe("pass");
      expect(drift.llms.status).toBe("pass");
      expect(drift.ok).toBe(true);
    });
  }
});
