import { Activity, Clock3 } from "lucide-react";
import type { ActivityLog } from "../lib/activity-log";
const duration=(seconds:number)=>seconds<60?`${Math.round(seconds)} sec`:`${Math.floor(seconds/60)} min${seconds%60>=1?` ${Math.round(seconds%60)} sec`:""}`;
const clock=(value:string)=>new Date(value).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",second:"2-digit"});
export default function ActivityTimeline({log}:{log?:ActivityLog}) {
  const source=log?.segments.some(s=>s.source==="device")?"device":log?.segments.at(-1)?.source;
  const segments=log?.segments.filter(s=>s.source===source)??[];
  const totals=new Map<string,number>();
  for(const total of log?.totals??[])if(total.source===source)totals.set(total.label,(totals.get(total.label)??0)+total.durationSeconds);
  return <section className="panel activity-timeline"><div className="panel-heading"><div><h3>Activity timeline{source&&source!=="device"&&<span className="source-tag">Preview</span>}</h3><p>Recent behavior</p></div><Clock3 size={19}/></div>
    {!segments.length?<div className="timeline-empty"><Activity size={23}/><strong>No activity recorded yet</strong></div>:<>
      <div className="timeline-totals">{[...totals].map(([label,seconds])=><div key={label}><span>{label}</span><strong>{duration(seconds)}</strong></div>)}</div>
      <div className="activity-bouts">{[...segments].reverse().slice(0,10).map(segment=><div className="activity-bout" key={segment.id}><strong>{segment.label}</strong><div><time dateTime={segment.startAt}>{new Date(segment.startAt).toLocaleDateString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric"})} · {clock(segment.startAt)}</time><span> – {clock(segment.endAt)}</span></div><span>{duration(segment.durationSeconds)}</span></div>)}</div>
    </>}
  </section>;
}
