#!/usr/bin/env node
// Daily CFBD sync, run by hand (GitHub Actions → "CFBD sync" → Run workflow).
// The API server runs the same thing on its own schedule (src/jobs/schedule.js).
// Usage:
//   DATABASE_URL=... CFBD_API_KEY=... node src/jobs/daily.js [--season 2026] [--dry-run]

import { createPool } from "../db/store.js";
import { createCfbdClient } from "../cfbd/client.js";
import { runDaily } from "./runDaily.js";
import { currentSeason } from "./schedule.js";

const args = process.argv.slice(2);
const seasonIdx = args.indexOf("--season");
const season = seasonIdx >= 0 ? Number(args[seasonIdx + 1]) : currentSeason();
const dryRun = args.includes("--dry-run");

const pool = createPool();
try {
  const result = await runDaily({ pool, cfbd: createCfbdClient(), season, dryRun, trigger: "manual" });
  // Every step has run; fail the job (so it shows red) only if something went wrong.
  if (result.ran && !result.ok) {
    console.error(`finished with ${result.errors.length} error(s):\n${result.errors.join("\n")}`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
