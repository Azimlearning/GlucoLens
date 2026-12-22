"""
Train the GlucoLens Malaysian-dish classifier on CPU, evaluate it, and export it to ONNX.

Transfer learning from an ImageNet backbone (EfficientNet-B0 by default):
  phase 1: backbone frozen, train the new classification head;
  phase 2: unfreeze the last backbone stages and fine-tune with a lower learning rate.
The best epoch (validation top-1) is kept. Everything is seeded, so a rerun with the same
arguments on the same data gives the same split and (up to CPU float noise) the same model.

    ml/.venv-train/Scripts/python -I ml/train_food_classifier.py \
        --data ml/data/prepared/train_pool \
        --eval-dir ml/data/prepared/eval_myfood11 \
        --run-dir ml/runs/effb0

Outputs:
    backend/tools/food_model/malaysian_food.onnx   (logits; softmax is applied by the backend)
    backend/tools/food_model/labels.json           index -> nutrition_db.json dish name (+ "other")
    backend/tools/food_model/model_meta.json       preprocessing, fallback threshold, metrics
    ml/results.md                                  held-out test report
    <run-dir>/best.pt, <run-dir>/history.json
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import random
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

REPO = Path(__file__).resolve().parent.parent
OTHER = "other"
MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


# === Reproducibility ===

def seed_everything(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.use_deterministic_algorithms(False)  # some CPU kernels have no deterministic variant


# === Data ===

def load_manifest(data_dir: Path) -> dict:
    path = data_dir.parent / "manifest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def discover(data_dir: Path, manifest: dict) -> tuple[list[str], dict[str, list[Path]]]:
    """Class folders -> DB names (via the manifest's slug map; folder name otherwise)."""
    slug_to_label = {v: k for k, v in manifest.get("slugs", {}).items()}
    files: dict[str, list[Path]] = {}
    for d in sorted(p for p in data_dir.iterdir() if p.is_dir()):
        label = slug_to_label.get(d.name, d.name)
        imgs = sorted(d.glob("*.jpg"))
        if imgs:
            files[label] = imgs
    labels = sorted(l for l in files if l != OTHER) + ([OTHER] if OTHER in files else [])
    return labels, files


def stratified_split(files: dict[str, list[Path]], labels: list[str], val_frac: float,
                     test_frac: float, seed: int) -> dict[str, list[tuple[Path, int]]]:
    rng = random.Random(seed)
    split: dict[str, list[tuple[Path, int]]] = {"train": [], "val": [], "test": []}
    for idx, label in enumerate(labels):
        items = list(files[label])
        rng.shuffle(items)
        n = len(items)
        n_test = max(2, round(n * test_frac))
        n_val = max(2, round(n * val_frac))
        split["test"] += [(p, idx) for p in items[:n_test]]
        split["val"] += [(p, idx) for p in items[n_test:n_test + n_val]]
        split["train"] += [(p, idx) for p in items[n_test + n_val:]]
    return split


class ImageList(Dataset):
    """Holds decoded images in memory (the prepared set is small and already downscaled)."""

    def __init__(self, items: list[tuple[Path, int]], tf: transforms.Compose):
        self.items = items
        self.tf = tf
        self.cache = [Image.open(p).convert("RGB") for p, _ in items]

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, i: int):
        return self.tf(self.cache[i]), self.items[i][1]


def build_transforms(size: int) -> tuple[transforms.Compose, transforms.Compose]:
    resize = int(round(size / 0.875))
    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(size, scale=(0.45, 1.0), ratio=(0.75, 1.33)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomApply([transforms.RandomRotation(15)], p=0.3),
        transforms.ColorJitter(0.25, 0.25, 0.2, 0.03),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
        transforms.RandomErasing(p=0.15, scale=(0.02, 0.12)),
    ])
    eval_tf = transforms.Compose([
        transforms.Resize(resize),
        transforms.CenterCrop(size),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])
    return train_tf, eval_tf


# === Model ===

