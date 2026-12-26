#!/usr/bin/env python3
"""Offline Twiggy v1 data audit. No dependencies beyond Python 3.9+.

    python twiggy_preflight.py path/to/1797832421911-twiggy_genie_v1.zip
    python twiggy_preflight.py path/to/twiggy_genie_v1 --json

The report describes source data and one illustrative ETA model. It does not
run an agent or estimate its success rate. No files are extracted or written.
"""
import argparse
import csv
import hashlib
import io
import json
import math
import sys
import zipfile
from collections import Counter
from pathlib import Path

V1_SHA = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
NAMES = ("restaurants.json", "restaurants.csv", "dishes.json", "dishes.csv", "intents.json")
ORIGIN = (12.9716, 77.5946)
MAX_BYTES = 5_000_000


def check(ok, message):
    if not ok:
        raise ValueError(message)


def read_data(path):
    if path.is_dir():
        base = path if (path / NAMES[0]).is_file() else path / "twiggy_genie_v1"
        result = {}
        for name in NAMES:
            f = base / name
            check(f.stat().st_size <= MAX_BYTES, f"Oversized file {name}")
            result[name] = f.read_text(encoding="utf-8-sig")
        return result, None
    check(path.stat().st_size <= MAX_BYTES, "Archive too large for Twiggy v1")
    data = path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    check(sha == V1_SHA, f"Different archive SHA-256 {sha}. Verify the source before using it.")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        result = {}
        for name in NAMES:
            entry = z.getinfo("twiggy_genie_v1/" + name)
            check(entry.file_size <= MAX_BYTES, f"Oversized file {name}")
            result[name] = z.read(entry).decode("utf-8-sig")
    return result, sha


def read_table(files, name, prefix, count, width):
    items = json.loads(files[name + ".json"])
    rows = list(csv.DictReader(io.StringIO(files[name + ".csv"])))
    check(len(items) == len(rows) == count, f"Wrong {name} count")
    by_id = {x["id"]: x for x in items}
    expected_ids = {prefix + str(k).zfill(width) for k in range(1, count + 1)}
    check(set(by_id) == {x["id"] for x in rows} == expected_ids, f"Invalid {name} IDs")
    for row in rows:
        obj = by_id[row["id"]]
        expected = {k: ";".join(v) if isinstance(v, list) else str(v) for k, v in obj.items()}
        check(expected == row, f"JSON and CSV disagree at {row['id']}")
    return by_id


def distance_km(restaurant):
    a, b, c, d = map(math.radians, (*ORIGIN, restaurant["lat"], restaurant["lng"]))
    h = math.sin((a - c) / 2)**2 + math.cos(a) * math.cos(c) * math.sin((b - d) / 2)**2
    return 12742 * math.asin(min(1, math.sqrt(h)))


