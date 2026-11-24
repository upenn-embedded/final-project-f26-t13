import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { stepBatchSchema } from "../lib/step-contract.ts";

let source = readFileSync(new URL("../lib/step-store.ts", import.meta.url), "utf8")
  .replace('import { env } from "cloudflare:workers";', "const env = { get DB() { return globalThis.__stepTestDb; } };")
  .replace('from "./steps/step-runtime.mjs"', `from ${JSON.stringify(new URL("../lib/steps/step-runtime.mjs", import.meta.url).href)}`)
  .replace('from "./activity/activity-runtime.mjs"', `from ${JSON.stringify(new URL("../lib/activity/activity-runtime.mjs", import.meta.url).href)}`)
  .replace('from "./step-calendar.mjs"', `from ${JSON.stringify(new URL("../lib/step-calendar.mjs", import.meta.url).href)}`)
  .replace('import { DEVICE_ID } from "./paw-contract";', 'const DEVICE_ID = "paw-collar-01";')
  .replace('import { ApiError } from "./paw-http";', "class ApiError extends Error { constructor(status,code,message) { super(message); this.status=status; this.code=code; } }");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const store = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
class Statement {
  constructor(db, sql, args = []) { Object.assign(this, { db, sql, args }); }
  bind(...args) { return new Statement(this.db, this.sql, args); }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.args); return { success: true, meta: { changes: Number(r.changes) } }; }
}
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../drizzle/", import.meta.url)).filter(n => n.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
  }
  globalThis.__stepTestDb = {
    prepare(sql) { return new Statement(db, sql); },
    async batch(statements) {
      db.exec("BEGIN");
      try { const r=[]; for (const s of statements) r.push(await s.run()); db.exec("COMMIT"); return r; }
      catch(e) { db.exec("ROLLBACK"); throw e; }
    },
  };
  return db;
}
function frame(overrides={}) {
  return stepBatchSchema.parse({ device_id:"paw-collar-01", session_id:"dog-1",seq:0,start_time_ms:0,sampleRateHz:50,source:"device",
    samples: Array.from({length:250},(_,i) => [0,0,1+0.45*Math.sin(2*Math.PI*2*i/50),0,0,0]), ...overrides });
}
test("step schema enforces six channels, bounded duration and finite samples",()=>{
  assert.equal(frame().samples.length,250);
  assert.throws(()=>frame({sampleRateHz:10}));
  assert.throws(()=>frame({samples:[[0,0,1,0,0,0]]}));
  assert.throws(()=>frame({samples:Array.from({length:25},()=>[0,0,NaN,0,0,0])}));
});
test("same batch retries return the original count without advancing session",async()=>{
  const db=setup();
  const a=await store.acceptStepBatch(frame());
  const b=await store.acceptStepBatch(frame());
  assert.equal((await store.readStepCounter()).lifetimeSteps, a.totalSteps);
  assert.equal(a.duplicate,false);assert.equal(b.duplicate,true);
  assert.equal(a.totalSteps,b.totalSteps);
  assert.equal((await store.readStepCounter()).session.lastSeq,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM paw_step_batches").get().n,1);
  assert.equal(a.activity.modelId, "paw-activity-1");
  assert.equal(b.activity.label, a.activity.label);
  const observations = db.prepare("SELECT body_json FROM paw_inference").all();
  assert.equal(observations.length, 1);
  const observation = JSON.parse(observations[0].body_json);
  assert.equal(observation.label, a.activity.label);
  assert.equal(observation.timingBasis, "server_received");
  assert.equal(Date.parse(observation.windowEndAt) - Date.parse(observation.windowStartAt), 5000);
  await assert.rejects(store.acceptStepBatch(frame({samples:Array.from({length:250},()=>[0,0,1,0,0,0])})),e=>e.code==="step_sequence_conflict");
  db.close();
});
test("lost samples, skipped sequence, rate and source changes cannot silently join a session",async()=>{
  const db=setup();await store.acceptStepBatch(frame());
  await assert.rejects(store.acceptStepBatch(frame({seq:2,start_time_ms:5000})),e=>e.code==="step_sequence_gap");
  await assert.rejects(store.acceptStepBatch(frame({seq:1,start_time_ms:5020})),e=>e.code==="step_time_gap");
  await assert.rejects(store.acceptStepBatch(frame({seq:1,start_time_ms:5000,source:"simulation"})),e=>e.code==="step_session_changed");
  await assert.rejects(store.acceptStepBatch(frame({seq:1,start_time_ms:5000,sampleRateHz:100})),e=>e.code==="step_session_changed");
  const b=await store.acceptStepBatch(frame({seq:1,start_time_ms:5000}));
  assert.equal(b.sampleCount,500);assert.equal(b.durationSeconds,10);assert.equal(b.end_time_ms,10000);
  db.close();
});
test("a new session resets DSP state and a simulation cannot replace device results",async()=>{
  const db=setup();
  assert.equal((await store.readStepCounter()).lifetimeSteps, 0);
  const previous=await store.acceptStepBatch(frame());
  assert.ok(previous.totalSteps>0);
  const demo=await store.acceptStepBatch(frame({session_id:"demo-1",source:"simulation"}));
  assert.equal(demo.sampleCount,250);
  const current=await store.readStepCounter();
  assert.equal(current.latest.source,"device");assert.equal(current.session.id,"dog-1");
  const fresh=await store.acceptStepBatch(frame({session_id:"dog-2",samples:Array.from({length:250},()=>[0,0,1,0,0,0])}));
  assert.equal(fresh.totalSteps,0);
  const restarted=await store.readStepCounter();
  assert.equal(restarted.session.id,"dog-2");
  assert.equal(restarted.lifetimeSteps,previous.totalSteps);
  const next=await store.acceptStepBatch(frame({session_id:"dog-3"}));
  db.exec("DELETE FROM paw_step_batches");
  assert.equal((await store.readStepCounter()).lifetimeSteps,previous.totalSteps+next.totalSteps);
  db.close();
});

test("ICA continues saved DSP1, DSP2 and DSP3 sessions without losing or duplicating steps", async () => {
  for (const version of ["paw-dsp-1", "paw-dsp-2", "paw-dsp-3"]) {
    const db = setup();
    const before = await store.acceptStepBatch(frame());
    db.prepare(`UPDATE paw_step_sessions SET state_json=?,
      result_json=json_set(result_json,'$.algorithmVersion',?)`)
      .run(JSON.stringify({ algorithmVersion: version, totalSteps: before.totalSteps, sampleCount: before.sampleCount }), version);
    const batch = frame({ seq: 1, start_time_ms: 5000 });
    const after = await store.acceptStepBatch(batch);
    assert.equal(after.algorithmVersion, "paw-ica-1");
    assert.ok(after.addedSteps > 0);
    assert.equal(after.sampleCount, 500);
    assert.equal(after.totalSteps, before.totalSteps + after.addedSteps);
    assert.equal((await store.acceptStepBatch(batch)).duplicate, true);
    assert.equal((await store.readStepCounter()).lifetimeSteps, after.totalSteps);
    db.close();
  }
});

test("ESP32 boot totals survive sampling-session gaps and reset on a new ESP32 boot", async()=>{
  const db=setup();
  const a=await store.acceptStepBatch(frame({boot_id:"esp-one"}));
  const b=await store.acceptStepBatch(frame({session_id:"dog-gap",boot_id:"esp-one"}));
  assert.equal(b.bootSteps,a.totalSteps+b.totalSteps);
  assert.equal(b.lifetimeSteps,b.bootSteps);
  const c=await store.acceptStepBatch(frame({session_id:"dog-reboot",boot_id:"esp-two"}));
  assert.equal(c.bootSteps,c.totalSteps);
  assert.equal(c.lifetimeSteps,a.totalSteps+b.totalSteps+c.totalSteps);
  assert.equal(c.boot_id,"esp-two");
  await assert.rejects(store.acceptStepBatch(frame({session_id:"dog-reboot",seq:1,start_time_ms:5000,boot_id:"esp-three"})),e=>e.code==="step_boot_changed");
  const before=await store.readStepCounter();
  await store.acceptStepBatch(frame({session_id:"replay",boot_id:"esp-demo",source:"replay"}));
  await store.acceptStepBatch(frame({session_id:"simulation",boot_id:"esp-demo",source:"simulation"}));
  const after=await store.readStepCounter();
  assert.equal(after.lifetimeSteps,before.lifetimeSteps);
  assert.equal(after.weekSteps,before.weekSteps);
  assert.equal(after.bootId,"esp-two");
  db.close();
});

test("durable timed logs and rollups survive retry-record pruning without counting duplicates", async()=>{
  const db=setup();
  const request=frame({boot_id:"esp-one"});
  const a=await store.acceptStepBatch(request);
  await store.acceptStepBatch(request);
  const before=await store.readStepCounter();
  assert.equal(before.history.length,1);
  assert.equal(before.history[0].addedSteps,a.addedSteps);
  assert.ok(Number.isFinite(Date.parse(before.history[0].receivedAt)));
  assert.equal(before.weekSteps,a.addedSteps);
  db.exec("DELETE FROM paw_step_batches");
  const after=await store.readStepCounter();
  assert.equal(after.lifetimeSteps,before.lifetimeSteps);
  assert.equal(after.todaySteps,before.todaySteps);
  assert.equal(after.weekSteps,before.weekSteps);
  assert.deepEqual(after.history,before.history);
  assert.equal(after.untimedSteps,0);
  db.close();
});

test("today and Monday-based week exclude the preceding local day and week",async()=>{
  const db=setup();
  const batch=await store.acceptStepBatch(frame({boot_id:"esp-one"}));
  const n=batch.addedSteps;
  db.exec("DELETE FROM paw_step_ledger");
  const insert=db.prepare("INSERT INTO paw_step_ledger VALUES(?,?,?,?,?,?,?,?)");
  // Sunday/Monday in New York: UTC dates alone cannot define the week.
  insert.run("paw-collar-01","old-week",0,"device","esp-one",3,3,"2026-11-16T04:59:59.999Z");
  insert.run("paw-collar-01","monday",0,"device","esp-one",5,5,"2026-11-16T05:00:00.000Z");
  insert.run("paw-collar-01","today",0,"device","esp-one",n,n,"2026-11-20T05:00:00.000Z");
  insert.run("paw-collar-01","test",0,"simulation","esp-one",100,100,"2026-11-20T12:00:00.000Z");
  const result=await store.readStepCounter(new Date("2026-11-20T15:00:00Z"));
  assert.equal(result.todaySteps,n);
  assert.equal(result.weekSteps,5+n);
  assert.equal(result.periods.week.startDate,"2026-11-16");
  db.close();
});

test("legacy retained batches are imported once without inventing missing timestamps",async()=>{
  const db=setup();
  const old=await store.acceptStepBatch(frame({session_id:"avr-00000001-1234567890abcdef-1"}));
  db.exec("DELETE FROM paw_step_ledger; DELETE FROM paw_step_ledger_imports");
  const imported=await store.readStepCounter();
  assert.equal(imported.lifetimeSteps,old.totalSteps);
  assert.equal(imported.history.length,1);
  assert.equal(imported.history[0].bootId,"esp-1234567890abcdef");
  assert.equal(imported.bootSteps,old.totalSteps);
  assert.equal((await store.readStepCounter()).history.length,1);
  db.exec("DELETE FROM paw_step_ledger; DELETE FROM paw_step_batches; DELETE FROM paw_step_ledger_imports");
  const missing=await store.readStepCounter();
  assert.equal(missing.lifetimeSteps,old.totalSteps);
  assert.equal(missing.todaySteps,0);
  assert.equal(missing.weekSteps,0);
  assert.equal(missing.untimedSteps,old.totalSteps);
  assert.equal(missing.history.length,0);
  db.close();
});

test("front-end step history groups positive updates into dated hours without zero rows",async()=>{
  const db=setup();
  await store.readStepCounter();
  const insert=db.prepare("INSERT INTO paw_step_ledger VALUES(?,?,?,?,?,?,?,?)");
  insert.run("paw-collar-01","one",0,"device","esp-one",2,2,"2026-11-20T14:01:00.000Z");
  insert.run("paw-collar-01","one",1,"device","esp-one",3,5,"2026-11-20T14:59:00.000Z");
  insert.run("paw-collar-01","one",2,"device","esp-one",0,5,"2026-11-20T15:01:00.000Z");
  insert.run("paw-collar-01","two",0,"device","esp-two",4,4,"2026-11-20T16:30:00.000Z");
  insert.run("paw-collar-01","test",0,"simulation","esp-two",100,100,"2026-11-20T16:30:00.000Z");
  assert.deepEqual((await store.readStepCounter()).hourlyHistory,[
    {hourAt:"2026-11-20T16:00:00.000Z",steps:4}, {hourAt:"2026-11-20T14:00:00.000Z",steps:5},
  ]);
  db.close();
});
