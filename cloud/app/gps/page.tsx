"use client";
import { useEffect, useMemo, useState } from "react";
import { Download, MapPin, Pause, PawPrint, Play, RefreshCw } from "lucide-react";
import SiteFooter from "../site-footer";
import { loadGpsRecording, type GpsHistory } from "../../lib/gps-client";
import { denoiseGps, gpsTrack, projectGps } from "../../lib/gps-track";

const showTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
}) : "—";
const duration = (start: string | null, end: string | null) => {
  if (!start || !end) return "—";
  const seconds = Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 1000));
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};
function downloadJson(history: GpsHistory) {
  const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), snapshot_at: history.snapshot_at,
    total: history.total, records: history.records }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = "paw-pulse-complete-gps.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function GpsHistoryPage() {
  const [selection, setSelection] = useState(""), [allSources, setAllSources] = useState(false), [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<GpsHistory | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [progress, setProgress] = useState(""), [search, setSearch] = useState(""), [page, setPage] = useState(0), [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState(0), [playing, setPlaying] = useState(false);
  const [reduceJitter, setReduceJitter] = useState(true);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(""); setPlaying(false); setProgress("");
    loadGpsRecording(selection, allSources, controller.signal, (count, total) => setProgress(`${count.toLocaleString()} / ${total.toLocaleString()} records`))
      .then(value => { setHistory(value); setSelected(0); setPage(0); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Unable to load GPS history."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selection, allSources, refresh]);
  const track = useMemo(() => gpsTrack(reduceJitter ? denoiseGps(history?.records ?? []) : history?.records ?? []), [history, reduceJitter]);
  const project = useMemo(() => projectGps(track.fixes), [track]);
  const plottedFix = track.fixes[Math.min(selected, track.fixes.length - 1)];
  const selectedFix = plottedFix ? history?.records.find(row => row.id === plottedFix.id) ?? plottedFix : undefined;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setSelected(index => {
      if (index >= track.fixes.length - 1) { setPlaying(false); return index; }
      return index + 1;
    }), 220);
    return () => clearInterval(timer);
  }, [playing, track.fixes.length]);
  useEffect(() => setPage(0), [search, pageSize]);
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (history?.records ?? []).filter(r => !term || [r.seq, r.boot_id, r.source, r.recorded_at, r.received_at,
      r.sensors.gps.latitude, r.sensors.gps.longitude, showTime(r.recorded_at ?? r.received_at)].join(" ").toLowerCase().includes(term));
  }, [history, search]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize)), currentPage = Math.min(page, pageCount - 1);
  const visible = rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const actualBoot = selection === "*" ? null : selection || history?.sessions[0]?.boot_id || null;
  const exportQuery = new URLSearchParams({ source: allSources ? "all" : "device" });
  if (actualBoot) exportQuery.set("boot", actualBoot);
  return <div className="app-shell gps-recording-page"><aside className="sidebar"><a className="brand" href="/" aria-label="Paw Pulse home"><span className="brand-icon"><PawPrint size={23}/></span><span>Paw<span className="brand-light">Pulse</span></span></a>
    <nav aria-label="Main navigation"><a className="nav-item" href="/">Overview</a><a className="nav-item" href="/steps">Step analysis</a><a className="nav-item active" href="/gps"><MapPin size={19}/>GPS recordings</a></nav></aside>
    <main className="main-content"><div className="page-content"><div className="page-heading"><div><span className="gps-eyebrow">SAVED OUTDOOR DATA</span><h1>GPS recordings</h1><p>Complete tracks and original capture logs, ready to review indoors.</p></div>
      <button className="button secondary" disabled={loading} onClick={() => setRefresh(n => n + 1)}><RefreshCw size={16}/>{loading ? "Loading history…" : "Refresh recordings"}</button></div>
      <section className="panel gps-filters" aria-label="Recording filters"><label>Recording<select value={selection} onChange={e => setSelection(e.target.value)}>
        <option value="">Latest saved recording</option><option value="*">All saved recordings</option>
        {history?.sessions.map(s => <option value={s.boot_id} key={s.boot_id}>{showTime(s.start_at)} · {s.fixes.toLocaleString()} fixes · {s.boot_id}</option>)}
      </select></label><label className="gps-test-toggle"><input type="checkbox" checked={reduceJitter} onChange={e => setReduceJitter(e.target.checked)}/>Reduce GPS jitter</label><label className="gps-test-toggle"><input type="checkbox" checked={allSources} onChange={e => setAllSources(e.target.checked)}/>Include replay and simulation</label>
      <span className="gps-retained-badge">Saved beyond the live window</span></section>
      {error && <div className="error-banner" role="alert">{error}<button onClick={() => setRefresh(n => n + 1)}>Retry</button></div>}
      {loading && <div className="gps-loading" role="status">Loading the full recording {progress && `· ${progress}`}</div>}
      {!loading && !error && <><section className="gps-stats" aria-label="Recording summary">
        <div><span>Saved GPS fixes</span><strong>{track.fixes.length.toLocaleString()}</strong><small>All points in the selected recording</small></div>
        <div><span>Capture span</span><strong>{duration(history?.start_at ?? null, history?.end_at ?? null)}</strong><small>Elapsed time, including gaps</small></div>
        <div><span>First capture</span><strong className="gps-stat-time">{showTime(history?.start_at)}</strong><small>America/New_York</small></div>
        <div><span>Last capture</span><strong className="gps-stat-time">{showTime(history?.end_at)}</strong><small>{history?.records.some(r => !r.recorded_at) ? "Receipt time used where capture is unavailable" : "Original GPS capture time"}</small></div>
      </section>
      <section className="panel gps-full-track" aria-labelledby="full-track-title"><div className="panel-heading"><div><h2 id="full-track-title">Complete recorded track</h2><p>{track.fixes.length.toLocaleString()} fixes · {track.segments.length} continuous {track.segments.length === 1 ? "segment" : "segments"} · {track.gapLinks.length} gap {track.gapLinks.length === 1 ? "connection" : "connections"}</p></div><MapPin size={22}/></div>
        <div className="gps-track-layout"><div className="gps-canvas">{track.fixes.length ? <svg viewBox="0 0 900 450" role="img" aria-label={`Complete GPS track with all ${track.fixes.length} saved fixes`}>
          <defs><pattern id="gps-grid" width="45" height="45" patternUnits="userSpaceOnUse"><path d="M45 0H0V45" fill="none" stroke="#e8dff0" strokeWidth="1"/></pattern></defs><rect width="900" height="450" fill="url(#gps-grid)"/>
          <text x="865" y="30" textAnchor="middle" className="gps-north">N</text><path d="M865 40V65M860 45L865 40L870 45" stroke="#796789" fill="none"/>
          {track.gapLinks.map((link, i) => <path key={`gap-${i}`} data-gps-gap-connector="true" d={`M${project(link.from).join(",")} L${project(link.to).join(",")}`} fill="none" stroke="#78429a" strokeWidth="2.5" strokeDasharray="8 6" strokeLinecap="round"><title>{`Gap connection · ${Math.round(link.gapMs / 1000)} seconds · route between fixes unobserved`}</title></path>)}
          {track.segments.map((segment, i) => <path key={i} d={segment.map((r, j) => `${j ? "L" : "M"}${project(r).join(",")}`).join(" ")} fill="none" stroke="#78429a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
          {track.fixes.length <= 3000 && track.fixes.map((r, i) => <circle key={r.id} cx={project(r)[0]} cy={project(r)[1]} r="2.4" fill="#b18bc9" className="gps-plot-point" onClick={() => { setSelected(i); setPlaying(false); }}><title>{showTime(r.recorded_at ?? r.received_at)} · seq {r.seq}</title></circle>)}
          {[track.fixes[0], track.fixes.at(-1)!].map((r, i) => <g key={i}><circle cx={project(r)[0]} cy={project(r)[1]} r="8" fill={i ? "#593071" : "#fff"} stroke="#593071" strokeWidth="2"/><text x={project(r)[0] + 13} y={project(r)[1] - 11} className="gps-end-label">{i ? "END" : "START"}</text></g>)}
          {plottedFix && <circle cx={project(plottedFix)[0]} cy={project(plottedFix)[1]} r="6" fill="#e8bc49" stroke="#fff" strokeWidth="2"/>}
        </svg> : <div className="gps-empty"><MapPin size={35}/><h3>No GPS recording yet</h3><p>Valid outdoor fixes will remain here after the device goes offline.</p></div>}
        <div className="gps-canvas-caption">{reduceJitter ? "GPS jitter reduction: 3-point median" : "Original GPS coordinates"} · solid: sampled track · dashed: gap connections</div></div>
        <aside className="gps-point-detail"><span className="gps-eyebrow">INSPECT A SAVED FIX</span><h3>{selectedFix ? `Point ${(selected + 1).toLocaleString()} of ${track.fixes.length.toLocaleString()}` : "Waiting for GPS data"}</h3>
          <dl><dt>Capture time · New York</dt><dd>{showTime(selectedFix?.recorded_at)}</dd><dt>Received by server</dt><dd>{showTime(selectedFix?.received_at)}</dd><dt>Original latitude</dt><dd>{selectedFix?.sensors.gps.latitude?.toFixed(6) ?? "—"}°</dd><dt>Original longitude</dt><dd>{selectedFix?.sensors.gps.longitude?.toFixed(6) ?? "—"}°</dd><dt>Source / sequence</dt><dd>{selectedFix ? `${selectedFix.source} / ${selectedFix.seq}` : "—"}</dd></dl>
          {selectedFix && <a className="button secondary" href={`https://www.openstreetmap.org/?mlat=${selectedFix.sensors.gps.latitude}&mlon=${selectedFix.sensors.gps.longitude}#map=17/${selectedFix.sensors.gps.latitude}/${selectedFix.sensors.gps.longitude}`} target="_blank" rel="noreferrer">Open coordinate in map</a>}
        </aside></div>
        {track.fixes.length > 0 && <div className="gps-replay"><button className="button secondary" onClick={() => { if (!playing && selected >= track.fixes.length - 1) setSelected(0); setPlaying(!playing); }}>{playing ? <Pause size={16}/> : <Play size={16}/>} {playing ? "Pause" : "Play recording"}</button>
          <input aria-label="Inspect recorded GPS point" type="range" min="0" max={Math.max(0, track.fixes.length - 1)} value={selected} onChange={e => { setSelected(Number(e.target.value)); setPlaying(false); }}/><span>Visual playback · original timestamps preserved</span></div>}
      </section>
      <section className="panel gps-complete-log" aria-labelledby="gps-log-title"><div className="panel-heading"><div><h2 id="gps-log-title">Complete GPS log</h2><p>{history?.total.toLocaleString() ?? 0} saved records · original capture and receipt times · America/New_York</p></div>
        <div className="gps-downloads"><a className="button secondary" href={`/api/v1/gps/export?${exportQuery}`} download><Download size={16}/>Export full CSV</a><button className="button secondary" disabled={!history} onClick={() => history && downloadJson(history)}>Export full JSON</button></div></div>
        <div className="gps-log-toolbar"><label>Search log<input type="search" placeholder="Time, sequence, latitude, longitude…" value={search} onChange={e => setSearch(e.target.value)}/></label><label>Rows per page<select value={pageSize} onChange={e => setPageSize(Number(e.target.value))}><option value={50}>50</option><option value={100}>100</option><option value={250}>250</option></select></label></div>
        <div className="gps-log-scroll"><table><thead><tr><th># / Seq</th><th>Capture time</th><th>Received time</th><th>Fix</th><th>Latitude</th><th>Longitude</th><th>Source</th></tr></thead>
          <tbody>{visible.map((r, i) => <tr key={r.id} className={r.id === selectedFix?.id ? "gps-selected-row" : ""} onClick={() => { const index = track.fixes.findIndex(f => f.id === r.id); if (index >= 0) { setSelected(index); setPlaying(false); } }}><td>{currentPage * pageSize + i + 1}<small>seq {r.seq}</small></td><td title={r.recorded_at ?? "Capture time unavailable"}>{showTime(r.recorded_at)}{!r.recorded_at && <small>Receipt time used for ordering</small>}</td><td title={r.received_at}>{showTime(r.received_at)}</td><td>{r.sensors.gps.valid ? "Valid" : "No fix"}</td><td>{r.sensors.gps.latitude?.toFixed(6) ?? "—"}</td><td>{r.sensors.gps.longitude?.toFixed(6) ?? "—"}</td><td>{r.source}</td></tr>)}</tbody></table>
          {!visible.length && <p className="gps-no-rows">{search ? "No records match this search." : "No saved GPS records."}</p>}</div>
        <div className="gps-pagination"><span>Showing {rows.length ? currentPage * pageSize + 1 : 0}–{Math.min((currentPage + 1) * pageSize, rows.length)} of {rows.length.toLocaleString()} records</span><div><button className="button secondary" disabled={currentPage === 0} onClick={() => setPage(0)}>First</button><button className="button secondary" disabled={currentPage === 0} onClick={() => setPage(n => n - 1)}>Previous</button><span>{currentPage + 1} / {pageCount}</span><button className="button secondary" disabled={currentPage >= pageCount - 1} onClick={() => setPage(n => n + 1)}>Next</button><button className="button secondary" disabled={currentPage >= pageCount - 1} onClick={() => setPage(pageCount - 1)}>Last</button></div></div>
        <p className="gps-recording-note">Jitter reduction uses a three-point median within each continuous segment, for display only. The log, point details and exports keep original coordinates. Dashed lines connect time/no-fix gaps within one boot and source; the route between endpoints is unknown. Separate boots and sources stay separate.</p>
        {actualBoot && <p className="gps-boot-id">Recording ID: <code>{actualBoot}</code></p>}
      </section></>}
      <SiteFooter/>
    </div></main>
  </div>;
}
