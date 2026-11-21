import test from "node:test";
import assert from "node:assert/strict";
import { buildActivityLog } from "../lib/activity-log.ts";

const origin = Date.parse("2026-11-13T12:00:00.000Z");
const iso = (seconds) => new Date(origin + seconds * 1000).toISOString();
const row = (start, end, extra = {}) => ({
  label: "Walking", source: "device", timingBasis: "device_recorded",
  windowStartAt: iso(start), windowEndAt: iso(end), ...extra,
});

test("adjacent equal labels form an observed-duration segment regardless of row order", () => {
  const rows = [row(0, 1), row(1, 2), row(2, 3, { label: "Sitting" })];
  const result = buildActivityLog(rows);
  assert.deepEqual(result, buildActivityLog([...rows].reverse()));
  assert.deepEqual(result.segments.map(({ label, startAt, endAt, durationSeconds, sampleCount }) =>
    ({ label, startAt, endAt, durationSeconds, sampleCount })), [
    { label: "Walking", startAt: iso(0), endAt: iso(2), durationSeconds: 2, sampleCount: 2 },
    { label: "Sitting", startAt: iso(2), endAt: iso(3), durationSeconds: 1, sampleCount: 1 },
  ]);
  assert.equal(result.coverage.observedSeconds, 3);
});

test("repeated behavior reports are grouped without adding gaps to duration", () => {
  const result = buildActivityLog([row(0, 1), row(1.05, 2.05), row(2.2, 3.2)]);
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].endAt, iso(3.2));
  assert.equal(result.segments[0].durationSeconds, 3);
  assert.equal(result.coverage.observedSeconds, 3);
  assert.equal(result.totals[0].durationSeconds, 3);
});

test("periodic same-behavior reports merge while behavior changes and long gaps split",()=>{
  const result=buildActivityLog([row(0,1),row(4,5),row(8,9),row(12,13,{label:"Sitting"}),row(16,17),row(80,81)]);
  assert.deepEqual(result.segments.map(s=>[s.label,s.durationSeconds,s.sampleCount]),[
    ["Walking",3,3],["Sitting",1,1],["Walking",1,1],["Walking",1,1],
  ]);
  assert.equal(result.coverage.observedSeconds,6);
});

test("overlapping and duplicate windows do not count time twice", () => {
  const result = buildActivityLog([
    row(0, 2, { id: "a" }), row(0, 2, { id: "a" }),
    row(1, 3, { label: "Sitting", id: "b" }), row(1.5, 2.5),
  ]);
  assert.deepEqual(result.segments.map(({ label, startAt, endAt, durationSeconds, sampleCount }) =>
    ({ label, startAt, endAt, durationSeconds, sampleCount })), [
    { label: "Walking", startAt: iso(0), endAt: iso(2), durationSeconds: 2, sampleCount: 1 },
    { label: "Sitting", startAt: iso(2), endAt: iso(3), durationSeconds: 1, sampleCount: 1 },
  ]);
  assert.equal(result.coverage.observedSeconds, 3);
});

test("sources and timing bases remain separate and global coverage is a union", () => {
  const result = buildActivityLog([
    row(0, 1), row(1, 2, { timingBasis: "server_received" }),
    row(0, 2, { source: "simulation" }),
  ]);
  assert.equal(result.segments.length, 3);
  assert.equal(result.totals.length, 3);
  assert.deepEqual(result.totals.map((total) => total.durationSeconds), [1, 1, 2]);
  assert.equal(result.coverage.observedSeconds, 2);
  assert.match(result.note, /not verified capture time/);
});

test("legacy points, invalid ranges, missing labels, and timezone-free timestamps add no duration", () => {
  const result = buildActivityLog([
    { label: "Walking", source: "device", created_at: iso(1) },
    row(1, 1), row(2, 1), row(0, 1, { label: " " }),
    row(0, 1, { source: undefined }), row(0, 1, { windowStartAt: "not-a-date" }),
    row(0, 1, { windowStartAt: "2026-11-13T12:00:00.000" }),
    null, {},
  ]);
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.totals, []);
  assert.deepEqual(result.coverage, { startAt: null, endAt: null, observedSeconds: 0 });
});

test("only the newest 500 valid windows are retained", () => {
  const rows = Array.from({ length: 505 }, (_, index) => row(index, index + 1));
  const result = buildActivityLog(rows.reverse());
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].sampleCount, 500);
  assert.equal(result.coverage.startAt, iso(5));
  assert.equal(result.coverage.endAt, iso(505));
  assert.equal(result.coverage.observedSeconds, 500);
});

test("unknown timing basis is preserved as unspecified rather than claiming capture time", () => {
  const result = buildActivityLog([row(0, 1, { timingBasis: undefined })]);
  assert.equal(result.segments[0].timingBasis, "unspecified");
  assert.equal(result.totals[0].timingBasis, "unspecified");
});