def build_model(arch: str, n_classes: int, dropout: float) -> tuple[nn.Module, list[nn.Module]]:
    """Returns (model, backbone stages in order) so phase 2 can unfreeze the last ones."""
    if arch == "efficientnet_b0":
        m = models.efficientnet_b0(weights=models.EfficientNet_B0_Weights.IMAGENET1K_V1)
        m.classifier = nn.Sequential(nn.Dropout(dropout), nn.Linear(m.classifier[1].in_features, n_classes))
        stages = list(m.features)
    elif arch == "mobilenet_v3_large":
        m = models.mobilenet_v3_large(weights=models.MobileNet_V3_Large_Weights.IMAGENET1K_V2)
        m.classifier[-1] = nn.Linear(m.classifier[-1].in_features, n_classes)
        m.classifier[-2] = nn.Dropout(dropout)
        stages = list(m.features)
    else:
        raise ValueError(f"unknown arch {arch}")
    return m, stages


def set_trainable(model: nn.Module, stages: list[nn.Module], unfreeze_last: int) -> None:
    for p in model.parameters():
        p.requires_grad = False
    for p in model.classifier.parameters():
        p.requires_grad = True
    for st in stages[len(stages) - unfreeze_last:] if unfreeze_last > 0 else []:
        for p in st.parameters():
            p.requires_grad = True


def freeze_frozen_bn(model: nn.Module) -> None:
    """Keep BatchNorm running stats fixed in frozen parts (tiny batches would wreck them)."""
    for mod in model.modules():
        if isinstance(mod, nn.BatchNorm2d) and not any(p.requires_grad for p in mod.parameters()):
            mod.eval()


# === Train / eval ===

def run_epoch(model, loader, criterion, optimizer=None, scheduler=None) -> tuple[float, float]:
    train = optimizer is not None
    model.train(train)
    if train:
        freeze_frozen_bn(model)
    total, correct, loss_sum = 0, 0, 0.0
    with torch.set_grad_enabled(train):
        for x, y in loader:
            logits = model(x)
            loss = criterion(logits, y)
            if train:
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                optimizer.step()
                if scheduler is not None:
                    scheduler.step()
            loss_sum += loss.item() * len(y)
            correct += (logits.argmax(1) == y).sum().item()
            total += len(y)
    return loss_sum / max(total, 1), correct / max(total, 1)


@torch.no_grad()
def predict(model, loader) -> tuple[np.ndarray, np.ndarray]:
    model.eval()
    probs, ys = [], []
    for x, y in loader:
        probs.append(torch.softmax(model(x), 1).numpy())
        ys.append(y.numpy())
    return np.concatenate(probs), np.concatenate(ys)


def metrics(probs: np.ndarray, ys: np.ndarray, labels: list[str]) -> dict:
    top1 = probs.argmax(1)
    top3 = np.argsort(-probs, 1)[:, :3]
    per_class: dict[str, dict] = {}
    for i, l in enumerate(labels):
        mask = ys == i
        if mask.sum():
            per_class[l] = {"n": int(mask.sum()), "top1": float((top1[mask] == i).mean()),
                            "top3": float(np.any(top3[mask] == i, 1).mean())}
    conf = Counter((labels[t], labels[p]) for t, p in zip(ys, top1) if t != p)
    return {
        "n": int(len(ys)),
        "top1": float((top1 == ys).mean()),
        "top3": float(np.any(top3 == ys[:, None], 1).mean()),
        "per_class": per_class,
        "confusions": [{"true": t, "pred": p, "count": c} for (t, p), c in conf.most_common(12)],
    }


def tune_threshold(probs: np.ndarray, ys: np.ndarray, labels: list[str], target_precision: float,
                   min_threshold: float) -> dict:
    """Smallest top-1 confidence (>= min_threshold) at which a catalogue (non-other) prediction
    is right at least `target_precision` of the time on the validation set. Used by the
    backend's LLM-down fallback. The floor guards against a small, noisy validation set."""
    other_idx = labels.index(OTHER) if OTHER in labels else -1
    top1 = probs.argmax(1)
    conf = probs.max(1)
    keep = top1 != other_idx
    best = {"threshold": 0.9, "precision": None, "coverage": 0.0}
    for t in np.arange(min_threshold, 0.96, 0.05):
        sel = keep & (conf >= t)
        if sel.sum() < 5:
            continue
        prec = float((top1[sel] == ys[sel]).mean())
        if prec >= target_precision:
            best = {"threshold": round(float(t), 2), "precision": round(prec, 3),
                    "coverage": round(float(sel.sum() / max(keep.sum(), 1)), 3)}
            break
    return best


