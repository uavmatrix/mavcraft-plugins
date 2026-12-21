#!/usr/bin/env python3
"""Make source/aerodromes.js from OurAirports' airports.csv (public domain).

    curl -O https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
    python3 tools/aerodromes.py airports.csv source/aerodromes.js
"""
import csv
import re
import sys

RANK = {"large_airport": "L", "medium_airport": "M", "small_airport": "S"}


def main(src, dest):
    out, seen = [], set()
    with open(src, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            code = r["icao_code"] or ""
            if not re.fullmatch(r"[A-Z]{4}", code) or r["type"] not in RANK or code in seen:
                continue
            seen.add(code)
            name = re.sub(r'[|\n\r"\\]', " ", r["name"]).strip()[:60]
            town = re.sub(r'[|\n\r"\\]', " ", r["municipality"] or "").strip()[:40]
            out.append(f"{code}|{name}|{float(r['latitude_deg']):.4f}|{float(r['longitude_deg']):.4f}|{RANK[r['type']]}|{town}")
    out.sort()
    js = (
        "// Aerodromes with an ICAO code (large, medium and small airports), from\n"
        "// OurAirports (https://ourairports.com/data/, public domain), made by\n"
        "// tools/aerodromes.py. One per line: code|name|lat|lon|size (L, M, S)|town.\n"
        "(function (root) {\n  var DATA =\n    \"" + "\\n".join(out) + "\";\n"
        "  if (typeof module !== \"undefined\" && module.exports) module.exports = DATA;\n"
        "  else root.NOTAM_AERODROMES = DATA;\n})(this);\n"
    )
    with open(dest, "w", encoding="utf-8") as f:
        f.write(js)
    print(f"{len(out)} aerodromes, {len(js.encode())} bytes")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
