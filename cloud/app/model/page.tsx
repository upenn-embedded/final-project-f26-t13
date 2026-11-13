"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import styles from "./model.module.css";

type Prediction = {
  label: string;
  confidence: number;
  probabilities: { label: string; probability: number }[];
  source: "device" | "replay" | "simulation";
  processingMs: number | null;
  metadataMode: string;
  created_at: string;
};

type ModelResponse = {
  status: string;
  runtime: string;
  model: {
    name: string;
    parameterCount: number;
    weightsBytes: number;
    labels: string[];
    upstream: string;
    metadataMapping: { breeds: string[] };
  };
  latestInference: Prediction | null;
};

type Access = { canManage: boolean; signedIn: boolean; signInPath: string };

type ProfileForm = { weightKg: string; ageMonths: string; breed: string; gender: string; neuteringStatus: string };
const EMPTY_PROFILE: ProfileForm = { weightKg: "", ageMonths: "", breed: "", gender: "", neuteringStatus: "" };
const CHANNELS = ["ax", "ay", "az", "gx", "gy", "gz"];

function validateSamples(value: unknown): number[][] {
  if (!Array.isArray(value) || value.length !== 100) throw new Error("Use exactly 100 chronological samples. Each row must contain ax, ay, az, gx, gy, gz.");
  return value.map((row, index) => {
    if (!Array.isArray(row) || row.length !== 6 || row.some(n => typeof n !== "number" || !Number.isFinite(n))) {
      throw new Error(`Sample ${index + 1} must contain six finite numbers.`);
    }
    if (row.slice(0, 3).some(n => Math.abs(n) > 64) || row.slice(3).some(n => Math.abs(n) > 10000)) {
      throw new Error(`Sample ${index + 1} exceeds the accepted sensor ranges. Check acceleration in g and angular velocity in degrees/second.`);
    }
    return row as number[];
  });
}

function parseTrace(text: string, fileName: string): number[][] {
  const trimmed = text.trim().replace(/^\uFEFF/, "");
  if (!trimmed) throw new Error("The selected file is empty.");
  if (fileName.toLowerCase().endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return validateSamples(parsed);
    if (parsed && typeof parsed === "object" && "samples" in parsed) {
      if ("sampleRateHz" in parsed && parsed.sampleRateHz !== 100) throw new Error("This trace declares a sampling rate other than 100 Hz. Resample it explicitly before uploading.");
      return validateSamples(parsed.samples);
    }
    throw new Error("JSON must be a 100 × 6 array, or an object containing samples and optional sampleRateHz: 100.");
  }
  const rows = trimmed.split(/\r?\n/).filter(line => line.trim()).map(line => line.split(",").map(cell => cell.trim().replace(/^"|"$/g, "")));
  const header = rows[0].map(cell => cell.toLowerCase());
  const hasHeader = CHANNELS.every(channel => header.includes(channel));
  const indices = hasHeader ? CHANNELS.map(channel => header.indexOf(channel)) : null;
  const data = hasHeader ? rows.slice(1) : rows;
  return validateSamples(data.map((row, index) => {
    if (!indices && row.length !== 6 && row.length !== 7) throw new Error(`CSV row ${index + 1} needs six sensor columns, with an optional first timestamp column.`);
    const selected = indices ? indices.map(i => row[i]) : row.slice(row.length === 7 ? 1 : 0);
    if (selected.some(cell => cell === undefined || cell === "")) throw new Error(`CSV row ${index + 1} contains an empty sensor value.`);
    return selected.map(Number);
  }));
}

function syntheticReference(): number[][] {
  return Array.from({ length: 100 }, (_, t) => [
    0.12 * Math.sin(t * 0.17), -0.2 + 0.08 * Math.cos(t * 0.11),
    -0.94 + 0.1 * Math.sin(t * 0.21), 9 * Math.sin(t * 0.17),
    14 * Math.cos(t * 0.13), 7 * Math.sin(t * 0.09),
  ]);
}