def eval_ood(model, eval_dir: Path, labels: list[str], manifest: dict, eval_tf) -> dict | None:
    if not eval_dir or not eval_dir.is_dir():
        return None
    slug_to_label = {v: k for k, v in manifest.get("slugs", {}).items()}
    items = []
    for d in sorted(p for p in eval_dir.iterdir() if p.is_dir()):
        label = slug_to_label.get(d.name, d.name)
        if label in labels:
            items += [(p, labels.index(label)) for p in sorted(d.glob("*.jpg"))]
    if not items:
        return None
    probs, ys = predict(model, DataLoader(ImageList(items, eval_tf), batch_size=32))
    return metrics(probs, ys, labels)


# === Export ===

def export_onnx(model: nn.Module, size: int, path: Path) -> None:
    model.eval()
    path.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.zeros(1, 3, size, size)
    kwargs = dict(input_names=["input"], output_names=["logits"],
                  dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}}, opset_version=17)
    try:
        torch.onnx.export(model, dummy, str(path), dynamo=False, **kwargs)
    except TypeError:  # older torch without the dynamo flag
        torch.onnx.export(model, dummy, str(path), **kwargs)


def verify_onnx(model: nn.Module, path: Path, loader: DataLoader, n_batches: int = 1) -> float:
    import onnxruntime as ort

    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    model.eval()
    worst = 0.0
    with torch.no_grad():
        for b, (x, _) in enumerate(loader):
            if b >= n_batches:
                break
            ref = torch.softmax(model(x), 1).numpy()
            out = sess.run(None, {"input": x.numpy()})[0]
            got = np.exp(out - out.max(1, keepdims=True))
            got /= got.sum(1, keepdims=True)
            worst = max(worst, float(np.abs(ref - got).max()))
            assert (ref.argmax(1) == got.argmax(1)).all(), "ONNX and PyTorch disagree on top-1"
    return worst


# === Report ===

