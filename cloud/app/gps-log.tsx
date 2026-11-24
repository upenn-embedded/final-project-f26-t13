"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, MapPin } from "lucide-react";

type GpsRecord = {
  id: string; recorded_at: string | null; received_at: string; source: string;
  sensors: { gps: { valid: boolean; latitude: number | null; longitude: number | null } };
};

function hasFix(record: GpsRecord) {
  const { valid, latitude, longitude } = record.sensors.gps;
  return valid && latitude !== null && longitude !== null;
}

function FixMap({ record }: { record: GpsRecord }) {
  const { latitude, longitude } = record.sensors.gps;
  return <a className="gps-map-link" href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`} target="_blank" rel="noreferrer">Open map<ArrowUpRight size={12}/></a>;
}

export default function GpsLog({ records, demo, onViewHistory }: {
  records: GpsRecord[]; demo: boolean; onViewHistory: () => void;
}) {
  const [showTestData, setShowTestData] = useState(false);
  const available = records.filter(r => demo || showTestData || r.source === "device");
  const deviceRecords = records.filter(record => record.source === "device")
    .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at));
  const latest = deviceRecords[0];
  const lastFix = deviceRecords.find(hasFix);
  const latestHasFix = latest ? hasFix(latest) : false;
  const visible = [...available].sort((a, b) =>
    Date.parse(b.recorded_at ?? b.received_at) - Date.parse(a.recorded_at ?? a.received_at)
    || Date.parse(b.received_at) - Date.parse(a.received_at)).slice(0, 20);

  return <section className="panel health-log gps-log" aria-labelledby="gps-log-title">
    <div className="panel-heading">
      <div><h3 id="gps-log-title"><MapPin size={17}/>GPS log</h3><p>Reported coordinates, fix status and timestamps.</p></div>
      <div className="health-log-actions">
        {!demo && <a className="button secondary" href="/api/v1/export" download><ArrowDownToLine size={14}/>Export telemetry CSV</a>}
        <button className="button secondary" onClick={onViewHistory}>View history<ArrowRight size={14}/></button>
      </div>
    </div>
    <div className="health-log-toolbar">
      <span>{demo ? "Local demo: synthetic coordinates" : showTestData ? "All data sources" : "Device data only"}</span>
      <label><input type="checkbox" checked={demo || showTestData} disabled={demo} onChange={e => setShowTestData(e.target.checked)}/>Show replay and simulation records</label>
    </div>
    {!demo && <div className="health-log-note">
      <span>{latestHasFix ? "Latest device upload includes a valid GPS fix."
        : latest ? "The collar reports no GPS fix. Coordinates appear after a valid fix is uploaded."
        : "Waiting for a device GPS update."}</span>
      {!latestHasFix && lastFix && <span>Last valid fix in recent uploads · <time dateTime={lastFix.recorded_at ?? lastFix.received_at}>{new Date(lastFix.recorded_at ?? lastFix.received_at).toLocaleString()}</time> · <FixMap record={lastFix}/></span>}
    </div>}
    {visible.length ? <div className="health-log-scroll"><table className="health-log-table gps-log-table">
      <caption className="health-log-caption">Recent GPS coordinates and fix status</caption>
      <thead><tr><th scope="col">Time</th><th scope="col">Fix status</th><th scope="col">Latitude (°)</th><th scope="col">Longitude (°)</th><th scope="col">Source</th><th scope="col">Map</th></tr></thead>
      <tbody>{visible.map(r => {
        const time = r.recorded_at ?? r.received_at;
        const gps = r.sensors.gps;
        const valid = hasFix(r);
        return <tr key={r.id}>
          <td title={time}><time dateTime={time}>{new Date(time).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time><small className="health-log-time-basis">{r.recorded_at ? "Capture time" : "Received time"}</small></td>
          <td>{valid ? r.source === "simulation" ? "Simulated fix" : "Valid fix" : <span className="health-log-missing">No fix</span>}</td>
          <td className="gps-coordinate">{valid ? gps.latitude!.toFixed(6) : <span className="health-log-missing">Unavailable</span>}</td>
          <td className="gps-coordinate">{valid ? gps.longitude!.toFixed(6) : <span className="health-log-missing">Unavailable</span>}</td>
          <td><span className={`source-tag ${r.source === "device" ? "" : "sample"}`}>{r.source}</span></td>
          <td>{valid ? <FixMap record={r}/> : <span className="health-log-missing">Unavailable</span>}</td>
        </tr>;
      })}</tbody>
    </table></div> : <div className="health-log-empty"><strong>No device GPS records</strong><p>GPS coordinates and fix status are recorded with each telemetry upload. Coordinates remain unavailable without a valid fix.</p></div>}
    <div className="health-log-note"><span>Showing {visible.length} of {available.length} recent records. Times use your browser's time zone.</span><span>Capture time is used when provided; otherwise server receipt time. No position is inferred between fixes.</span></div>
  </section>;
}
