import test from "node:test";
import assert from "node:assert/strict";
import { stepPeriods, legacyEspBoot } from "../lib/step-calendar.mjs";
test("New York local day and Monday week boundaries are independent of UTC midnight",()=>{
  const before=stepPeriods(new Date("2026-11-16T04:59:59.999Z"));
  const after=stepPeriods(new Date("2026-11-16T05:00:00Z"));
  assert.equal(before.today.date,"2026-11-15");
  assert.equal(before.week.startDate,"2026-11-09");
  assert.equal(after.today.date,"2026-11-16");
  assert.equal(after.week.startDate,"2026-11-16");
  assert.equal(after.week.endAt,"2026-11-23T05:00:00.000Z");
});
test("calendar days and weeks respect both daylight-saving transitions",()=>{
  const spring=stepPeriods(new Date("2026-03-08T12:00:00Z"));
  const fall=stepPeriods(new Date("2026-11-01T12:00:00Z"));
  assert.equal(Date.parse(spring.today.endAt)-Date.parse(spring.today.startAt),23*3600000);
  assert.equal(Date.parse(fall.today.endAt)-Date.parse(fall.today.startAt),25*3600000);
  assert.equal(Date.parse(spring.week.endAt)-Date.parse(spring.week.startAt),167*3600000);
  assert.equal(Date.parse(fall.week.endAt)-Date.parse(fall.week.startAt),169*3600000);
});
test("only recognized legacy session identifiers supply an ESP32 boot identity",()=>{
  assert.equal(legacyEspBoot("avr-00000001-1234567890abcdef-2"),"esp-1234567890abcdef");
  assert.equal(legacyEspBoot("demo"),null);
});
