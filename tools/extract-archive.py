"""Export only the tracker fields used by the showcase and replay.

The log's display time is local with no timezone marker. The nested SondeHub
document has each packet's original absolute UTC timestamp.
"""
import csv
import json
from pathlib import Path

public = Path(__file__).resolve().parent.parent / "public"
source = public / "Logs-data-2025-06-22 01_50_02.csv"
with source.open(encoding="utf-8-sig", newline="") as file:
    packets = [json.loads(row["_source"]) for row in csv.DictReader(file)]
packets.sort(key=lambda packet: packet["datetime"])
assert len(packets) == len({p["datetime"] for p in packets}) == 332
assert {p["payload_callsign"] for p in packets} == {"APEX-2-T"}
assert all(p["datetime"].endswith("Z") for p in packets)
fields = "datetime payload_callsign lat lon alt ascent_rate batt ext_pressure frame speed temp frequency modulation snr".split()
with (public / "data.csv").open("w", encoding="utf-8", newline="") as file:
    writer = csv.DictWriter(file, fieldnames=fields, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    writer.writerows(packets)
