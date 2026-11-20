"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Activity, ArrowLeft, ArrowRight, ArrowUpRight, Check, Clock3, FileUp, PawPrint, Radio, ShieldCheck } from "lucide-react";

type Snapshot = {
  session_id: string; seq: number; source: "device" | "replay" | "simulation";
  totalSteps: number; addedSteps: number; cadenceSpm: number | null;
  status: "warming_up" | "counting" | "no_periodic_gait" | "motion_rejected";
  reasons: string[]; algorithmVersion: string; experimental: true; created_at: string;
};
type StepCounter = { lifetimeSteps: number; latest: Snapshot | null };
type Access = { canManage: boolean; signedIn: boolean; signInPath: string };
type Trace = { samples: number[][]; timestampsMs: number[] | null; declaredHz: number | null };
const CHANNELS = ["ax", "ay", "az", "gx", "gy", "gz"];
const STATUS = { warming_up: "Confirming a walking pattern", counting: "Periodic gait detected", no_periodic_gait: "No periodic gait detected", motion_rejected: "Motion excluded from count" };

function validateSamples(value: unknown): number[][] {
  if (!Array.isArray(value) || value.length < 13 || value.length > 60000) throw new Error("Choose a recording with 13–60,000 chronological samples.");
  return value.map((row, index) => {
    if (!Array.isArray(row) || row.length !== 6 || row.some(n => typeof n !== "number" || !Number.isFinite(n))) throw new Error(`Sample ${index + 1} must contain six finite numbers.`);
    if (row.slice(0, 3).some(n => Math.abs(n) > 64) || row.slice(3).some(n => Math.abs(n) > 10000)) throw new Error(`Sample ${index + 1} exceeds accepted sensor ranges. Check acceleration in g and gyroscope in degrees/second.`);
    return row as number[];
  });
}

function parseTrace(text: string, name: string): Trace {
  const trimmed = text.trim().replace(/^\uFEFF/, "");
  if (!trimmed) throw new Error("The selected file is empty.");
  if (name.toLowerCase().endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const value = JSON.parse(trimmed);
    if (Array.isArray(value)) return { samples: validateSamples(value), timestampsMs: null, declaredHz: null };
    if (!value || typeof value !== "object" || !Array.isArray(value.samples)) throw new Error("JSON needs a six-column samples array, with optional sampleRateHz.");
    if (value.sampleRateHz !== undefined && (!Number.isInteger(value.sampleRateHz) || value.sampleRateHz < 25 || value.sampleRateHz > 200)) throw new Error("The declared sampleRateHz must be an integer from 25 to 200.");
    return { samples: validateSamples(value.samples), timestampsMs: null, declaredHz: value.sampleRateHz ?? null };
  }
  const rows = trimmed.split(/\r?\n/).filter(line => line.trim()).map(line => line.split(",").map(cell => cell.trim().replace(/^"|"$/g, "")));
  const header = rows[0].map(cell => cell.toLowerCase());
  const hasHeader = CHANNELS.every(channel => header.includes(channel));
  const indices = hasHeader ? CHANNELS.map(channel => header.indexOf(channel)) : null;
  const timestampIndex = hasHeader ? header.findIndex(cell => ["timestamp_ms", "time_ms", "t_ms"].includes(cell)) : -1;
  const data = hasHeader ? rows.slice(1) : rows;
  const samples = validateSamples(data.map((row, index) => {
    if (!indices && row.length !== 6) throw new Error(`CSV row ${index + 1} needs six sensor columns. Add ax,ay,az,gx,gy,gz headers if you have additional columns.`);
    const selected = indices ? indices.map(i => row[i]) : row;
    if (selected.some(cell => cell === undefined || cell === "")) throw new Error(`CSV row ${index + 1} has an empty sensor value.`);
    return selected.map(Number);
  }));
  const timestampsMs = timestampIndex < 0 ? null : data.map((row, index) => {
    if (row[timestampIndex] === undefined || row[timestampIndex] === "" || !Number.isFinite(Number(row[timestampIndex]))) throw new Error(`CSV row ${index + 1} has an invalid millisecond timestamp.`);
    return Number(row[timestampIndex]);
  });
  return { samples, timestampsMs, declaredHz: null };
}

