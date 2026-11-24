"use client";
import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import GpsTrail from "./gps-trail";
import { loadGpsRecording, type GpsHistory } from "../lib/gps-client";
import { gpsTrack, type GpsTrackRecord } from "../lib/gps-track";

export default function GpsOverview({ demoRecords, demo }: { demoRecords: GpsTrackRecord[]; demo: boolean }) {
  const [history, setHistory] = useState<GpsHistory | null>(null), [error, setError] = useState("");
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController(); let running = false;
    const refresh = async () => {
      if (running || document.hidden) return;
      running = true;
      try { setHistory(await loadGpsRecording("", false, controller.signal)); setError(""); }
      catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "GPS history unavailable."); }
      finally { running = false; }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [demo]);
  const records = demo ? demoRecords : history?.records ?? [], track = gpsTrack(records), fixes = track.fixes, last = fixes.at(-1);
  return <section className="panel location-panel"><div className="panel-heading"><div><h3>GPS recordings</h3><p>{demo ? "Illustrative coordinates" : "Full saved outdoor track"}</p></div><MapPin size={19}/></div>
    <GpsTrail records={records} demo={demo}/><div className="location-info"><strong>{last ? "Last saved GPS fix" : "No saved recording yet"}</strong>
    <p>{last ? `${last.sensors.gps.latitude!.toFixed(6)}, ${last.sensors.gps.longitude!.toFixed(6)}` : "Outdoor fixes are saved for later viewing."}</p>
    <a href="/gps">Open complete GPS log</a>
    <small className="gps-location-time">{last ? `${last.recorded_at ? "Captured" : "Received"} ${new Date(last.recorded_at ?? last.received_at).toLocaleString()} · ${fixes.length.toLocaleString()} saved fixes` : "Includes recordings after the collar goes offline."}</small>
    {fixes.length > 2 && <small className="gps-location-time">GPS jitter reduction on · original readings retained.</small>}
    {track.gapLinks.length > 0 && <small className="gps-location-time">Dashed lines connect gaps between reported fixes.</small>}
    {error && <small role="status" className="gps-location-time">{error} Previously loaded track retained.</small>}</div>
  </section>;
}
