#!/usr/bin/env python3
"""
Extract BBMP streetlight coordinates and lamp types from PDFs in street_light_data/
into a GeoJSON FeatureCollection at data/streetlights-bbmp.geojson, and convert
the ward-level TSV summary into data/streetlights-wards.json.
"""
import concurrent.futures
import csv
import glob
import json
import os
import re
from pathlib import Path

import pypdf

ROOT = Path(__file__).resolve().parent.parent
INPUT_DIR = ROOT / "street_light_data"
OUTPUT_GEOJSON = ROOT / "data" / "streetlights-bbmp.geojson"
OUTPUT_WARDS = ROOT / "data" / "streetlights-wards.json"

# Bengaluru bounding box (matches backend SERVICE_BBOX)
LAT_MIN, LAT_MAX = 12.70, 13.25
LNG_MIN, LNG_MAX = 77.30, 77.90

COORD_RE = re.compile(r"\b(1[23]\.\d{3,})\s+(77\.\d{3,})\b")
POLE_RE = re.compile(r"\b(BBMP/[A-Z0-9/_-]+|\d+/\d+/\d+)\b")
LAMP_RE = re.compile(r"\b(LED|SVL?\d*|MH|CFL|HPSV|TL|HALOGEN|SOLAR|MISSING)\b", re.IGNORECASE)


def extract_pdf(pdf_path: str) -> dict:
    reader = pypdf.PdfReader(pdf_path)
    filename = os.path.basename(pdf_path)
    records = []
    skipped_missing = 0

    for page in reader.pages:
        text = page.extract_text() or ""
        for line in text.splitlines():
            m = COORD_RE.search(line)
            if not m:
                continue
            lat = float(m.group(1))
            lng = float(m.group(2))
            if not (LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX):
                continue

            # Check lamp class after the coordinates
            tail = line[m.end():]
            lamp_match = LAMP_RE.search(tail) or LAMP_RE.search(line)
            lamp_class = lamp_match.group(1).upper() if lamp_match else "UNKNOWN"
            if lamp_class == "MISSING":
                skipped_missing += 1
                continue

            pole_match = POLE_RE.search(line)
            pole_id = pole_match.group(1) if pole_match else None

            records.append((round(lat, 6), round(lng, 6), pole_id, lamp_class, filename))

    return {
        "file": filename,
        "pages": len(reader.pages),
        "records": records,
        "skipped_missing": skipped_missing,
    }


def extract_wards_tsv() -> int:
    tsv_files = sorted(INPUT_DIR.glob("*.tsv"))
    if not tsv_files:
        return 0
    wards = []
    with open(tsv_files[0], "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f, delimiter="\t")
        header = next(reader, None)
        for row in reader:
            if len(row) < 4:
                continue
            ward_no_raw = row[1].strip()
            ward_name = row[2].strip()
            count_raw = row[3].strip().replace(",", "")
            if not ward_no_raw.isdigit() or ward_name.lower() == "total" or not ward_name:
                continue
            if not count_raw.isdigit():
                continue
            wards.append({
                "wardNo": int(ward_no_raw),
                "wardName": ward_name,
                "streetlights": int(count_raw),
            })
    OUTPUT_WARDS.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_WARDS, "w", encoding="utf-8") as f:
        json.dump({"source": tsv_files[0].name, "wards": wards}, f, indent=2)
    return len(wards)


def main() -> None:
    pdf_paths = sorted(glob.glob(str(INPUT_DIR / "*.pdf")))
    if not pdf_paths:
        raise SystemExit(f"No PDF files found in {INPUT_DIR}")

    seen = {}
    total_missing = 0
    with concurrent.futures.ProcessPoolExecutor() as pool:
        for res in pool.map(extract_pdf, pdf_paths):
            total_missing += res["skipped_missing"]
            print(
                f"Parsed {res['file']} ({res['pages']} pages): "
                f"{len(res['records'])} lamps, {res['skipped_missing']} missing skipped"
            )
            for lat, lng, pole_id, lamp_class, filename in res["records"]:
                key = (lat, lng)
                if key not in seen:
                    seen[key] = (lat, lng, pole_id, lamp_class, filename)

    features = []
    for idx, (lat, lng, pole_id, lamp_class, filename) in enumerate(seen.values()):
        features.append({
            "type": "Feature",
            "id": pole_id or f"bbmp_{idx}",
            "properties": {
                "asset_id": pole_id or f"bbmp_{idx}",
                "class": lamp_class,
                "source_file": filename,
            },
            "geometry": {
                "type": "Point",
                "coordinates": [lng, lat],
            },
        })

    OUTPUT_GEOJSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_GEOJSON, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f)

    wards_count = extract_wards_tsv()
    print(
        f"Wrote {len(features)} unique BBMP streetlights to {OUTPUT_GEOJSON} "
        f"(skipped {total_missing} missing lamps) and {wards_count} wards to {OUTPUT_WARDS}."
    )


if __name__ == "__main__":
    main()
