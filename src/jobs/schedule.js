// When the API server runs the daily CFBD sync on its own. Times are Eastern,
// so daylight saving is handled for us. (This replaced GitHub Actions' cron,
// which ran hours late or not at all on busy days.)
//
//   every day        6:00am
//   Fri, Sat         12:30am     Thursday and Friday night games
//   Sat              9, 10, 11am late line moves before noon kickoffs
//   Sat              5pm, 9pm    early and afternoon games
//   Sun              1:30am      late games
//   Nov-Dec Tue, Wed 10:30pm     CFP rankings night
//   Nov-Dec Wed, Thu 12:30am     ...and again after midnight
//   Dec Sun          1pm, 3pm    final rankings / Playoff selection
//
// The server checks every minute. A slot that was missed (server restarting,
// another sync still running) is still picked up for up to CATCH_UP_MIN.

export const CATCH_UP_MIN = 45;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Today's run times for an Eastern date, as minutes after midnight. */
export function slotsFor({ month, weekday }) {
  const t = (h, m = 0) => h * 60 + m;
  const slots = [t(6)];
  if (weekday === 5 || weekday === 6) slots.push(t(0, 30));
  if (weekday === 6) slots.push(t(9), t(10), t(11), t(17), t(21));
  if (weekday === 0) slots.push(t(1, 30));
  if (month === 11 || month === 12) {
    if (weekday === 2 || weekday === 3) slots.push(t(22, 30));
    if (weekday === 3 || weekday === 4) slots.push(t(0, 30));
  }
  if (month === 12 && weekday === 0) slots.push(t(13), t(15));
  return [...new Set(slots)].sort((a, b) => a - b);
}

/** A moment as an Eastern calendar date and time. */
export function easternParts(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS.indexOf(parts.weekday),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/**
 * The slot that is due now (its start passed less than CATCH_UP_MIN ago), as a
 * key like "2026-11-28 17:00", or null.
 */
export function dueSlot(now = new Date()) {
  const e = easternParts(now);
  const due = slotsFor(e).filter((m) => m <= e.minutes && e.minutes - m < CATCH_UP_MIN);
  if (!due.length) return null;
  const m = due[due.length - 1];
  const pad = (n) => String(n).padStart(2, "0");
  return `${e.year}-${pad(e.month)}-${pad(e.day)} ${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** SEASON if set; otherwise the year, with January-February bowls in the season before. */
export function currentSeason(now = new Date(), env = process.env) {
  if (env.SEASON) return Number(env.SEASON);
  const e = easternParts(now);
  return e.month <= 2 ? e.year - 1 : e.year;
}

/**
 * Runs `run(slotKey)` once per due slot. Returns a stop function.
 * `run` should resolve to { ran } from runDaily: a slot whose run was skipped
 * because another sync held the lock is tried again next minute.
 */
export function startSchedule({ run, log = console.log, everyMs = 60_000, now = () => new Date() }) {
  let last = null;
  let busy = false;
  const tick = async () => {
    const slot = dueSlot(now());
    if (!slot || slot === last || busy) return;
    busy = true;
    try {
      log(`scheduled sync: ${slot} ET`);
      const result = await run(slot);
      if (result?.ran !== false) last = slot;
    } catch (err) {
      last = slot; // don't retry a crash every minute; the next slot will run
      log(`scheduled sync failed: ${err.message}`);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, everyMs);
  timer.unref?.();
  tick();
  return () => clearInterval(timer);
}
