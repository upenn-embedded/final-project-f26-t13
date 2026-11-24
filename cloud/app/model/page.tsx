"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import SiteFooter from "../site-footer";
import type { ActivityResult } from "../../lib/activity/activity-runtime.mjs";
import styles from "./model.module.css";

type Observation = ActivityResult & { source: string };
type ModelResponse = {
  model: { name: string; labels: string[]; input: { shape: [number, number]; sampleRateHz: number } };
  latestInference: Observation | null;
};

export default function ModelPage() {
  const [info, setInfo] = useState<ModelResponse | null>(null);
  const [result, setResult] = useState<Observation | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store", signal: controller.signal } as const;
    fetch("/api/v1/model", options)
      .then(response => { if (!response.ok) throw new Error("Activity information is unavailable."); return response.json(); })
      .then(data => setInfo(data as ModelResponse))
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    fetch("/api/v1/access", options)
      .then(response => response.ok ? response.json() : null)
      .then(access => setCanManage((access as { canManage?: boolean } | null)?.canManage === true))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function replay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !info || !canManage || busy) return;
    setBusy(true);
    setError("");
    try {
      if (file.size > 1024 * 1024) throw new Error("Choose a trace smaller than 1 MB.");
      const text = (await file.text()).trim();
      const isCsv = file.name.toLowerCase().endsWith(".csv");
      const rows: unknown = isCsv
        ? text.replace(/^ax,\s*ay,\s*az,\s*gx,\s*gy,\s*gz\r?\n/i, "").split(/\r?\n/).map(line =>
          line.split(",").map(value => value.trim() ? Number(value) : NaN))
        : JSON.parse(text);
      const [sampleCount, channels] = info.model.input.shape;
      if (!Array.isArray(rows) || rows.length !== sampleCount || rows.some(row =>
        !Array.isArray(row) || row.length !== channels || row.some(value => !Number.isFinite(value)))) {
        throw new Error(`Use exactly ${sampleCount} rows of six finite values.`);
      }
      const response = await fetch("/api/v1/inference", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: "paw-collar-01", source: "replay", sampleRateHz: info.model.input.sampleRateHz, samples: rows }),
      });
      if (!response.ok) throw new Error("Replay was rejected. Check the sample ranges and owner access.");
      setResult(await response.json());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to replay this trace.");
    } finally {
      setBusy(false);
    }
  }

  const observation = result ?? info?.latestInference;
  return <main className={styles.shell}>
    <header className={styles.header}><a href="/">PawPulse overview</a></header>
    <section className={styles.intro}>
      <h1>Activity classification</h1>
      <p>The collar’s IMU estimates motion intensity and step-like movement in four-second windows.</p>
    </section>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.grid}>
      <section className={styles.card}>
        <h2>Replay an IMU window</h2>
        <p>Use a 50 Hz JSON array or CSV with 200 rows of ax, ay, az in g and gx, gy, gz in degrees per second.</p>
        {canManage ? <form onSubmit={replay}>
          <label className={styles.fileBox}>IMU trace<input type="file" accept=".json,.csv,application/json,text/csv"
            onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
          <button className={styles.primary} disabled={!file || !info || busy}>{busy ? "Analyzing…" : "Analyze trace"}</button>
        </form> : <a href="/signin-with-chatgpt?return_to=%2Fmodel">Sign in to replay a trace</a>}
      </section>
      <section className={`${styles.card} ${styles.resultCard}`} aria-live="polite">
        <h2>{result ? "Replay result" : "Latest activity"}</h2>
        {observation ? <>
          <p className={styles.score}>{observation.label}</p>
          <p>{observation.source} · {observation.features.dynamicG.toFixed(3)} g motion · {observation.features.gyroRmsDps.toFixed(1)} °/s rotation</p>
        </> : <p>Activity appears after the next collar upload.</p>}
        {info && <p className={styles.limit}>{info.model.labels.join(" · ")}</p>}
      </section>
    </div>
    <SiteFooter />
  </main>;
}
