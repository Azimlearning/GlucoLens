# Local Malaysian-dish classifier

GlucoLens's core job is to turn a photo of a Malaysian meal into Malaysian-specific nutrition analytics.
That only works if the dish is recognised as the **whole Malaysian dish**: a plate of nasi lemak must be
"Nasi Lemak" (a `nutrition_db.json` entry with its own carbs, GI and sodium), not "coconut rice + sambal".

Free vision LLMs (the backend now uses OpenRouter models) are weak on Malaysian food and sometimes
unavailable. So the vision agent pairs the LLM with a small image classifier that runs locally on the CPU:

- it gives the LLM its top-3 guesses for the main dish, as hints;
- it maps the LLM's wording back onto exact `nutrition_db.json` names;
- it still recognises the dish when the LLM is down, rate-limited, times out or returns nothing.

| | |
|---|---|
| Model | EfficientNet-B0 (ImageNet weights, torchvision), fine-tuned; ONNX, ~16 MB |
| Runtime | `onnxruntime` CPU + Pillow + numpy (no torch in the backend) |
| Code | `backend/tools/food_classifier.py`, `backend/agents/vision_agent.py` |
| Artefacts | `backend/tools/food_model/{malaysian_food.onnx, labels.json, model_meta.json}` |
| Training | `ml/prepare_dataset.py`, `ml/train_food_classifier.py`, results in `ml/results.md` |

---

## How the vision agent uses it

```
photo ─┬─> local classifier (≤5 s budget, ~30 ms typical) ──> top-3 DB dish names + "other" probability
       │                                                         │
       └─> vision LLM, prompt carries the top-3 as hints <───────┘
                 │
     ┌───────────┴──────────────────────────────────────────────────────────┐
     │ LLM answered with items                │ LLM failed / timed out / empty │
     │  - names that clearly match a candidate│  - local top-1 ≥ fallback_threshold
     │    are renamed to the DB name          │    AND > P(other)?            │
     │  - LLM agrees with local top-1         │      yes -> one whole-dish item,│
     │      -> "gpt4v+local"                  │             "local_model"      │
     │  - otherwise "gpt4v" / "gpt4v+tavily"  │      no  -> "error" / no food  │
     └────────────────────────────────────────┴────────────────────────────────┘
```

