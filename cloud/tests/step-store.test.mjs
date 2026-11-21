import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { stepBatchSchema } from "../lib/step-contract.ts";

let source = readFileSync(new URL("../lib/step-store.ts", import.meta.url), "utf8")
  .replace('import { env } from "cloudflare:workers";', "const env = { get DB() { return globalThis.__stepTestDb; } };")
  .replace('from "./steps/step-runtime.mjs"', `from ${JSON.stringify(new URL("../lib/steps/step-runtime.mjs", import.meta.url).href)}`)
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
    samples: Array.from({length:250},(_,i) => [0,0,1+0.25*Math.sin(2*Math.PI*2*i/50),0,0,0]), ...overrides });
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

test("restored gait rules continue a v2 session without losing or duplicating steps",async()=>{
  const db=setup();
  const before=await store.acceptStepBatch(frame());
  db.exec(`UPDATE paw_step_sessions SET
    state_json=json_set(state_json,'$.algorithmVersion','paw-dsp-2'),
    result_json=json_set(result_json,'$.algorithmVersion','paw-dsp-2')`);
  const batch=frame({seq:1,start_time_ms:5000});
  const after=await store.acceptStepBatch(batch);
  assert.equal(after.algorithmVersion,"paw-dsp-1");
  assert.ok(after.addedSteps>0);
  assert.equal(after.sampleCount,500);
  assert.equal(after.totalSteps,before.totalSteps+after.addedSteps);
  assert.equal((await store.acceptStepBatch(batch)).duplicate,true);
  assert.equal((await store.readStepCounter()).lifetimeSteps,after.totalSteps);
  db.close();
});
