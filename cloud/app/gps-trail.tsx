"use client";
import { MapPin } from "lucide-react";
type Record={id:string;received_at:string;source:string;sensors:{gps:{valid:boolean;latitude:number|null;longitude:number|null}}};
export default function GpsTrail({records,demo}:{records:Record[];demo:boolean}) {
  const rows=records.filter(r=>demo||r.source==="device").sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at));
  const fixes=rows.filter(r=>r.sensors.gps.valid&&r.sensors.gps.latitude!==null&&r.sensors.gps.longitude!==null);
  if(!fixes.length)return <div className="location-map gps-fix-summary"><div className="location-pin"><MapPin size={24}/></div><span className="map-caption">WAITING FOR GPS FIX</span></div>;
  const lats=fixes.map(r=>r.sensors.gps.latitude!),lons=fixes.map(r=>r.sensors.gps.longitude!);
  const loX=Math.min(...lons),hiX=Math.max(...lons),loY=Math.min(...lats),hiY=Math.max(...lats);
  const span=Math.max(hiX-loX,hiY-loY,.0001);
  const x=(r:Record)=>100+(r.sensors.gps.longitude!-(loX+hiX)/2)/span*160;
  const y=(r:Record)=>80-(r.sensors.gps.latitude!-(loY+hiY)/2)/span*120;
  let d="",previous:Record|null=null;
  for(const row of rows){if(!row.sensors.gps.valid||row.sensors.gps.latitude===null||row.sensors.gps.longitude===null){previous=null;continue;}const join=previous&&Date.parse(row.received_at)-Date.parse(previous.received_at)<=30000;d+=`${join?"L":"M"}${x(row)},${y(row)} `;previous=row;}
  return <div className="location-map gps-trail"><svg viewBox="0 0 200 160" role="img" aria-label="Recent reported GPS track"><path d={d} fill="none" stroke="#713b95" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>{fixes.map((r,i)=><circle key={r.id} cx={x(r)} cy={y(r)} r={i===fixes.length-1?5:2} fill={i===fixes.length-1?"#3f1f52":"#a879c4"}><title>{new Date(r.received_at).toLocaleTimeString()} · {r.sensors.gps.latitude!.toFixed(5)}, {r.sensors.gps.longitude!.toFixed(5)}</title></circle>)}</svg><span className="map-caption">{demo?"DEMO TRACK":"RECENT TRACK"}</span></div>;
}
