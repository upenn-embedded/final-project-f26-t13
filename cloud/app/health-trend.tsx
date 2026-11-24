"use client";
import { Heart } from "lucide-react";

type Record = { id: string; recorded_at: string | null; received_at: string;
  sensors: { heart_rate: {valid:boolean;bpm:number|null}; temperature:{valid:boolean;celsius:number|null} } };
export default function HealthTrend({records}:{records:Record[]}) {
  const rows=[...records].sort((a,b)=>Date.parse(a.recorded_at??a.received_at)-Date.parse(b.recorded_at??b.received_at));
  const hearts=rows.flatMap(r=>r.sensors.heart_rate.valid&&r.sensors.heart_rate.bpm!==null?[r.sensors.heart_rate.bpm]:[]);
  const temperatures=rows.flatMap(r=>r.sensors.temperature.valid&&r.sensors.temperature.celsius!==null?[r.sensors.temperature.celsius]:[]);
  const heartLo=Math.min(60,...hearts),heartHi=Math.max(120,...hearts);
  const tempLo=Math.min(35,...temperatures.map(n=>n-.25)),tempHi=Math.max(39,...temperatures.map(n=>n+.25));
  const time=(r:Record)=>Date.parse(r.recorded_at??r.received_at);
  const start=rows.length?time(rows[0]):0,end=rows.length?time(rows[rows.length-1]):1;
  const x=(r:Record)=>12+(time(r)-start)/Math.max(1,end-start)*976;
  const y=(n:number,lo:number,hi:number)=>208-(n-lo)/Math.max(.01,hi-lo)*196;
  function path(kind:"heart"|"temperature") {
    let d="",previous:number|null=null;
    for(const row of rows){
      const value=kind==="heart"?(row.sensors.heart_rate.valid?row.sensors.heart_rate.bpm:null):(row.sensors.temperature.valid?row.sensors.temperature.celsius:null);
      if(value===null){if(kind!=="heart")previous=null;continue;}
      const join=previous!==null&&(kind==="heart"||time(row)-previous<=10000);
      d+=`${join?"L":"M"}${x(row).toFixed(2)},${y(value,kind==="heart"?heartLo:tempLo,kind==="heart"?heartHi:tempHi).toFixed(2)} `;
      previous=time(row);
    }
    return d;
  }
  const label=(value:number)=>new Date(value).toLocaleTimeString("en-US",{hour:"2-digit",minute:"2-digit",timeZone:"America/New_York"});
  return <div className="health-combined-chart">
    <div className="health-chart-legend"><span><i className="heart-series"/>Heart rate · BPM</span><span><i className="temperature-series"/>Skin temperature · °C</span></div>
    <div className="health-chart-axes">
      <div className="health-chart-scale heart-scale">{[0,1,2,3].map(i=><span key={i}>{Math.round(heartHi-i*(heartHi-heartLo)/3)}</span>)}</div>
      <div className="health-chart-plot"><svg viewBox="0 0 1000 220" preserveAspectRatio="none" role="img" aria-label="Combined heart-rate and skin-temperature history">
        {[0,1,2,3].map(i=><line key={i} x1="0" x2="1000" y1={12+i*196/3} y2={12+i*196/3} stroke="#e9dfef" strokeDasharray="5 6" vectorEffect="non-scaling-stroke"/>)}
        <path d={path("heart")} fill="none" stroke="#c14b78" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        <path d={path("temperature")} fill="none" stroke="#65328a" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
        {rows.map(row=><g key={row.id}>{row.sensors.heart_rate.valid&&row.sensors.heart_rate.bpm!==null&&<circle cx={x(row)} cy={y(row.sensors.heart_rate.bpm,heartLo,heartHi)} r="3.5" fill="#c14b78"><title>{`${label(time(row))} · ${row.sensors.heart_rate.bpm} BPM`}</title></circle>}{row.sensors.temperature.valid&&row.sensors.temperature.celsius!==null&&<circle cx={x(row)} cy={y(row.sensors.temperature.celsius,tempLo,tempHi)} r="3.5" fill="#65328a"><title>{`${label(time(row))} · ${row.sensors.temperature.celsius.toFixed(2)} °C`}</title></circle>}</g>)}
      </svg>{!hearts.length&&!temperatures.length&&<div className="health-chart-empty"><Heart size={25}/><span>Waiting for health readings</span></div>}</div>
      <div className="health-chart-scale temperature-scale">{[0,1,2,3].map(i=><span key={i}>{(tempHi-i*(tempHi-tempLo)/3).toFixed(1)}</span>)}</div>
    </div>
    <div className="health-chart-time"><span>{rows.length?label(start):"—"}</span><span>{rows.length?label(end):"—"}</span></div>
    <p className="health-connection-note">Heart-rate lines connect available readings across gaps.</p>
  </div>;
}
