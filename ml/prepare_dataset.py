"""
Build the GlucoLens Malaysian-dish training folder from downloaded (untrusted) sources.

Reads image bytes only: nothing from the downloads is executed. Run with `python -I`.

    ml/.venv-train/Scripts/python -I ml/prepare_dataset.py \
        --codeazura ml/data/codeazura/malaysian-food-dataset-main \
        --food101-parquet ml/data/food101/validation-0.parquet \
        --myfood11 ml/data/myfood11/myFood11-master \
        --out ml/data/prepared

Output:
    <out>/train_pool/<label_slug>/*.jpg     images for train/val/test (split later, stratified)
    <out>/eval_myfood11/<label_slug>/*.jpg  out-of-distribution evaluation only (never trained on)
    <out>/manifest.json                     label list, per-class counts, dropped classes, sources
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import random
import re
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image, ImageOps

# codeazura folder -> nutrition_db.json dish name (must match the DB exactly).
# Folders that are not listed are Malaysian dishes missing from the DB: they become
# part of the "other" class so the model learns "Malaysian, but not a catalogue dish".
CODEAZURA_TO_DB: dict[str, str] = {
    "nasi_lemak": "Nasi Lemak",
    "rendang": "Daging Rendang",
    "satay": "Satay",
    "roti_canai": "Roti Canai",
    "laksa": "Laksa",
    "char_kway_teow": "Char Kway Teow",
    "hainanese_chicken_rice": "Nasi Ayam",
    "nasi_goreng": "Nasi Goreng",
    "cendol": "Cendol",
    "teh_tarik": "Teh Tarik",
    "ais_kacang": "Ais Kacang",
    "wonton_mee": "Wantan Mee",
    "murtabak": "Roti Telur",        # DB alias: murtabak
    "mee_goreng": "Mee Goreng",
    "pisang_goreng": "Pisang Goreng",
    "curry_puff": "Karipap",
    "nasi_kandar": "Nasi Kandar",
    "prawn_mee": "Hokkien Mee",      # DB alias: hokkien prawn mee (Penang naming)
    "nasi_briyani": "Nasi Briyani",
    "ikan_bakar": "Ikan Bakar",
    "ayam_goreng": "Ayam Goreng",
}
# Deliberately NOT mapped: kek_lapis (Sarawak butter layer cake) is a different food from
# the DB's Kuih Lapis (steamed rice-flour kuih) with very different nutrition.

# myFood11 numbered folders -> DB name (evaluation only; licence unclear, see docs/Food_Model.md).
MYFOOD11_TO_DB: dict[str, str] = {
    "6": "Nasi Goreng",
    "7": "Ayam Goreng",
    "8": "Laksa",
    "9": "Mee Goreng",
    "10": "Karipap",
    "2": "other",   # burger
    "3": "other",   # pizza
    "4": "other",   # steak
    "5": "other",   # fries
}

# Food-101 classes excluded from "other" because they look like (or are) catalogue dishes.
FOOD101_EXCLUDE = {"fried_rice", "chicken_wings"}
OTHER = "other"
MIN_SIDE_PX = 160
MAX_SIDE_PX = 448
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def slug(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")


def load_clean(raw: bytes) -> Image.Image | None:
    """Decode, fix EXIF rotation, convert to RGB, downscale. None if unusable."""
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        img = ImageOps.exif_transpose(img).convert("RGB")
    except Exception:  # noqa: BLE001 — corrupt or unsupported file
        return None
    if min(img.size) < MIN_SIDE_PX:
        return None
    img.thumbnail((MAX_SIDE_PX, MAX_SIDE_PX))
    return img


def save(img: Image.Image, dest_dir: Path, name: str) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    img.save(dest_dir / f"{name}.jpg", format="JPEG", quality=90)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--codeazura", type=Path, required=True)
    ap.add_argument("--food101-parquet", type=Path, default=None)
    ap.add_argument("--food101-per-class", type=int, default=4,
                    help="images sampled per Food-101 class for the 'other' class")
    ap.add_argument("--malaysian-other-per-class", type=int, default=8,
                    help="max images per unmapped codeazura dish that go into 'other'")
    ap.add_argument("--myfood11", type=Path, default=None)
    ap.add_argument("--myfood11-per-class", type=int, default=40)
    ap.add_argument("--min-images", type=int, default=10,
                    help="drop catalogue classes with fewer clean images than this")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    pool = args.out / "train_pool"
    seen_hashes: set[str] = set()
    counts: Counter[str] = Counter()
    rejected: Counter[str] = Counter()
    other_sources: Counter[str] = Counter()

    # --- 1. codeazura (Wikimedia Commons, free licences) -------------------------------
    by_label: dict[str, list[tuple[str, Image.Image]]] = defaultdict(list)
    for folder in sorted(p for p in args.codeazura.iterdir() if p.is_dir()):
        files = sorted(f for f in folder.iterdir() if f.suffix.lower() in IMAGE_EXT)
        label = CODEAZURA_TO_DB.get(folder.name)
        if label is None:
            if folder.name == "kek_lapis":
                rejected["kek_lapis (not the DB's Kuih Lapis)"] += len(files)
                continue
            rng.shuffle(files)
            files = files[: args.malaysian_other_per_class]
        for f in files:
            raw = f.read_bytes()
            h = hashlib.sha256(raw).hexdigest()
            if h in seen_hashes:
                rejected["duplicate"] += 1
                continue
            img = load_clean(raw)
            if img is None:
                rejected["unreadable_or_tiny"] += 1
                continue
            seen_hashes.add(h)
            if label is None:
                by_label[OTHER].append((f"my_{folder.name}_{f.stem}", img))
                other_sources[f"codeazura:{folder.name}"] += 1
            else:
                by_label[label].append((f"{folder.name}_{f.stem}", img))

    dropped: dict[str, int] = {}
    for label, items in sorted(by_label.items()):
        if label != OTHER and len(items) < args.min_images:
            dropped[label] = len(items)
            continue
        for name, img in items:
            save(img, pool / slug(label), name)
            counts[label] += 1

    # --- 2. Food-101 sample -> "other" -----------------------------------------------
    if args.food101_parquet:
        import pyarrow.parquet as pq

        table = pq.read_table(args.food101_parquet)
        label_names = None
        try:
            feat = json.loads(table.schema.metadata[b"huggingface"])["info"]["features"]["label"]
            label_names = feat["names"]
        except Exception:  # noqa: BLE001
            pass
        labels = table.column("label").to_pylist()
        idx_by_class: dict[int, list[int]] = defaultdict(list)
        for i, lab in enumerate(labels):
            idx_by_class[lab].append(i)
        images = table.column("image")
        for lab, idxs in sorted(idx_by_class.items()):
            cname = label_names[lab] if label_names else str(lab)
            if cname in FOOD101_EXCLUDE:
                continue
            rng.shuffle(idxs)
            taken = 0
            for i in idxs:
                if taken >= args.food101_per_class:
                    break
                cell = images[i].as_py()
                raw = cell.get("bytes") if isinstance(cell, dict) else None
                if not raw:
                    continue
                img = load_clean(raw)
                if img is None:
                    continue
                save(img, pool / OTHER, f"f101_{cname}_{i}")
                counts[OTHER] += 1
                other_sources["food101"] += 1
                taken += 1

    # --- 3. myFood11 -> evaluation-only folder ----------------------------------------
    eval_counts: Counter[str] = Counter()
    if args.myfood11:
        for folder_name, label in MYFOOD11_TO_DB.items():
            folder = args.myfood11 / folder_name
            if not folder.is_dir():
                continue
            files = sorted(f for f in folder.rglob("*") if f.suffix.lower() in IMAGE_EXT)
            rng.shuffle(files)
            per = args.myfood11_per_class if label != OTHER else args.myfood11_per_class // 4
            taken = 0
            for f in files:
                if taken >= per:
                    break
                img = load_clean(f.read_bytes())
                if img is None:
                    continue
                save(img, args.out / "eval_myfood11" / slug(label), f"mf11_{folder_name}_{f.stem}")
                eval_counts[label] += 1
                taken += 1

    labels_sorted = sorted(l for l in counts if l != OTHER) + ([OTHER] if counts[OTHER] else [])
    manifest = {
        "labels": labels_sorted,
        "slugs": {l: slug(l) for l in labels_sorted},
        "counts": {l: counts[l] for l in labels_sorted},
        "dropped_classes": dropped,
        "rejected": dict(rejected),
        "other_sources": dict(other_sources),
        "eval_myfood11_counts": dict(eval_counts),
        "seed": args.seed,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
