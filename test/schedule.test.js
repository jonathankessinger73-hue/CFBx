import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { slotsFor, dueSlot, currentSeason, startSchedule } from "../src/jobs/schedule.js";
import { runDaily, DAILY_LOCK } from "../src/jobs/runDaily.js";
import { createStore } from "../src/db/store.js";
import { TEST_DATABASE_URL, freshDatabase } from "./helpers/db.js";
import { buildSeed } from "../src/seed/buildSeed.js";
import { writeSeed } from "../src/seed/writeSeed.js";

const skip = !TEST_DATABASE_URL && "TEST_DATABASE_URL not set";
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));

test("game-day slots: Saturdays, Thursday/Friday nights, CFP rankings nights in Nov-Dec", () => {
  const hm = (list) => list.map((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);
  assert.deepEqual(hm(slotsFor({ month: 10, weekday: 1 })), ["6:00"]); // a Monday
  assert.deepEqual(hm(slotsFor({ month: 10, weekday: 6 })), ["0:30", "6:00", "9:00", "10:00", "11:00", "17:00", "21:00"]);
  assert.deepEqual(hm(slotsFor({ month: 10, weekday: 2 })), ["6:00"]); // October Tuesday: no CFP yet
  assert.deepEqual(hm(slotsFor({ month: 11, weekday: 2 })), ["6:00", "22:30"]);
  assert.deepEqual(hm(slotsFor({ month: 12, weekday: 3 })), ["0:30", "6:00", "22:30"]);
  assert.deepEqual(hm(slotsFor({ month: 12, weekday: 0 })), ["1:30", "6:00", "13:00", "15:00"]);
});

test("a slot is due from its start for 45 minutes, in Eastern time either side of DST", () => {
  // Sat Nov 28 2026, 5:00pm EST = 22:00 UTC.
  assert.equal(dueSlot(new Date("2026-11-28T22:00:00Z")), "2026-11-28 17:00");
  assert.equal(dueSlot(new Date("2026-11-28T22:44:00Z")), "2026-11-28 17:00");
  assert.equal(dueSlot(new Date("2026-11-28T22:45:00Z")), null);
  assert.equal(dueSlot(new Date("2026-11-28T21:59:00Z")), null);
  // Sat Oct 3 2026, 9:00am EDT = 13:00 UTC.
  assert.equal(dueSlot(new Date("2026-10-03T13:10:00Z")), "2026-10-03 09:00");
  // Tue Dec 1 2026, 10:30pm EST = Wed 03:30 UTC (CFP rankings night).
  assert.equal(dueSlot(new Date("2026-12-02T03:31:00Z")), "2026-12-01 22:30");
});

test("season: SEASON if set, else the year, with Jan-Feb bowls in the season before", () => {
  assert.equal(currentSeason(new Date("2026-11-28T12:00:00Z"), {}), 2026);
  assert.equal(currentSeason(new Date("2027-01-10T12:00:00Z"), {}), 2026);
  assert.equal(currentSeason(new Date("2027-03-10T12:00:00Z"), {}), 2027);
  assert.equal(currentSeason(new Date("2027-01-10T12:00:00Z"), { SEASON: "2025" }), 2025);
});

test("the scheduler runs each slot once, and retries one skipped by the lock", async () => {
  let clock = new Date("2026-11-28T22:00:00Z");
  const runs = [];
  let locked = true;
  const run = async (slot) => {
    runs.push(slot);
    return { ran: !locked };
  };
  const stop = startSchedule({ run, log: () => {}, everyMs: 5, now: () => clock });
  const wait = () => new Promise((r) => setTimeout(r, 30));
  await wait(); // locked: tries again every tick
  assert.ok(runs.length >= 2);
  assert.ok(runs.every((s) => s === "2026-11-28 17:00"));
  locked = false;
  await wait();
  const n = runs.length;
  await wait(); // ran: no more runs for this slot
  assert.equal(runs.length, n);
  clock = new Date("2026-11-29T02:05:00Z"); // 9:05pm ET
  await wait();
  stop();
  assert.equal(runs.at(-1), "2026-11-28 21:00");
  assert.equal(runs.filter((s) => s === "2026-11-28 21:00").length, 1);
});

let pool;
before(async () => {
  if (skip) return;
  pool = await freshDatabase();
  await writeSeed(pool, buildSeed({ teams: read("teams.json"), results: read("results-2026.json"), schedule: read("schedule-2026.json"), season: 2026 }));
});
after(async () => {
  if (pool) await pool.dropDatabase();
});

const quietCfbd = { lines: async () => [], games: async () => [] };

test("runDaily logs each run; /status reads it; a second sync waits for the first", { skip }, async () => {
  const store = createStore(pool);
  assert.deepEqual(await store.getSyncStatus(), { last: null, last_ok: null });

  const r = await runDaily({ pool, cfbd: quietCfbd, season: 2026, trigger: "schedule", log: () => {} });
  assert.deepEqual([r.ran, r.ok], [true, true]);
  const s = await store.getSyncStatus();
  assert.equal(s.last.ok, true);
  assert.equal(s.last.trigger, "schedule");
  assert.match(s.last.summary, /0 games applied/);

  // While another sync holds the lock, a second one does nothing.
  const holder = await pool.connect();
  await holder.query("select pg_advisory_lock($1)", [DAILY_LOCK]);
  const skipped = await runDaily({ pool, cfbd: quietCfbd, season: 2026, log: () => {} });
  await holder.query("select pg_advisory_unlock($1)", [DAILY_LOCK]);
  holder.release();
  assert.deepEqual(skipped, { ran: false });
  const { rows } = await pool.query("select count(*)::int as n from job_runs");
  assert.equal(rows[0].n, 1);

  // CFBD down: the other steps still run, and the run is logged as failed.
  const down = { lines: async () => { throw new Error("CFBD 503"); }, games: async () => [] };
  const bad = await runDaily({ pool, cfbd: down, season: 2026, log: () => {} });
  assert.deepEqual([bad.ran, bad.ok], [true, false]);
  assert.match(bad.errors[0], /CFBD 503/);
  const after = await store.getSyncStatus();
  assert.equal(after.last.ok, false);
  assert.match(after.last.error, /CFBD 503/);
  assert.equal(after.last_ok.trigger, "schedule");
});
