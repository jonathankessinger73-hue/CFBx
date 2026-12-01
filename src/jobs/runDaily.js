// The daily sync, shared by the API server's own schedule (src/jobs/schedule.js)
// and the manual command (src/jobs/daily.js, run from GitHub Actions).
//
// - Only one runs at a time, wherever it was started: a Postgres advisory lock.
// - Every step runs even if an earlier one failed, and each run is written to
//   job_runs so /status can show when prices last updated.

import { syncSeason } from "./syncSeason.js";

// Any fixed number; shared by everything that runs the daily sync.
export const DAILY_LOCK = 704_210_001;

export function describeSummary(s) {
  return (
    `${s.linesPosted} lines posted, ${s.lineMoves} line moves, ${s.gamesApplied} games applied, ` +
    `${s.fcsGames} FCS games recorded, ${s.unmatched.length} unmatched, ${s.recordsUpdated} records, ` +
    `${s.pollMoves} poll moves, ${s.recruitingMoves} recruiting moves, ${s.dividendsPaid} payouts, ` +
    `${s.gamesAdded} games added, ${s.logosUpdated} logos`
  );
}

/**
 * @returns {Promise<{ran: boolean, ok?: boolean, summary?: object, errors?: string[]}>}
 *   ran=false when another sync holds the lock (nothing was done).
 */
export async function runDaily({ pool, cfbd, season, dryRun = false, trigger = "manual", log = console.log }) {
  const lock = await pool.connect();
  let runId = null;
  try {
    const { rows } = await lock.query("select pg_try_advisory_lock($1) as got", [DAILY_LOCK]);
    if (!rows[0].got) {
      log("another sync is already running; skipped");
      return { ran: false };
    }
    if (!dryRun) {
      const r = await pool.query("insert into job_runs (name, trigger) values ('daily', $1) returning id", [trigger]);
      runId = r.rows[0].id;
    }
    const errors = [];
    const step = async (name, fn) => {
      try {
        return await fn();
      } catch (err) {
        log(`${name} failed: ${err.message}`);
        errors.push(`${name}: ${err.message}`);
      }
    };

    // Also run by the API server every few minutes; here too so hype still
    // fades if the server is down.
    if (!dryRun) {
      await step("decay_hype", () => pool.query("select decay_hype()"));
      await step("settle_options", () => pool.query("select settle_options()"));
    }
    const summary = await step("sync", () => syncSeason({ pool, cfbd, season, dryRun, log }));
    if (summary) errors.push(...summary.errors);
    // List options around the prices this run just moved, then the rest.
    if (!dryRun) {
      for (const fn of ["ensure_option_series", "record_net_worth", "run_competitions"]) {
        await step(fn, () => pool.query(`select ${fn}()`));
      }
    }
    if (summary) log(`${dryRun ? "[dry run] " : ""}season ${season}: ${describeSummary(summary)}`);
    const ok = errors.length === 0;
    if (runId) {
      await pool.query("update job_runs set finished_at = now(), ok = $2, summary = $3, error = $4 where id = $1", [
        runId,
        ok,
        summary ? JSON.stringify({ season, text: describeSummary(summary), gamesApplied: summary.gamesApplied }) : null,
        ok ? null : errors.join("\n").slice(0, 4000),
      ]);
    }
    return { ran: true, ok, summary, errors };
  } catch (err) {
    if (runId) {
      await pool
        .query("update job_runs set finished_at = now(), ok = false, error = $2 where id = $1", [runId, err.message])
        .catch(() => {});
    }
    throw err;
  } finally {
    await lock.query("select pg_advisory_unlock($1)", [DAILY_LOCK]).catch(() => {});
    lock.release();
  }
}
