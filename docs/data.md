# Demo data

## Provenance

`public/data.csv` is an actual APEX tracker / SondeHub community telemetry export from **June 21, 2025**, confirmed by the project team. It contains **332 observations** for callsign **APEX-2-T**, recorded between **18:11:06 and 19:24:51 UTC**. The first and last fixes are at 17,181 m and 583 m. The export identifies **Horus Binary v2** reception around **432.625 MHz**.

This is the event balloon's tracker archive, **not** a recording of SkyCell's 915 MHz mesh payload. The recorded maximum altitude is **29,904 m**; it describes this partial archive, rather than establishing the balloon's complete-flight maximum. Receiver gaps and a missing launch segment are preserved.

The archive is bundled so the demo is reproducible without credentials or a running radio receiver. The frontend does not fetch SondeHub's live API. No independent license or exclusive ownership of the community export is asserted by this repository.

### Reproducing the archive

Run `python tools/extract-archive.py` to extract `public/data.csv` from the original `public/Logs-data-2025-06-22 01_50_02.csv`. The script reads each nested SondeHub document’s UTC timestamp, sorts the packets, checks identity and uniqueness and drops uploader metadata. This recording contains the earlier 125 archived packets plus 207 more. There are eight reception gaps over one minute. The longest is 125 seconds.

The story and detailed replay both use the packet timestamps. In the 3D story, amber segments depict estimated positions across long gaps. In the dashboard the position stays at the last observed fix through a long gap, with a notice and a break in the line. Reopening the dashboard from the story keeps the same time even when the positions differ inside such a gap.

## Fields consumed by the frontend

Columns are looked up by header name. Additional receiver metadata in the export is ignored by the visualization.

| Column | Meaning | Units / format |
| --- | --- | --- |
| `datetime` | Observation timestamp | ISO 8601 with an explicit UTC offset |
| `payload_callsign` | Tracker identifier | Text; optional metadata |
| `lat` | Latitude | Decimal degrees |
| `lon` | Longitude | Decimal degrees |
| `alt` | Altitude | Metres |
| `ascent_rate` | Vertical speed | Metres per second; optional |
| `speed` | Ground speed | Kilometres per hour; optional |
| `temp` | Tracker temperature | Degrees Celsius; optional |
| `ext_pressure` | Outside pressure | Hectopascals, optional |
| `snr` | Reception signal-to-noise ratio | Decibels, optional |
| `batt` | Tracker battery voltage | Volts; optional |

`datetime`, `lat`, `lon`, and `alt` are required. Invalid timestamps, missing coordinates, out-of-range coordinates, and implausible altitudes are rejected. Archives with more than one payload callsign are rejected, so unrelated flights cannot be joined into one trajectory. Optional absent or invalid sensor values become `null`, so the UI can distinguish a missing reading from a real zero.

## Replay semantics

Observations are sorted by their absolute UTC timestamp, with one observation retained per timestamp. Playback advances elapsed time through this sequence. A binary search finds the most recent observation, and latitude, longitude, and altitude are linearly interpolated toward the next observation when the gap is at most 60 seconds. Longer gaps hold the last position and break the plotted path until reception resumes. Speed, temperature, battery voltage, and ascent rate retain the most recent recorded reading.

The replay has one shared clock for the 3D marker, charts, and current readings. It defaults to 100× speed, with 1×, 25×, and 250× options. Play/pause, reset, and timeline seeking operate on the same clock; rendering updates are capped at 30 per second. The original gaps affect timing and are visibly distinguished from recorded reception. Ground distance is the sum of great-circle distances between recorded coordinates, including straight segments across gaps; it is a sampled estimate rather than the complete flown distance. The 3D view uses a local geographic projection suited to displaying this regional flight, rather than a global navigation model.

## Replacing the archive

Replace `public/data.csv` with a CSV that uses the required headers and explicit timestamp offsets. Keep an appropriate source/provenance note with the data, then run:

```bash
npm test
npm run build
```

Open the dashboard and verify its point count, altitude range, timeline, and missing-value presentation against your source. Do not label a recorded or generated dataset as a live feed.
