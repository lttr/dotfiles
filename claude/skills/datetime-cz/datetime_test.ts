import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const SCRIPT = fileURLToPath(new URL("./datetime.ts", import.meta.url));

type Json = Record<string, unknown>;

function raw(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, stdout, stderr });
    });
  });
}

async function run(args: string[]): Promise<Json> {
  const { code, stdout, stderr } = await raw(args);
  if (code !== 0) throw new Error(`exit ${code}: ${stderr}`);
  return JSON.parse(stdout) as Json;
}

const WEEKDAYS_CZ = ["pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota", "neděle"];

// ── now ────────────────────────────────────────────────────────────
await test("now: shape, ISO date, weekday consistency", async () => {
  const r = await run(["now"]);
  assert.match(r.date as string, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(r.time as string, /^\d{2}:\d{2}:\d{2}$/);
  assert.deepEqual(r.timezone, "Europe/Prague");
  const dow = r.day_of_week as number;
  assert(dow >= 1 && dow <= 7);
  assert.deepEqual(r.weekday_cz, WEEKDAYS_CZ[dow - 1]);
});

await test("now: honors explicit timezone arg", async () => {
  const r = await run(["now", "America/New_York"]);
  assert.deepEqual(r.timezone, "America/New_York");
});

// ── add ────────────────────────────────────────────────────────────
await test("add: plain date + days", async () => {
  const r = await run(["add", "2026-05-04", '{"days":90}']);
  assert.deepEqual(r.result, "2026-08-02");
});

await test("add: datetime + hours/minutes keeps time", async () => {
  const r = await run(["add", "2026-05-04T09:00:00", '{"hours":5,"minutes":30}']);
  assert.deepEqual(r.result, "2026-05-04T14:30:00");
});

await test("add: time component promotes plain date to datetime", async () => {
  const r = await run(["add", "2026-05-04", '{"hours":2}']);
  assert.deepEqual(r.result, "2026-05-04T02:00:00");
});

await test("add: negative duration", async () => {
  const r = await run(["add", "2026-05-04", '{"days":-4}']);
  assert.deepEqual(r.result, "2026-04-30");
});

// ── diff ───────────────────────────────────────────────────────────
await test("diff: default days, full year", async () => {
  const r = await run(["diff", "2026-01-01", "2026-12-31"]);
  assert.deepEqual(r.days, 364);
  assert.deepEqual(r.sign, 1);
  assert.deepEqual(r.iso, "P364D");
});

await test("diff: hours largest unit", async () => {
  const r = await run(["diff", "2026-05-04T09:00:00", "2026-05-04T17:30:00", "hours"]);
  assert.deepEqual(r.hours, 8);
  assert.deepEqual(r.minutes, 30);
  assert.deepEqual(r.iso, "PT8H30M");
});

await test("diff: months largest unit", async () => {
  const r = await run(["diff", "2026-01-15", "2026-05-25", "months"]);
  assert.deepEqual(r.months, 4);
  assert.deepEqual(r.days, 10);
});

await test("diff: reversed range yields negative sign", async () => {
  const r = await run(["diff", "2026-05-10", "2026-05-01"]);
  assert.deepEqual(r.days, -9);
  assert.deepEqual(r.sign, -1);
});

await test("diff: bad largest-unit errors", async () => {
  const { code, stderr } = await raw(["diff", "2026-01-01", "2026-02-01", "fortnights"]);
  assert.deepEqual(code, 1);
  assert.match(stderr, /bad largest-unit/);
});

// ── period ─────────────────────────────────────────────────────────
await test("period: month end (Feb non-leap)", async () => {
  const r = await run(["period", "2026-02-15", "month", "end"]);
  assert.deepEqual(r.result, "2026-02-28");
});

await test("period: week start is Monday", async () => {
  const r = await run(["period", "2026-05-04", "week", "start"]);
  assert.deepEqual(r.result, "2026-05-04"); // already Monday
});

await test("period: week end is Sunday", async () => {
  const r = await run(["period", "2026-05-04", "week", "end"]);
  assert.deepEqual(r.result, "2026-05-10");
});

await test("period: year end", async () => {
  const r = await run(["period", "2026-06-15", "year", "end"]);
  assert.deepEqual(r.result, "2026-12-31");
});

await test("period: day with time gets end-of-day clock", async () => {
  const r = await run(["period", "2026-05-04T12:00:00", "day", "end"]);
  assert.deepEqual(r.result, "2026-05-04T23:59:59");
});

await test("period: bad period errors", async () => {
  const { code, stderr } = await raw(["period", "2026-05-04", "decade", "start"]);
  assert.deepEqual(code, 1);
  assert.match(stderr, /bad period/);
});

// ── next-weekday ───────────────────────────────────────────────────
await test("next-weekday: czech name", async () => {
  const r = await run(["next-weekday", "pátek", "2026-05-25"]);
  assert.deepEqual(r.date, "2026-05-29");
  assert.deepEqual(r.days_from_start, 4);
  assert.deepEqual(r.target_weekday, 5);
});

await test("next-weekday: numeric weekday", async () => {
  const r = await run(["next-weekday", "3", "2026-05-25"]);
  assert.deepEqual(r.date, "2026-05-27");
  assert.deepEqual(r.target_weekday_cz, "středa");
});

await test("next-weekday: same weekday non-inclusive jumps 7 days", async () => {
  const r = await run(["next-weekday", "1", "2026-05-25"]); // Mon
  assert.deepEqual(r.date, "2026-06-01");
  assert.deepEqual(r.days_from_start, 7);
});

await test("next-weekday: same weekday inclusive returns start", async () => {
  const r = await run(["next-weekday", "1", "2026-05-25", "true"]);
  assert.deepEqual(r.date, "2026-05-25");
  assert.deepEqual(r.days_from_start, 0);
});

await test("next-weekday: bad weekday errors", async () => {
  const { code, stderr } = await raw(["next-weekday", "8", "2026-05-25"]);
  assert.deepEqual(code, 1);
  assert.match(stderr, /bad weekday/);
});

// ── dst ────────────────────────────────────────────────────────────
await test("dst: 2026 has spring-forward and fall-back", async () => {
  const r = await run(["dst", "2026"]);
  const t = r.transitions as Json[];
  assert.deepEqual(t.length, 2);
  assert.deepEqual(t[0].date, "2026-03-29");
  assert.deepEqual(t[0].type, "spring_forward");
  assert.deepEqual(t[0].hours_in_day, 23);
  assert.deepEqual(t[1].date, "2026-10-25");
  assert.deepEqual(t[1].type, "fall_back");
  assert.deepEqual(t[1].hours_in_day, 25);
});

// ── is-working-day ─────────────────────────────────────────────────
await test("is-working-day: ordinary weekday", async () => {
  const r = await run(["is-working-day", "2026-05-25"]); // Mon
  assert.deepEqual(r.is_working_day, true);
  assert.deepEqual(r.is_weekend, false);
  assert.deepEqual(r.is_holiday, false);
});

await test("is-working-day: Saturday is weekend", async () => {
  const r = await run(["is-working-day", "2026-05-23"]);
  assert.deepEqual(r.is_weekend, true);
  assert.deepEqual(r.is_working_day, false);
});

await test("is-working-day: Velký pátek is a holiday, not working", async () => {
  const r = await run(["is-working-day", "2026-04-03"]);
  assert.deepEqual(r.is_holiday, true);
  assert.deepEqual(r.holiday_name, "Velký pátek");
  assert.deepEqual(r.is_working_day, false);
});

// ── working-days (counts) ──────────────────────────────────────────
await test("working-days: counts add up to total", async () => {
  const r = await run(["working-days", "2026-05-01", "2026-05-31"]);
  const sum =
    (r.working_days as number) + (r.weekend_days as number) + (r.holiday_days_on_weekday as number);
  assert.deepEqual(sum, r.total_days);
  assert.deepEqual(r.inclusive, true);
});

await test("working-days: reversed range is normalized", async () => {
  const r = await run(["working-days", "2026-05-31", "2026-05-01"]);
  assert.deepEqual(r.from, "2026-05-01");
  assert.deepEqual(r.to, "2026-05-31");
});

// ── working-days --list (the feature this suite was created for) ────
await test("--list: dates.length === working_days", async () => {
  const r = await run(["working-days", "2026-05-01", "2026-05-31", "--list"]);
  assert.deepEqual((r.dates as string[]).length, r.working_days);
});

await test("--list: DST spring-forward 2026-03-29 excluded, Mon 2026-03-30 included", async () => {
  const r = await run(["working-days", "2026-03-27", "2026-03-31", "--list"]);
  const dates = r.dates as string[];
  assert(!dates.includes("2026-03-29"), "Sunday 2026-03-29 must NOT be a working day");
  assert(dates.includes("2026-03-30"), "Monday 2026-03-30 must be a working day");
});

await test("--list: fixed holiday 2026-05-08 (Den vítězství) excluded", async () => {
  const r = await run(["working-days", "2026-05-04", "2026-05-12", "--list"]);
  assert(!(r.dates as string[]).includes("2026-05-08"));
});

await test("--list: Easter-derived 2026-04-06 (Velikonoční pondělí) excluded", async () => {
  const r = await run(["working-days", "2026-04-01", "2026-04-10", "--list"]);
  assert(!(r.dates as string[]).includes("2026-04-06"));
});

await test("no --list: response has no dates key", async () => {
  const r = await run(["working-days", "2026-05-01", "2026-05-31"]);
  assert(!("dates" in r), "count-only contract: no dates key without --list");
});

await test("--list: dates ascending, ISO format, acceptance range", async () => {
  const r = await run(["working-days", "2026-01-01", "2026-05-25", "--list"]);
  const dates = r.dates as string[];
  for (const d of dates) assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  for (let i = 1; i < dates.length; i++) {
    assert(dates[i - 1] < dates[i], `not ascending at ${dates[i]}`);
  }
  assert.deepEqual(dates.length, 98);
  assert.deepEqual(dates[0], "2026-01-02");
  assert.deepEqual(dates.at(-1), "2026-05-25");
});

// ── holidays (range) ───────────────────────────────────────────────
await test("holidays: range includes fixed + Easter-derived, ascending", async () => {
  const r = await run(["holidays", "2026-04-01", "2026-05-10"]);
  const dates = (r.holidays as Json[]).map((h) => h.date as string);
  assert.deepEqual(dates, ["2026-04-03", "2026-04-06", "2026-05-01", "2026-05-08"]);
});

await test("holidays: spans year boundary", async () => {
  const r = await run(["holidays", "2025-12-24", "2026-01-01"]);
  const dates = (r.holidays as Json[]).map((h) => h.date as string);
  assert(dates.includes("2025-12-24"));
  assert(dates.includes("2026-01-01"));
});

// ── holidays-year ──────────────────────────────────────────────────
await test("holidays-year: 2026 has 13 holidays incl. Easter pair", async () => {
  const r = await run(["holidays-year", "2026"]);
  const list = r.holidays as Json[];
  assert.deepEqual(list.length, 13);
  const byName = Object.fromEntries(list.map((h) => [h.name, h.date]));
  assert.deepEqual(byName["Velký pátek"], "2026-04-03");
  assert.deepEqual(byName["Velikonoční pondělí"], "2026-04-06");
});

await test("holidays-year: Easter shifts year to year", async () => {
  const a = await run(["holidays-year", "2026"]);
  const b = await run(["holidays-year", "2027"]);
  const ep = (j: Json) =>
    (j.holidays as Json[]).find((h) => h.name === "Velikonoční pondělí")!.date;
  assert(ep(a) !== ep(b), "Easter Monday should differ across years");
});

// ── sum ────────────────────────────────────────────────────────────
await test("sum: bare numbers are hours", async () => {
  const r = await run(["sum", "1", "1", "1", "5", "1"]);
  assert.deepEqual(r.total_hours, 9);
  assert.deepEqual(r.formatted, "9h 0m");
});

await test("sum: mixed unit-suffixed tokens", async () => {
  const r = await run(["sum", "1h30m", "45m", "2h", "15m"]);
  assert.deepEqual(r.total_hours, 4.5);
  assert.deepEqual(r.formatted, "4h 30m");
});

await test("sum: negatives subtract", async () => {
  const r = await run(["sum", "2h", "-30m"]);
  assert.deepEqual(r.total_seconds, 5400);
  assert.deepEqual(r.formatted, "1h 30m");
});

await test("sum: seconds render in formatted output", async () => {
  const r = await run(["sum", "1h", "1m", "1s"]);
  assert.deepEqual(r.formatted, "1h 1m 1s");
});

await test("sum: bad token errors", async () => {
  const { code, stderr } = await raw(["sum", "abc"]);
  assert.deepEqual(code, 1);
  assert.match(stderr, /bad duration/);
});

// ── dispatch ───────────────────────────────────────────────────────
await test("unknown command exits 1", async () => {
  const { code, stderr } = await raw(["bogus"]);
  assert.deepEqual(code, 1);
  assert.match(stderr, /unknown command/);
});