| Path | `recognition_method` | What happens |
|---|---|---|
| LLM main dish = local top-1 | `gpt4v+local` | Item renamed to the DB name if needed (`llm_name` keeps the LLM's wording), confidence raised to max(LLM, local), `verification = "local_model_agrees"`, skipped by the Tavily check. |
| LLM disagrees or local has no candidates | `gpt4v` / `gpt4v+tavily` | Unchanged behaviour. Candidates that clearly match an item still rename it. |
| LLM down, timed out or empty, local confident | `local_model` | One whole-dish item: DB name, default portion by DB category (`CATEGORY_PORTION_G`, else `PORTION_DEFAULTS_G`), region `MY`, `needs_user_confirmation = true` with reason `local_model_only`. Not cached, so a re-upload retries the LLM. |
| LLM down, local unsure | `error` | Unchanged error response (now also carries `local_candidates`). |
| MyDietCam licensed | `mydietcam` | `lookup_mydietcam_model()` still takes precedence; the stub is unchanged. |

Every vision output carries `local_candidates` (`[{name, confidence}]`, may be empty).

**Hint rules** (`VISION_LOCAL_HINT` in `backend/tools/prompts.py`): only candidates with confidence ≥ 0.10 are
shown; the LLM must use the exact name if the main dish is one of them, ignore them otherwise, never add a
dish because it is hinted, and still list every separately served item (sides, extra protein, drinks).

**Name mapping** (`food_classifier.canonical_name`): an LLM name maps to a candidate when it equals the DB
name or an alias, or when every word of a multi-word name/alias appears in it ("Hainanese Chicken Rice" →
Nasi Ayam, "Coconut rice with sambal" → Nasi Lemak). Single-word aliases ("rendang") must match exactly.

**Timing** (vision node budget `VISION_NODE_TIMEOUT_S` = 40 s): the classifier runs first (≤5 s, normally
~30 ms after the first call loads the session). The LLM is then awaited for
`min(OPENAI_VISION_BUDGET_S + 2, VISION_NODE_TIMEOUT_S − 4 − time already spent)` (34 s with the defaults),
so the local fallback always returns inside the node budget.

---

## Data sources and licences

Downloaded files live in `ml/data/` (gitignored), one folder per source. They are treated as untrusted: only
image bytes are read (Pillow), with `python -I`; nothing from them is executed.

| Source | Use | Licence | Notes |
|---|---|---|---|
| [codeazura666/malaysian-food-dataset](https://github.com/codeazura666/malaysian-food-dataset) | **Training** (21 catalogue classes + Malaysian part of `other`) | Per-image free licences from Wikimedia Commons: CC BY-SA 4.0 (510), CC BY-SA 3.0 (170), CC BY-SA 2.0 (123), CC0 (81), CC BY 2.0 (68), CC BY 4.0 (64), CC BY 3.0 (53), Public domain (25), GFDL (19), other CC BY/BY-SA (14). Author, source URL and licence of every photo are in the dataset's `CREDITS.csv`. | 1,127 hand-checked photos, 48 dishes. Only model weights are committed, not the photos. Attribution for CC BY / BY-SA photos is via that `CREDITS.csv`. |
| [Food-101](https://huggingface.co/datasets/ethz/food101) (`ethz/food101`, validation shard 0) | **Training**, `other` class only (256 images) | Research dataset; images originally from foodspotting.com, no explicit licence on the HF card ("unknown"). | Used only as negatives so the model doesn't force non-Malaysian food into a Malaysian label. Shard 0 is label-sorted, so it covers 32 classes (pizza, hamburger, ramen, pad thai, sashimi, salads, cakes...). `fried_rice` and `chicken_wings` are excluded because they look like catalogue dishes. Not redistributed. |
| [mohdsubhi/myFood11](https://github.com/mohdsubhi/myFood11) | **Evaluation only** (out-of-distribution check) | No licence; README says images were "collected from internet sources". | Never trained on. 40 images each of Nasi Goreng, Ayam Goreng, Laksa, Mee Goreng, Curry Puff (→ Karipap) plus 40 burger/pizza/steak/fries as `other`. Rice and boiled eggs were not used (no matching model class). |
| [jackgoh/whatfood](https://github.com/jackgoh/whatfood) (MYFOOD-100) | **Not used** | README: "Due to copyright of my university, I'm not allow to share". | The images are not downloadable. |
| Roboflow "Malaysian Food Recognition 2" | **Not used** | CC BY 4.0 | Needs a Roboflow account/API key and is a detection set; skipped for time. A good candidate for the next round. |
| Kaggle | **Not used** | — | Searched; the only Malaysian food image set found was a 1.25 GB kuih set (labelled Apache 2.0, provenance unclear) whose only catalogue overlap is Kuih Lapis. |

Wikimedia Commons categories for the thin classes were also checked (Teh tarik, Cendol, Nasi kandar, Char
kway teow, Hokkien mee...): they hold only 0-30 files each, and the curated set already took the usable ones.

---

## Label space

Classes are `nutrition_db.json` dish names, matched exactly (the nutrition agent matches on them), plus
`other`. The list is in `backend/tools/food_model/labels.json`.

| Model class (DB name) | Source folder(s) | Images |
|---|---|---:|
| Ais Kacang | ais_kacang | 10 |
| Ayam Goreng | ayam_goreng | 20 |
| Cendol | cendol | 14 |
| Char Kway Teow | char_kway_teow | 18 |
| Daging Rendang | rendang | 22 |
| Hokkien Mee | prawn_mee (Penang "Hokkien mee"; DB alias "hokkien prawn mee") | 12 |
| Ikan Bakar | ikan_bakar | 31 |
| Karipap | curry_puff | 17 |
| Laksa | laksa | 63 |
| Mee Goreng | mee_goreng | 16 |
| Nasi Ayam | hainanese_chicken_rice | 63 |
| Nasi Briyani | nasi_briyani | 34 |
| Nasi Goreng | nasi_goreng | 71 |
| Nasi Kandar | nasi_kandar | 11 |
| Nasi Lemak | nasi_lemak | 74 |
| Pisang Goreng | pisang_goreng | 12 |
| Roti Canai | roti_canai | 18 |
| Roti Telur | murtabak (DB alias "murtabak") | 17 |
| Satay | satay | 95 |
| Teh Tarik | teh_tarik | 10 |
| Wantan Mee | wonton_mee | 59 |
| other | 26 Malaysian dishes not in the DB × 8 photos (208) + Food-101 sample (256) | 464 |

Decisions:
- **Kept thin classes (10-14 photos)**: Ais Kacang, Teh Tarik, Nasi Kandar, Pisang Goreng, Hokkien Mee,
  Cendol. They are common, visually distinctive dishes, and with augmentation plus inverse-sqrt class
  weights they train usefully; per-class test numbers on 2 images each are noisy, see `ml/results.md`.
  No class was dropped for size.
- **Dropped**: `kek_lapis` (15 photos). Sarawak kek lapis is a butter layer cake; the DB's Kuih Lapis is a
  steamed rice-flour kuih with very different nutrition, so mapping one to the other would be wrong.
- **Malaysian dishes missing from the DB** (apam balik, bak kut teh, chee cheong fun, kolo mee, nasi kerabu,
  roti jala, soto ayam, thosai, yong tau foo and 17 more) go into `other`, so the model learns "Malaysian, but
  not a catalogue dish" rather than forcing them onto the nearest catalogue dish. None was added to
  `nutrition_db.json`: that needs per-100 g values from MyFCD or published data, which were not verified in
  this pass. Candidates with enough photos to become classes once values are sourced: thosai (44),
  chee cheong fun (32), putu mayam (28), soto ayam (23).
- **DB dishes with no training photos** (Nasi Putih, Nasi Merah, Kangkung Belacan, Sayur Campur, Telur Dadar,
  Bihun Goreng, Curry Mee, Kuih Lapis, Milo Ais, Sup Tulang, Tempe/Tauhu Goreng, Dal Curry, Bubur Nasi, Oat
  Porridge, Sambal Udang, Masak Lemak Cili Api, Ikan Goreng, Kacang Goreng, Timun, Ikan Bilis Goreng, Sambal)
  are recognised by the LLM only.

---

## Training recipe

`ml/train_food_classifier.py` (seeded; all knobs are CLI flags):

- Stratified split per class: 15 % test, 15 % val (minimum 2 each), rest train.
- Augmentation: RandomResizedCrop(224, scale 0.45-1), horizontal flip, rotation ±15° (p 0.3), colour jitter,
  random erasing. Eval: resize 256, centre crop 224, ImageNet mean/std.
- Loss: cross-entropy with inverse-sqrt class weights and label smoothing 0.1.
- Phase 1: backbone frozen, head only (AdamW, one-cycle LR 2e-3). Phase 2: last 3 EfficientNet stages
  unfrozen (one-cycle LR 4e-4); BatchNorm stats stay frozen in the frozen stages. Best epoch by val top-1.
- Fallback threshold: the smallest top-1 confidence (floor 0.40) at which catalogue predictions on the val
  set are ≥ 90 % correct; stored in `model_meta.json` as `fallback_threshold`.
- Export: ONNX opset 17 with a dynamic batch axis; softmax parity with PyTorch is checked on the test images.

---

## Results

Full report: `ml/results.md` (per-class table, confusions, training curve). Seed 42, 22 epochs on CPU in 18.4 min.

| Metric | Value |
|---|---|
| Held-out test top-1 / top-3 (175 images, 22 classes) | **74.9 % / 90.9 %** |
| Same test set through the backend's Pillow preprocessing | 74.3 % top-1; same top-1 as the training pipeline on 99.4 % of images |
| Out-of-distribution, myFood11 (240 images, never trained on) | 66.2 % / 93.3 % |
| LLM-down fallback threshold (`fallback_threshold`) | 0.55: catalogue predictions above it were 93.6 % correct on val, covering 47.5 % of them |
| ONNX size / parity with PyTorch | 16.1 MB / max softmax difference 2.5e-6 |
| CPU latency in the backend (decode + preprocess + infer) | ~11 ms per image steady state; ~0.4 s on the first call (session load) |

Strong classes (test top-1 ≥ 85 %): Nasi Lemak, Satay, Laksa, Wantan Mee, Roti Canai, Roti Telur, Teh Tarik,
Ayam Goreng, Mee Goreng, Ais Kacang (the last four on only 2-3 test images each). Weak: Char Kway Teow and
Karipap (33 %, 3 test images each), Cendol, Hokkien Mee, Nasi Kandar, Pisang Goreng (1 of 2).

Worst confusions: non-catalogue food (`other`) predicted as Wantan Mee (4), Ayam Goreng (4) or Satay (3);
Karipap → other (2); Nasi Goreng ↔ Nasi Briyani (2). On myFood11 the main failure is recall, not wrong dishes:
Karipap and Mee Goreng photos often fall into `other` (15 and 14 of 40), and fried chicken is confused with
rendang (9 of 40). Falling into `other` is the safe failure: the LLM then decides alone.

The two committed fixtures classify correctly through the backend: `nasi_lemak.jpg` → Nasi Lemak 0.73,
`satay.jpg` → Satay 0.96.

---

## How to retrain

```bash
# 1. Training venv (CPU only, kept out of the backend venv)
py -3.13 -m venv ml/.venv-train
ml/.venv-train/Scripts/python -m pip install -r ml/requirements-train.txt

# 2. Data (each source in its own folder under ml/data/, which is gitignored)
mkdir -p ml/data/codeazura ml/data/food101 ml/data/myfood11
curl -fL -o ml/data/codeazura/main.zip https://codeload.github.com/codeazura666/malaysian-food-dataset/zip/refs/heads/main
curl -fL -o ml/data/myfood11/main.zip  https://codeload.github.com/mohdsubhi/myFood11/zip/refs/heads/master
curl -fL -C - -o ml/data/food101/validation-0.parquet \
  https://huggingface.co/api/datasets/ethz/food101/parquet/default/validation/0.parquet   # 422,634,283 bytes
(cd ml/data/codeazura && unzip -tq main.zip && unzip -q main.zip)
(cd ml/data/myfood11 && unzip -tq main.zip && unzip -q main.zip)

# 3. Prepare (reads image bytes only; -I = isolated mode)
ml/.venv-train/Scripts/python -I ml/prepare_dataset.py \
  --codeazura ml/data/codeazura/malaysian-food-dataset-main \
  --food101-parquet ml/data/food101/validation-0.parquet --food101-per-class 8 \
  --myfood11 ml/data/myfood11/myFood11-master --out ml/data/prepared

# 4. Train + evaluate + export (about 30 min on an 8-thread CPU)
ml/.venv-train/Scripts/python -I ml/train_food_classifier.py \
  --data ml/data/prepared/train_pool --eval-dir ml/data/prepared/eval_myfood11 \
  --run-dir ml/runs/effb0 --head-epochs 8 --ft-epochs 14 --unfreeze 3

# 5. Check the backend still passes
.venv/Scripts/python -m pip install -r backend/requirements.txt
.venv/Scripts/python -m pytest backend/tests -q
```

To add a dish: put its photos in a folder, map the folder to the exact `nutrition_db.json` name in
`CODEAZURA_TO_DB` (or add a new source block in `prepare_dataset.py`), and retrain. If the dish is not in the
DB yet, add it there first with cited per-100 g values.

---

## Limitations

- **Single label.** The classifier names one dish per photo. Multi-dish plates (nasi campur, a meal with a
  separate drink) rely on the LLM to list every item; the local-only fallback returns just the main dish.
- **Small, web-sourced training set** (1,151 images; 10-95 per class). Wikimedia photos are often
  well-lit and plated; real hawker photos from a phone are messier. The myFood11 out-of-distribution numbers
  in `ml/results.md` are the better guide to real-world accuracy.
- **Coverage**: 21 of the 43 DB dishes. The rest are LLM-only (see "Label space").
- **Portions in the local-only path are defaults**, not estimated from the photo, so those items are always
  flagged for the patient to confirm.
- **Food-101 negatives cover 32 mostly Western classes**, so unusual non-Malaysian dishes can still be pulled
  towards a Malaysian label; the "must beat P(other)" rule and the threshold limit the damage.

## Relation to the MyDietCam hook

`lookup_mydietcam_model()` in the vision agent is the production hook for MyDietCam (Prof Moy Foong Ming, Universiti Malaya), a licensed
model trained on much larger local datasets. It is untouched and still returns `None` until the licence is in
place. The local classifier is a separate tool, GlucoLens's own open-data model: when MyDietCam is enabled it
takes precedence; until then the local classifier provides offline recognition and hints for the LLM.
