#!/usr/bin/env python3
"""Stop GPS capture, export retained Flash records over USB, and write NDJSON + CSV.
Requires: python3 -m pip install pyserial
Never uploads data or erases Flash. Close Arduino Serial Monitor before running.
"""
import argparse
import csv
import json
from pathlib import Path
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", help="e.g. /dev/cu.usbmodemXXXX")
    parser.add_argument("--out", type=Path, default=Path("gps-outdoor.ndjson"))
    parser.add_argument("--timeout", type=float, default=120, help="Total export timeout, seconds")
    args = parser.parse_args()
    csv_path = args.out.with_suffix(".csv")
    raw_path = args.out.with_suffix(".serial.txt")
    if len({args.out.resolve(), csv_path.resolve(), raw_path.resolve()}) != 3:
        parser.error("--out must have a distinct suffix such as .ndjson")
    for path in (args.out, csv_path, raw_path):
        if path.exists():
            parser.error(f"Output already exists; choose another --out: {path}")
    try:
        import serial
    except ImportError:
        parser.error("Install pyserial first: python3 -m pip install pyserial")
    records = []
    damaged = 0
    with serial.Serial(args.port, 115200, timeout=1) as port, raw_path.open("x", encoding="utf-8") as raw:
        # Some boards reset when their serial port opens. Wait for setup before issuing commands.
        time.sleep(3)
        port.reset_input_buffer()
        port.write(b"STOP\nUPLOAD OFF\nEXPORT\n")
        port.flush()
        deadline = time.monotonic() + args.timeout
        started = False
        completed = False
        while time.monotonic() < deadline:
            line = port.readline().decode("utf-8", errors="replace").strip()
            if not line:
                continue
            raw.write(line + "\n")
            if line == "--- GPS NDJSON BEGIN ---":
                started = True
                continue
            if started and line == "--- GPS NDJSON END ---":
                completed = True
                break
            if started:
                try:
                    record = json.loads(line)
                    assert record["sensors"]["gps"]["valid"] is True
                    records.append(record)
                except (ValueError, KeyError, TypeError, AssertionError):
                    damaged += 1
        if not completed:
            raise SystemExit(f"Export incomplete. Raw transcript saved to {raw_path}; Flash is unchanged. Retry with another output name.")
    with args.out.open("x", encoding="utf-8") as output:
        for record in records:
            output.write(json.dumps(record, separators=(",", ":")) + "\n")
    with csv_path.open("x", newline="", encoding="utf-8") as output:
        writer = csv.writer(output)
        writer.writerow(["recorded_at", "latitude", "longitude", "gps_valid", "source", "boot_id", "seq", "uptime_ms"])
        for record in records:
            gps = record["sensors"]["gps"]
            writer.writerow([record["recorded_at"], gps["latitude"], gps["longitude"], gps["valid"],
                             record["source"], record["boot_id"], record["seq"], record["uptime_ms"]])
    print(f"Saved {len(records)} records: {args.out} and {csv_path}. Raw backup: {raw_path}")
    if damaged:
        print(f"WARNING: {damaged} damaged lines excluded; inspect raw backup.")
    print("Recording and upload are paused until START / UPLOAD ON, or a board reboot.")


if __name__ == "__main__":
    main()
