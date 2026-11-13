"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowRight, Heart } from "lucide-react";

type HealthRecord = {
  id: string; recorded_at: string | null; received_at: string; source: string;
  sensors: {
    heart_rate: { valid: boolean; bpm: number | null };
    temperature: { valid: boolean; celsius: number | null };
  };
  alarms: { temperature_high: boolean; heart_rate_low: boolean; heart_rate_high: boolean };
};

const alarmLabels = {
  temperature_high: "High temperature",
  heart_rate_low: "Low heart rate",
  heart_rate_high: "High heart rate",
} as const;

export default function HealthLog({ records, demo, onViewHistory }: {
  records: HealthRecord[]; demo: boolean; onViewHistory: () => void;
}) {
  const [showTestData, setShowTestData] = useState(false);
  const available = records.filter(r => demo || showTestData || r.source === "device");
  const visible = [...available].sort((a, b) =>
    Date.parse(b.recorded_at ?? b.received_at) - Date.parse(a.recorded_at ?? a.received_at)
    || Date.parse(b.received_at) - Date.parse(a.received_at)).slice(0, 20);

  return <section className="panel health-log" aria-labelledby="health-log-title">
    <div className="panel-heading">
      <div><h3 id="health-log-title"><Heart size={17}/>Health log</h3><p>Heart rate, skin temperature and reported device alarms.</p></div>
      <div className="health-log-actions">
        {!demo && <a className="button secondary" href="/api/v1/export" download><ArrowDownToLine size={14}/>Export telemetry CSV</a>}
        <button className="button secondary" onClick={onViewHistory}>View history<ArrowRight size={14}/></button>
      </div>
    </div>
    <div className="health-log-toolbar">
      <span>{demo ? "Local demo data" : showTestData ? "All data sources" : "Device data only"}</span>
      <label><input type="checkbox" checked={demo || showTestData} disabled={demo} onChange={e => setShowTestData(e.target.checked)}/>Show replay and simulation records</label>
    </div>
    {visible.length ? <div className="health-log-scroll"><table className="health-log-table">
      <caption className="health-log-caption">Recent heart-rate and skin-temperature records</caption>
      <thead><tr><th scope="col">Time</th><th scope="col">Heart rate (BPM)</th><th scope="col">Skin temperature (°C)</th><th scope="col">Device alarms</th><th scope="col">Source</th></tr></thead>
      <tbody>{visible.map(r => {
        const time = r.recorded_at ?? r.received_at;
        const alarms = (Object.keys(alarmLabels) as (keyof typeof alarmLabels)[]).filter(key => r.alarms[key]);
        return <tr key={r.id}>
          <td title={time}><time dateTime={time}>{new Date(time).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time><small className="health-log-time-basis">{r.recorded_at ? "Capture time" : "Received time"}</small></td>
          <td>{r.sensors.heart_rate.valid && r.sensors.heart_rate.bpm !== null ? r.sensors.heart_rate.bpm : <span className="health-log-missing">Unavailable</span>}</td>
          <td>{r.sensors.temperature.valid && r.sensors.temperature.celsius !== null ? r.sensors.temperature.celsius.toFixed(2) : <span className="health-log-missing">Unavailable</span>}</td>
          <td>{alarms.length ? <span className="health-log-alarm">{alarms.map(key => alarmLabels[key]).join("; ")}</span> : <span className="health-log-missing">None reported</span>}</td>
          <td><span className={`source-tag ${r.source === "device" ? "" : "sample"}`}>{r.source}</span></td>
        </tr>;
      })}</tbody>
    </table></div> : <div className="health-log-empty"><strong>No device health records</strong><p>Heart rate and skin temperature are recorded with each telemetry upload. Missing sensor readings remain unavailable.</p></div>}
    <div className="health-log-note"><span>Showing {visible.length} of {available.length} recent records. Times use your browser's time zone.</span><span>Capture time is used when provided; otherwise server receipt time. Device alarm flags are not a health assessment.</span></div>
  </section>;
}