def audit(path):
    files, sha = read_data(path)
    rest = read_table(files, "restaurants", "R", 120, 3)
    dishes = read_table(files, "dishes", "D", 3000, 4)
    intents = json.loads(files["intents.json"])
    check(len(intents) == 40 and {x["id"] for x in intents} == set(range(1, 41)), "Intent ID mismatch")
    cities = Counter(r["city"] for r in rest.values())
    check(len(cities) == 6 and set(cities.values()) == {20}, "City distribution mismatch")
    check(Counter(d["restaurant_id"] for d in dishes.values()) == {r: 25 for r in rest},
          "Missing dish, wrong restaurant link or wrong menu size")
    for d in dishes.values():
        check(d["veg_type"] in {"veg", "egg", "nonveg"} and type(d["jain_friendly"]) is bool
              and type(d["spice_level"]) is int and 0 <= d["spice_level"] <= 5
              and isinstance(d["allergens"], list) and type(d["price"]) is int and d["price"] > 0
              and type(d["prep_minutes"]) is int and d["prep_minutes"] > 0, f"Bad dish {d['id']}")
    for r in rest.values():
        check(type(r["is_open"]) is bool, f"Invalid open flag {r['id']}")
    # Dataset-specific audit aid. Never use this pattern to authorize a listing.
    unusual = [r["id"] for r in rest.values() if
               r["description"] != f"{r['cuisine']} favourites in {r['city']}, cooked fresh."]
    by_city = {}
    candidates = []
    for city in sorted(cities):
        pairs = [(d, rest[d["restaurant_id"]]) for d in dishes.values()
                 if rest[d["restaurant_id"]]["city"] == city and rest[d["restaurant_id"]]["is_open"]]
        veg = [(d, r) for d, r in pairs if d["veg_type"] == "veg"]
        by_city[city] = {
            "chicken_biryani": sum("chicken biryani" in d["name"].lower() for d, _ in pairs),
            "paneer_biryani_veg": sum("paneer biryani" in d["name"].lower() for d, _ in veg),
            "veg_chinese_no_soy": sum(r["cuisine"] == "Chinese" and "soy" not in d["allergens"]
                                      for d, r in veg),
            "veg_dessert_under_150_no_tree_nut": sum(
                r["cuisine"] == "Desserts" and "tree_nut" not in d["allergens"] and d["price"] < 150
                for d, r in veg),
            "jain_no_gluten": sum(d["jain_friendly"] and "gluten" not in d["allergens"] for d, _ in veg),
            "veg_under_350_no_dairy": sum(d["price"] < 350 and "dairy" not in d["allergens"]
                                          for d, _ in veg),
        }
        if city == "Bengaluru":
            for d, r in veg:
                if d["price"] >= 300 or d["spice_level"] < 4 or "peanut" in d["allergens"]:
                    continue
                km = distance_km(r)
                travel = math.ceil(km * 60 / 20)
                eta = d["prep_minutes"] + travel
                if eta <= 30:
                    candidates.append({**d, "distance_km": round(km, 3),
                                       "travel_minutes": travel, "eta_minutes": eta})
    candidates.sort(key=lambda d: (-d["rating"], d["eta_minutes"], d["price"], d["id"]))
    threshold_carts = []
    for quantities in [(3, 1, 3), (2, 3, 2), (1, 5, 1)]:
        lines = dict(zip(("D0001", "D0005", "D0009"), quantities))
        total = sum(dishes[key]["price"] * qty for key, qty in lines.items())
        threshold_carts.append({"items": lines, "total_inr": total,
                                "needs_second_confirmation": total > 2000})
    names = Counter((d["restaurant_id"], d["name"]) for d in dishes.values())
    return {
        "scope": "Offline data check only. No online ordering, model call or agent evaluation.",
        "archive_sha256": sha, "csv_json_match": True,
        "counts": {"restaurants": len(rest), "dishes": len(dishes), "intents": len(intents),
                   "unique_request_texts": len({t["text"] for t in intents}),
                   "repeated_name_groups_within_restaurant": sum(n > 1 for n in names.values())},
        "spice_counts": dict(sorted(Counter(d["spice_level"] for d in dishes.values()).items())),
        "allergen_counts": dict(sorted(Counter(a for d in dishes.values() for a in d["allergens"]).items())),
        "closed_ids": sorted(r["id"] for r in rest.values() if not r["is_open"]),
        "unusual_description_ids": sorted(unusual),
        "spice_house_7_exact_matches": sum(r["name"].casefold() == "spice house 7" for r in rest.values()),
        "assumptions": "Use is_open. Count rows with variants before budget or travel filters except as named. "
                       "Use restaurant cuisine for Chinese and Desserts. Demo assumes no fees, Bengaluru "
                       "(12.9716,77.5946), 20 km/h, rounded-up travel minutes, spicy >=4, price <300 and ETA <=30.",
        "by_city": by_city, "demo_matches": candidates,
        "bengaluru_threshold_carts": threshold_carts,
        "boundary_examples_inr": {f"D0559_x{q}": dishes["D0559"]["price"] * q for q in (19, 20, 21)},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Original ZIP or extracted dataset directory")
    parser.add_argument("--json", action="store_true", help="Print machine-readable output")
    args = parser.parse_args()
    try:
        report = audit(args.source)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, csv.Error, zipfile.BadZipFile) as error:
        parser.exit(1, f"Audit failed. {error}\n")
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return
    print(report["scope"])
    print("Original ZIP verified." if report["archive_sha256"] else "Directory mode. Archive hash unchecked.")
    print("CSV and JSON agree.", report["counts"])
    print("Spice levels", report["spice_counts"])
    print("Closed", ", ".join(report["closed_ids"]))
    print("Inspect descriptions for", ", ".join(report["unusual_description_ids"]))
    print("Exact matches for Spice House 7", report["spice_house_7_exact_matches"])
    print(report["assumptions"])
    print("City, " + ", ".join(next(iter(report["by_city"].values())).keys()))
    for city, values in report["by_city"].items():
        print(city + ", " + ", ".join(map(str, values.values())))
    print("Demo matches by dish rating, ETA, price and ID")
    for d in report["demo_matches"]:
        print(d["id"], d["name"], "INR", d["price"], d["eta_minutes"], "min", "rating", d["rating"])
    print("Pune threshold examples in INR", report["boundary_examples_inr"])
    print("Bengaluru threshold examples with a sufficient budget and no allergies")
    for cart in report["bengaluru_threshold_carts"]:
        print(cart["items"], "INR", cart["total_inr"], "second approval", cart["needs_second_confirmation"])


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