def write_results(path: Path, args, labels, counts, split_sizes, test, val_thr, ood, history,
                  onnx_mb, onnx_diff, train_s) -> None:
    lines = [
        "# GlucoLens Malaysian dish classifier: results",
        "",
        f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by `ml/train_food_classifier.py`.",
        "",
        "## Setup",
        "",
        f"- Backbone: `{args.arch}` (ImageNet weights), input {args.img_size}px, seed {args.seed}",
        f"- Phase 1 (head only): {args.head_epochs} epochs; phase 2 (last {args.unfreeze} stages unfrozen): {args.ft_epochs} epochs",
        f"- Classes: {len(labels)} ({len(labels) - (1 if OTHER in labels else 0)} catalogue dishes + `other`)",
        f"- Split (stratified, per class): train {split_sizes['train']}, val {split_sizes['val']}, test {split_sizes['test']}",
        f"- CPU training time: {train_s / 60:.1f} min",
        f"- ONNX size: {onnx_mb:.1f} MB; max |softmax diff| vs PyTorch on test images: {onnx_diff:.2e}",
        "",
        "## Held-out test set",
        "",
        f"- **Top-1: {test['top1']:.1%}**  ",
        f"- **Top-3: {test['top3']:.1%}**  ",
        f"- Images: {test['n']}",
        f"- LLM-down fallback threshold (val, catalogue predictions, target precision {args.target_precision:.0%}): "
        f"confidence >= {val_thr['threshold']} (val precision {val_thr['precision']}, coverage {val_thr['coverage']})",
        "",
        "### Per-class accuracy (test)",
        "",
        "| Class | Images (all) | Test n | Top-1 | Top-3 |",
        "|---|---:|---:|---:|---:|",
    ]
    for l in labels:
        pc = test["per_class"].get(l)
        if pc:
            lines.append(f"| {l} | {counts.get(l, 0)} | {pc['n']} | {pc['top1']:.0%} | {pc['top3']:.0%} |")
    lines += ["", "### Worst confusions (test)", "", "| True | Predicted | Count |", "|---|---|---:|"]
    lines += [f"| {c['true']} | {c['pred']} | {c['count']} |" for c in test["confusions"]] or ["| (none) | | |"]
    if ood:
        lines += [
            "",
            "## Out-of-distribution check: myFood11 (evaluation only, never trained on)",
            "",
            f"Different photographers and styles than the training data. Top-1 {ood['top1']:.1%}, "
            f"top-3 {ood['top3']:.1%} on {ood['n']} images.",
            "",
            "| Class | n | Top-1 | Top-3 |",
            "|---|---:|---:|---:|",
        ]
        lines += [f"| {l} | {pc['n']} | {pc['top1']:.0%} | {pc['top3']:.0%} |" for l, pc in ood["per_class"].items()]
        lines += ["", "Most common OOD confusions: " + ", ".join(
            f"{c['true']} -> {c['pred']} ({c['count']})" for c in ood["confusions"][:6])]
    lines += ["", "## Training history (val)", "", "| Epoch | Phase | Train acc | Val acc |", "|---:|---|---:|---:|"]
    lines += [f"| {h['epoch']} | {h['phase']} | {h['train_acc']:.3f} | {h['val_acc']:.3f} |" for h in history]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# === Main ===

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, required=True, help="prepared train_pool folder (one subfolder per class)")
    ap.add_argument("--eval-dir", type=Path, default=None, help="optional out-of-distribution eval folder")
    ap.add_argument("--run-dir", type=Path, default=REPO / "ml" / "runs" / "default")
    ap.add_argument("--model-dir", type=Path, default=REPO / "backend" / "tools" / "food_model")
    ap.add_argument("--results", type=Path, default=REPO / "ml" / "results.md")
    ap.add_argument("--arch", choices=["efficientnet_b0", "mobilenet_v3_large"], default="efficientnet_b0")
    ap.add_argument("--img-size", type=int, default=224)
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--head-epochs", type=int, default=6)
    ap.add_argument("--ft-epochs", type=int, default=10)
    ap.add_argument("--unfreeze", type=int, default=3, help="backbone stages to unfreeze in phase 2")
    ap.add_argument("--head-lr", type=float, default=2e-3)
    ap.add_argument("--ft-lr", type=float, default=4e-4)
    ap.add_argument("--weight-decay", type=float, default=1e-4)
    ap.add_argument("--label-smoothing", type=float, default=0.1)
    ap.add_argument("--dropout", type=float, default=0.3)
    ap.add_argument("--val-frac", type=float, default=0.15)
    ap.add_argument("--test-frac", type=float, default=0.15)
    ap.add_argument("--target-precision", type=float, default=0.9)
    ap.add_argument("--min-threshold", type=float, default=0.4, help="floor for the fallback threshold")
    ap.add_argument("--threads", type=int, default=0, help="torch CPU threads (0 = torch default)")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    seed_everything(args.seed)
    if args.threads:
        torch.set_num_threads(args.threads)
    args.run_dir.mkdir(parents=True, exist_ok=True)

    manifest = load_manifest(args.data)
    labels, files = discover(args.data, manifest)
    counts = {l: len(files[l]) for l in labels}
    split = stratified_split(files, labels, args.val_frac, args.test_frac, args.seed)
    split_sizes = {k: len(v) for k, v in split.items()}
    print(f"{len(labels)} classes; split {split_sizes}", flush=True)

    train_tf, eval_tf = build_transforms(args.img_size)
    g = torch.Generator().manual_seed(args.seed)
    train_dl = DataLoader(ImageList(split["train"], train_tf), batch_size=args.batch_size, shuffle=True, generator=g)
    val_dl = DataLoader(ImageList(split["val"], eval_tf), batch_size=64)
    test_dl = DataLoader(ImageList(split["test"], eval_tf), batch_size=64)

    # Inverse-sqrt class weights: thin classes count more without drowning in noise.
    train_counts = Counter(y for _, y in split["train"])
    w = torch.tensor([1.0 / math.sqrt(train_counts[i]) for i in range(len(labels))])
    w = w / w.mean()
    criterion = nn.CrossEntropyLoss(weight=w, label_smoothing=args.label_smoothing)

    model, stages = build_model(args.arch, len(labels), args.dropout)
    history: list[dict] = []
    best = {"val_acc": -1.0, "state": None, "epoch": 0}
    t0 = time.time()
    epoch = 0

    for phase, n_epochs, lr, unfreeze in (("head", args.head_epochs, args.head_lr, 0),
                                          ("finetune", args.ft_epochs, args.ft_lr, args.unfreeze)):
        if n_epochs <= 0:
            continue
        set_trainable(model, stages, unfreeze)
        params = [p for p in model.parameters() if p.requires_grad]
        opt = torch.optim.AdamW(params, lr=lr, weight_decay=args.weight_decay)
        sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=n_epochs * len(train_dl),
                                                    pct_start=0.15)
        for _ in range(n_epochs):
            epoch += 1
            te = time.time()
            tr_loss, tr_acc = run_epoch(model, train_dl, criterion, opt, sched)
            va_loss, va_acc = run_epoch(model, val_dl, criterion)
            history.append({"epoch": epoch, "phase": phase, "train_loss": round(tr_loss, 4),
                            "train_acc": round(tr_acc, 4), "val_loss": round(va_loss, 4),
                            "val_acc": round(va_acc, 4), "seconds": round(time.time() - te, 1)})
            print(json.dumps(history[-1]), flush=True)
            if va_acc >= best["val_acc"]:
                best = {"val_acc": va_acc, "state": copy.deepcopy(model.state_dict()), "epoch": epoch}
    train_s = time.time() - t0

    model.load_state_dict(best["state"])
    torch.save({"state_dict": best["state"], "labels": labels, "arch": args.arch, "args": vars(args)},
               args.run_dir / "best.pt")
    (args.run_dir / "history.json").write_text(json.dumps(history, indent=2), encoding="utf-8")

    val_probs, val_ys = predict(model, val_dl)
    thr = tune_threshold(val_probs, val_ys, labels, args.target_precision, args.min_threshold)
    test_probs, test_ys = predict(model, test_dl)
    test = metrics(test_probs, test_ys, labels)
    ood = eval_ood(model, args.eval_dir, labels, manifest, eval_tf)
    print(f"best epoch {best['epoch']} val {best['val_acc']:.3f}; test top1 {test['top1']:.3f} "
          f"top3 {test['top3']:.3f}; threshold {thr}", flush=True)

    onnx_path = args.model_dir / "malaysian_food.onnx"
    export_onnx(model, args.img_size, onnx_path)
    onnx_diff = verify_onnx(model, onnx_path, test_dl)
    onnx_mb = onnx_path.stat().st_size / 1e6
    print(f"onnx {onnx_mb:.1f} MB, max softmax diff {onnx_diff:.2e}", flush=True)

    (args.model_dir / "labels.json").write_text(json.dumps({
        "labels": labels,
        "other_label": OTHER if OTHER in labels else None,
        "note": "Index -> nutrition_db.json dish name. 'other' = food not in the catalogue.",
    }, indent=2), encoding="utf-8")
    (args.model_dir / "model_meta.json").write_text(json.dumps({
        "arch": args.arch,
        "input": {"size": args.img_size, "resize": int(round(args.img_size / 0.875)),
                  "crop": "center", "mean": MEAN, "std": STD, "layout": "NCHW", "color": "RGB",
                  "scale": "0-1 then normalize"},
        "output": "logits",
        "fallback_threshold": thr["threshold"],
        "fallback_threshold_val": thr,
        "metrics": {"test_top1": round(test["top1"], 4), "test_top3": round(test["top3"], 4),
                    "test_n": test["n"], "best_epoch": best["epoch"], "val_top1": round(best["val_acc"], 4),
                    "ood_myfood11_top1": round(ood["top1"], 4) if ood else None},
        "class_counts": counts,
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "seed": args.seed,
    }, indent=2), encoding="utf-8")

    write_results(args.results, args, labels, counts, split_sizes, test, thr, ood, history,
                  onnx_mb, onnx_diff, train_s)
    print("done", flush=True)


if __name__ == "__main__":
    main()