function downloadTemplate() {
  const header = "timestamp_ms,ax,ay,az,gx,gy,gz";
  const rows = Array.from({ length: 1000 }, (_, i) => {
    const phase = 2 * Math.PI * 3 * i / 50;
    return [i * 20, .04 * Math.sin(phase), 0, 1 + .2 * Math.sin(phase), 4 * Math.sin(phase), 3 * Math.cos(phase), 0].map(n => Number(n.toFixed(6))).join(",");
  });
  const url = URL.createObjectURL(new Blob([[header, ...rows].join("\r\n")], { type: "text/csv" }));
  const link = document.createElement("a"); link.href = url; link.download = "synthetic-50hz-format-example.csv"; link.click(); URL.revokeObjectURL(url);
}

export default function StepLabPage() {
  const [access, setAccess] = useState<Access>({ canManage: false, signedIn: false, signInPath: "/signin-with-chatgpt?return_to=%2Fsteps" });
  const [liveCounter, setLiveCounter] = useState<StepCounter | null>(null);
  const [replayResult, setReplayResult] = useState<Snapshot | null>(null);
  const result = replayResult ?? liveCounter?.latest ?? null;
  const [trace, setTrace] = useState<Trace | null>(null);
  const [fileName, setFileName] = useState("");
  const [rate, setRate] = useState(50);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [batches, setBatches] = useState<Snapshot[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/access", { cache: "no-store", signal: controller.signal }).then(r => r.ok ? r.json() : null).then(value => { if (value) setAccess({ ...(value as Access), signInPath: "/signin-with-chatgpt?return_to=%2Fsteps" }); }).catch(() => {});
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch("/api/v1/steps", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`Step counter status could not be loaded (${response.status}).`);
        const counter: StepCounter = await response.json();
        setLiveCounter(counter);
        setLoadError("");
      } catch (cause) {
        if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Step counter status could not be loaded.");
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(""); setTrace(null); setFileName(""); setConfirmed(false);
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("Choose a recording smaller than 5 MB.");
      const value = parseTrace(await file.text(), file.name);
      setTrace(value); setFileName(file.name); if (value.declaredHz !== null) setRate(value.declaredHz);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The recording could not be read."); }
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!access.canManage) { setError("Only the owner can run or save a cloud analysis."); return; }
    if (!trace || !confirmed) { setError("Choose a recording and confirm its sampling and units."); return; }
    if (!Number.isInteger(rate) || rate < 25 || rate > 200) { setError("Use an integer sample rate from 25 to 200 Hz."); return; }
    if (trace.declaredHz !== null && rate !== trace.declaredHz) { setError("The selected sample rate differs from the JSON recording. Correct the recording metadata or selection."); return; }
    if (trace.samples.length < Math.ceil(rate * .5)) { setError("At least 0.5 seconds of data is required. Use 20–30 seconds to assess continuous gait."); return; }
    if (trace.timestampsMs?.some((time, i, times) => i > 0 && Math.abs(time - times[i - 1] - 1000 / rate) > 1000 / rate * .2)) { setError("Timestamps contain a gap, reordering, or a sample-rate mismatch. Split or repair the recording explicitly before analysis."); return; }
    setBusy(true); setError(""); setProgress(0); setBatches([]);
    const session_id = `replay-${crypto.randomUUID()}`;
    const count = trace.samples.length;
    let offset = 0, seq = 0;
    try {
      while (offset < count) {
        let end = Math.min(count, offset + rate * 5);
        if (count - end > 0 && count - end < Math.ceil(rate * .5)) end = count;
        const response = await fetch("/api/v1/steps", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ device_id: "paw-collar-01", session_id, seq, start_time_ms: offset * 1000 / rate, sampleRateHz: rate, samples: trace.samples.slice(offset, end), source: "replay" }),
        });
        const value = await response.json() as Snapshot & { message?: string; error?: string | { message?: string } };
        if (!response.ok) throw new Error(value.message || (typeof value.error === "object" ? value.error.message : value.error) || `Analysis failed (${response.status}).`);
        setReplayResult(value); setBatches(previous => [...previous, value]); offset = end; seq++; setProgress(Math.round(offset / count * 100));
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The recording could not be analyzed. Partial results are retained under this replay session."); }
    finally { setBusy(false); }
  }

  const duration = trace ? trace.samples.length / rate : 0;
  return <main className="step-lab-shell"><div className="step-lab-wrap">
    <header className="step-lab-header"><a href="/"><ArrowLeft size={15}/>Paw Pulse dashboard</a><span><PawPrint size={14}/>STEP ANALYSIS</span></header>
    <section className="step-lab-intro"><div className="eyebrow">RAW IMU RECORDING</div><h1>IMU step counting</h1><p>Upload an IMU recording to calculate session steps and cadence. Results include counting status and rejected-motion checks.</p><div className="step-lab-chips"><span>6-axis collar IMU</span><span>50 Hz recommended</span><span>State retained across batches</span></div></section>
    <section className="step-lab-card" aria-labelledby="saved-steps-title">
      <h2 id="saved-steps-title">Saved collar steps</h2>
      <div className="step-result-value">{liveCounter?.lifetimeSteps.toLocaleString() ?? "—"}<span>estimated total steps</span></div>
      <p className="step-lab-muted">Total across device sessions. Each recording below has its own count.</p>
    </section>
    {!access.canManage&&<div className="step-lab-notice"><ShieldCheck size={18}/><span>Everyone can view saved results. Cloud analysis is restricted to the owner.</span><a href={access.signInPath} target="_top">Owner sign in<ArrowUpRight size={13}/></a></div>}
    {(error||loadError)&&<div className="step-lab-error" role="alert">{error||loadError}</div>}
    <div className="step-lab-grid"><section className="step-lab-card"><div className="step-lab-section"><span>01</span><div className="eyebrow">YOUR RECORDING</div></div><h2>Upload IMU recording</h2><p className="step-lab-muted">Use consecutive samples with acceleration in <strong>g</strong>, gravity retained, and gyroscope in <strong>degrees/second</strong>. A 20–30 second recording is a useful starting point.</p>
      <form onSubmit={analyze}><label className="step-file-box"><FileUp size={29}/><strong>{fileName||"Choose a CSV or JSON recording"}</strong><span>{trace?`${trace.samples.length.toLocaleString()} samples · ${duration.toFixed(1)} seconds at ${rate} Hz`:"CSV: ax,ay,az,gx,gy,gz · JSON: samples array"}</span><input type="file" accept=".csv,.json,text/csv,application/json" aria-label="Choose step-counting IMU recording" onChange={selectFile} disabled={busy}/></label><div className="step-lab-rate"><label>Recorded sampling rate<input type="number" min="25" max="200" step="1" required value={rate} onChange={event=>{setRate(Number(event.target.value));setConfirmed(false);}} disabled={busy} aria-label="Recorded sample rate in Hz"/></label><div><Clock3 size={17}/><span>One session per upload<br/>Replays keep a separate count</span></div></div><p className="step-lab-tiny">Optional CSV <code>timestamp_ms</code>, <code>time_ms</code> or <code>t_ms</code> is checked for gaps. Other timestamp columns are ignored. No automatic resampling is applied.</p><label className="step-lab-check"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)} disabled={busy}/><span>I confirm the sample rate and units, and that these samples are consecutive with no missing intervals.</span></label><button type="submit" className="step-lab-primary" disabled={busy||!access.canManage||!trace||!confirmed}>{busy?`Analyzing recording · ${progress}%`:"Analyze recording"}<ArrowUpRight size={17}/></button>{busy&&<progress className="step-lab-progress" max="100" value={progress} aria-label="Recording analysis progress"/>}</form><button type="button" className="step-template" onClick={downloadTemplate}>Download a synthetic CSV format example<ArrowRight size={14}/></button><p className="step-lab-tiny">The example is a generated waveform for checking file format. It is not a dog recording or an accuracy benchmark.</p>
    </section><div className="step-lab-stack"><section className="step-lab-card step-result-card"><div className="step-lab-section"><span>02</span><div className="eyebrow">COUNTER OUTPUT</div>{result&&<span className={`step-result-source ${result.source!=="device"?"test":""}`}>{result.source}</span>}</div><h2>{result?STATUS[result.status]:"No step analysis result"}</h2><div className="step-result-value">{result?result.totalSteps.toLocaleString():"—"}<span>estimated session steps</span></div><div className="step-result-stats"><div><span>Cadence</span><strong>{result?.cadenceSpm!=null?Math.round(result.cadenceSpm):"—"}<small>steps / min</small></strong></div><div><span>Latest batch</span><strong>{result?`+${result.addedSteps}`:"—"}<small>confirmed steps</small></strong></div></div>{result?.reasons?.length?<div className="step-result-reasons"><Radio size={16}/><div>{result.reasons.map(reason=><p key={reason}>{reason.replaceAll("_"," ")}</p>)}</div></div>:<p className="step-lab-muted">Motion gates and counting status appear after analysis. A zero count may mean no confirmed gait, rather than no movement.</p>}{result&&<div className="step-result-meta"><span>{result.created_at?new Date(result.created_at).toLocaleTimeString():""}</span><span>Batch #{result.seq}</span></div>}{result?.source!=="device"&&result&&<div className="step-result-test-note">{result.source==="replay"?"Recorded replay":"Synthetic simulation"} · separate from live collar steps.</div>}<div className="step-lab-limit"><ShieldCheck size={16}/><p>Experimental estimate. Target: one footfall by either front leg, not the sum of all four paws. Match against synchronized dog video to calibrate the count and reject non-walking motion.</p></div></section>
    <section className="step-lab-card step-method-card"><div className="eyebrow">HOW A COUNT IS CONFIRMED</div><h2>Step-counting method</h2><ol><li><span><Check size={13}/></span><div><strong>Signal filtering</strong><p>Estimate gravity and smooth dynamic acceleration.</p></div></li><li><span><Check size={13}/></span><div><strong>Gait confirmation</strong><p>Adapt thresholds and confirm a sequence before counting.</p></div></li><li><span><Check size={13}/></span><div><strong>Motion rejection</strong><p>Reject some isolated or rapid rotational motion; field validation is still needed.</p></div></li></ol></section></div></div>
    {batches.length>0&&<section className="step-lab-card step-batch-card"><div className="step-lab-section"><Activity size={17}/><div className="eyebrow">THIS RECORDING / BATCH HISTORY</div></div><div className="step-batch-scroll"><table><thead><tr><th>Batch</th><th>Added</th><th>Session total</th><th>Cadence</th><th>State</th></tr></thead><tbody>{batches.map(batch=><tr key={`${batch.session_id}-${batch.seq}`}><td>#{batch.seq}</td><td>+{batch.addedSteps}</td><td>{batch.totalSteps}</td><td>{batch.cadenceSpm==null?"—":`${Math.round(batch.cadenceSpm)} / min`}</td><td>{STATUS[batch.status]}</td></tr>)}</tbody></table></div></section>}
    <footer className="step-lab-footer"><span><PawPrint size={14}/>Paw Pulse · ESE 5190 Team 13</span><span>Behavior classification remains available in the <a href="/model">behavior analysis page<ArrowUpRight size={12}/></a>.</span></footer>
  </div></main>;
}