export default function ModelLabPage() {
  const [access, setAccess] = useState<Access>({ canManage: false, signedIn: false, signInPath: "/signin-with-chatgpt?return_to=%2Fmodel" });
  const [info, setInfo] = useState<ModelResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<ProfileForm>(EMPTY_PROFILE);
  const [samples, setSamples] = useState<number[][] | null>(null);
  const [fileName, setFileName] = useState("");
  const [confirmedFormat, setConfirmedFormat] = useState(false);
  const [result, setResult] = useState<Prediction | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/access", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(value => { if (value && typeof value === "object") setAccess({ ...(value as Access), signInPath: "/signin-with-chatgpt?return_to=%2Fmodel" }); })
      .catch(() => {});
    fetch("/api/v1/model", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Model information could not be loaded (${response.status}).`);
        return response.json() as Promise<ModelResponse>;
      })
      .then((data: ModelResponse) => { setInfo(data); setResult(data.latestInference || null); })
      .catch(cause => { if (cause.name !== "AbortError") setLoadError(cause.message || "Model information could not be loaded."); });
    return () => controller.abort();
  }, []);

  function updateProfile(field: keyof ProfileForm, value: string) {
    setProfile(current => ({ ...current, [field]: value }));
  }

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(""); setSamples(null); setFileName(""); setConfirmedFormat(false);
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("Choose a trace smaller than 1 MB. Only 100 samples are needed.");
      const parsed = parseTrace(await file.text(), file.name);
      setSamples(parsed); setFileName(file.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The trace could not be read.");
    }
  }

  async function infer(payload: Record<string, unknown>) {
    if (!access.canManage) { setError("Only the owner can run cloud inference. Sign in with the owner account."); return; }
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/v1/inference", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: "paw-collar-01", sampleRateHz: 100, ...payload }),
      });
      const data = await response.json() as Prediction & { message?: string; error?: string | { message?: string } };
      if (!response.ok) throw new Error(data.message || (typeof data.error === "object" ? data.error?.message : data.error) || "Inference failed. Check the trace and dog profile.");
      setResult(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The server could not run inference.");
    } finally { setBusy(false); }
  }

  function submitReplay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!samples || !confirmedFormat) { setError("Choose a valid trace and confirm its units and 100 Hz sample rate."); return; }
    const weightKg = Number(profile.weightKg), ageMonths = Number(profile.ageMonths);
    if (!profile.weightKg || !Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 120) { setError("Enter a weight greater than zero and at most 120 kg."); return; }
    if (profile.ageMonths === "" || !Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths > 360) { setError("Enter an age between 0 and 360 months."); return; }
    if (!info?.model.metadataMapping.breeds.includes(profile.breed) || !profile.gender || profile.neuteringStatus === "") { setError("Complete the dog profile using the supported breed list."); return; }
    void infer({ source: "replay", samples, dogProfile: { weightKg, ageMonths, breed: profile.breed, gender: Number(profile.gender), neuteringStatus: Number(profile.neuteringStatus) } });
  }

  const topScores = result ? [...result.probabilities].sort((a, b) => b.probability - a.probability).slice(0, 5) : [];

  return (
    <main className={styles.shell}>
      <div className={styles.wrap}>
        <header className={styles.header}>
          <a className={styles.back} href="/">← Paw Pulse dashboard</a>
          <span className={styles.badge}>AUXILIARY BEHAVIOR MODEL</span>
        </header>

        <section className={styles.intro}>
          <div className={styles.eyebrow}>IMU RECORDING ANALYSIS</div>
          <h1>Behavior classification</h1>
          <p>Classify a 100 Hz IMU recording into behavior labels. A separate step counter calculates steps.</p>
          <div className={styles.chips}><span>6-axis IMU</span><span>100 Hz</span><span>100 samples · 1 second</span><span>17 behavior classes</span></div>
        </section>

        {!access.canManage && <div className={styles.limit} role="note">Public model details are available to everyone. Only the owner can run cloud inference. <a href={access.signInPath} target="_top">Owner sign in →</a></div>}
        {loadError && <div className={styles.error} role="alert">{loadError} <button type="button" onClick={() => window.location.reload()}>Reload</button></div>}
        {error && <div className={styles.error} role="alert">{error}</div>}

        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="trace-title">
            <div className={styles.sectionTop}><span className={styles.number}>01</span><span className={styles.eyebrow}>YOUR RECORDING</span></div>
            <h2 id="trace-title">Upload IMU recording</h2>
            <p className={styles.muted}>Use exactly 100 consecutive samples. Acceleration is in g with gravity retained; angular velocity is in degrees/second.</p>
            <form onSubmit={submitReplay}>
              <label className={styles.fileBox}>
                <span className={styles.fileIcon} aria-hidden="true">↥</span>
                <strong>{fileName || "Choose a JSON or CSV file"}</strong>
                <span>{samples ? "100 samples · six channels · ready to review" : "JSON: 100 × 6 array · CSV: ax,ay,az,gx,gy,gz"}</span>
                <input aria-label="Upload IMU trace" type="file" accept=".json,.csv,application/json,text/csv" onChange={selectFile} disabled={busy} />
              </label>
              <p className={styles.tiny}>An optional CSV timestamp column is ignored. This page does not resample recordings or repair missing samples.</p>

              <div className={styles.formTitle}>Dog profile</div>
              <p className={styles.tiny}>The released model also uses a dog profile. Choose the actual dog’s information; no profile is filled in automatically.</p>
              <div className={styles.fields}>
                <label>Weight <span>kg</span><input type="number" min="0.1" max="120" step="0.1" required value={profile.weightKg} onChange={e => updateProfile("weightKg", e.target.value)} placeholder="e.g. 20" /></label>
                <label>Age <span>months</span><input type="number" min="0" max="360" step="1" required value={profile.ageMonths} onChange={e => updateProfile("ageMonths", e.target.value)} placeholder="e.g. 36" /></label>
                <label className={styles.full}>Breed<select required value={profile.breed} onChange={e => updateProfile("breed", e.target.value)}><option value="">Choose a supported breed</option>{info?.model.metadataMapping.breeds.map(breed => <option key={breed} value={breed}>{breed}</option>)}</select></label>
                <label>Sex<select required value={profile.gender} onChange={e => updateProfile("gender", e.target.value)}><option value="">Choose</option><option value="1">Male</option><option value="2">Female</option></select></label>
                <label>Neutered<select required value={profile.neuteringStatus} onChange={e => updateProfile("neuteringStatus", e.target.value)}><option value="">Choose</option><option value="0">No</option><option value="1">Yes</option></select></label>
              </div>
              <label className={styles.check}><input type="checkbox" checked={confirmedFormat} onChange={e => setConfirmedFormat(e.target.checked)} /><span>I confirm this trace is sampled at 100 Hz, uses the units above, and follows the model’s collar-axis convention.</span></label>
              <button className={styles.primary} type="submit" disabled={busy || !access.canManage || !info || !samples || !confirmedFormat}>{busy ? "Running model…" : "Classify uploaded recording"}<span aria-hidden="true">↗</span></button>
            </form>
          </section>

          <div className={styles.stack}>
            <section className={`${styles.card} ${styles.resultCard}`} aria-labelledby="result-title">
              <div className={styles.sectionTop}><span className={styles.number}>02</span><span className={styles.eyebrow}>MODEL OUTPUT</span>{result && <span className={`${styles.source} ${result.source === "simulation" ? styles.simulation : ""}`}>{result.source}</span>}</div>
              <h2 id="result-title">{result ? result.label : "Waiting for a recording"}</h2>
              {result ? <>
                <div className={styles.score}>{(result.confidence * 100).toFixed(1)}<span>% model score</span></div>
                <p className={styles.tiny}>This softmax score is not a calibrated probability of correctness.</p>
                <div className={styles.bars}>{topScores.map(item => <div key={item.label}><div className={styles.barLabel}><span>{item.label}</span><span>{(item.probability * 100).toFixed(1)}%</span></div><progress max="1" value={item.probability} aria-label={`${item.label} model score`} /></div>)}</div>
                <div className={styles.resultMeta}><span>{result.processingMs !== null && result.processingMs > 0 ? `${result.processingMs.toFixed(2)} ms inference` : "Inference timing unavailable"}</span><span>{result.created_at ? new Date(result.created_at).toLocaleTimeString() : ""}</span></div>
                {result.source === "simulation" && <p className={styles.syntheticNotice}>Synthetic input · reference mean metadata. This is a runtime check, not a measurement from a dog.</p>}
              </> : <div className={styles.empty}><span aria-hidden="true">⌁</span><p>A behavior label and its top model scores will appear here after you run inference.</p></div>}
              <div className={styles.limit}>Experimental behavior classification only. No step count is produced, and this model has not been validated on your collar or on new dogs.</div>
            </section>

            <section className={`${styles.card} ${styles.referenceCard}`} aria-labelledby="reference-title">
              <span className={styles.eyebrow}>MODEL RUNTIME TEST</span>
              <h2 id="reference-title">Synthetic input test</h2>
              <p className={styles.muted}>Generate a deterministic one-second signal and run the released weights with explicitly selected reference mean metadata.</p>
              <button className={styles.secondary} type="button" disabled={busy || !access.canManage || !info} onClick={() => void infer({ source: "simulation", samples: syntheticReference(), referenceMeanMetadata: true })}>{busy ? "Running model…" : "Run synthetic reference check"}<span aria-hidden="true">→</span></button>
              <p className={styles.tiny}>Runs only when you click. The saved result is labeled simulation.</p>
            </section>
          </div>
        </div>

        <footer className={styles.footer}>
          <div><strong>{info?.model.name || "Experimental CNN + LSTM"}</strong><p>{info ? `${info.model.parameterCount.toLocaleString()} parameters · ${(info.model.weightsBytes / 1024).toFixed(0)} KiB inference weights` : "Loading model metadata…"}</p></div>
          <div className={styles.footerNote}>Numerical export checked against NumPy. Dog-profile encoding reconstructed from source training data. Field accuracy remains unverified. <a href={info?.model.upstream || "https://github.com/olayinkags/Dog-Movement-Recognition"} target="_blank" rel="noreferrer">Model provenance ↗</a></div>
        </footer>
      </div>
    </main>
  );
}
