"use client";
import { MapPin } from "lucide-react";
import { captureTime, denoiseGps, gpsTrack, projectGps, type GpsTrackRecord } from "../lib/gps-track";
export default function GpsTrail({ records, demo }: { records: GpsTrackRecord[]; demo: boolean }) {
  const track = gpsTrack(denoiseGps(records.filter(r => demo || r.source === "device")));
  if (!track.fixes.length) return <div className="location-map gps-fix-summary"><div className="location-pin"><MapPin size={24}/></div><span className="map-caption">WAITING FOR GPS RECORDING</span></div>;
  const project = projectGps(track.fixes, 300, 220, 28), first = track.fixes[0], last = track.fixes.at(-1)!;
  return <div className="location-map gps-trail"><svg viewBox="0 0 300 220" role="img" aria-label={`Complete saved GPS track, ${track.fixes.length} fixes`}>
    {track.gapLinks.map((link, i) => <path key={`gap-${i}`} data-gps-gap-connector="true" d={`M${project(link.from).join(",")} L${project(link.to).join(",")}`} fill="none" stroke="#713b95" strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round"><title>{`Gap connection · ${Math.round(link.gapMs / 1000)} seconds · route between fixes unobserved`}</title></path>)}
    {track.segments.map((segment, i) => <path key={i} d={segment.map((row, j) => `${j ? "L" : "M"}${project(row).join(",")}`).join(" ")} fill="none" stroke="#713b95" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>)}
    {track.fixes.map(r => <circle key={r.id} cx={project(r)[0]} cy={project(r)[1]} r={2} fill="#a879c4"><title>{`${new Date(captureTime(r)).toLocaleTimeString()} · ${r.sensors.gps.latitude!.toFixed(6)}, ${r.sensors.gps.longitude!.toFixed(6)}`}</title></circle>)}
    <circle cx={project(first)[0]} cy={project(first)[1]} r={4} fill="#fff" stroke="#713b95" strokeWidth={2}/>
    <circle cx={project(last)[0]} cy={project(last)[1]} r={5} fill="#3f1f52"/>
  </svg><span className="map-caption">{demo ? "DEMO TRACK" : `SAVED TRACK · ${track.fixes.length.toLocaleString()} FIXES`}</span></div>;
}
