"use client";
import { Clock3 } from "lucide-react";
import type { StepCounterView } from "../lib/step-contract";

export default function StepLog({ counter, demo = false }: { counter?: StepCounterView | null; demo?: boolean }) {
  const number = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString();
  return <section className="panel step-log" id="step-log" aria-labelledby="step-log-title">
    <div className="panel-heading"><div><h3 id="step-log-title">Step log</h3><p>Step totals</p></div><Clock3 size={20}/></div>
    <div className="step-log-totals">
      <div><span>All-time steps</span><strong>{number(demo ? null : counter?.lifetimeSteps)}</strong></div>
      <div><span>Today</span><strong>{number(demo ? null : counter?.todaySteps)}</strong></div>
      <div><span>Since restart</span><strong>{number(demo ? null : counter?.bootSteps)}</strong></div>
    </div>
  </section>;
}
