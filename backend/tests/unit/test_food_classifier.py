"""Local ONNX Malaysian-dish classifier: preprocessing, graceful degradation, real inference."""
import base64
import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from backend.tools import food_classifier as fc

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures"
MODEL_PRESENT = fc.MODEL_PATH.exists()
needs_model = pytest.mark.skipif(not MODEL_PRESENT, reason="food model not exported")


@pytest.fixture(autouse=True)
def _fresh_singleton():
    fc._reset_for_tests()
    yield
    fc._reset_for_tests()


def _b64(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode()


def _jpeg_bytes(size=(300, 200), color=(200, 120, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG")
    return buf.getvalue()


def test_preprocess_shape_dtype_and_normalisation():
    x = fc.preprocess(_jpeg_bytes((640, 360), (255, 255, 255)))
    assert x.shape == (1, 3, 224, 224) and x.dtype == np.float32
    # pure white -> (1 - mean) / std per channel
    expected = (1 - np.array(fc.DEFAULT_INPUT["mean"])) / np.array(fc.DEFAULT_INPUT["std"])
    assert np.allclose(x[0, :, 100, 100], expected, atol=1e-2)


def test_preprocess_honours_meta_size():
    x = fc.preprocess(_jpeg_bytes((50, 400)), {"size": 160, "resize": 182})
    assert x.shape == (1, 3, 160, 160)


def test_missing_model_returns_empty(monkeypatch, tmp_path):
    monkeypatch.setattr(fc, "MODEL_PATH", tmp_path / "nope.onnx")
    monkeypatch.setattr(fc, "LABELS_PATH", tmp_path / "nope.json")
    img = base64.b64encode(_jpeg_bytes()).decode()
    assert fc.classify_image(img) == []
    assert fc.classify(img) == {"candidates": [], "other_confidence": 0.0}
    assert fc.is_available() is False
    assert fc.fallback_threshold() == fc.DEFAULT_FALLBACK_THRESHOLD


def test_missing_onnxruntime_returns_empty(monkeypatch):
    import builtins

    real_import = builtins.__import__

    def fake_import(name, *a, **k):
        if name == "onnxruntime":
            raise ImportError("no onnxruntime")
        return real_import(name, *a, **k)

    monkeypatch.setattr(builtins, "__import__", fake_import)
    assert fc.classify_image(base64.b64encode(_jpeg_bytes()).decode()) == []


@needs_model
def test_garbage_and_empty_input_never_raise():
    assert fc.classify_image("") == []
    assert fc.classify_image("!!!not-base64!!!") == []
    assert fc.classify_image(base64.b64encode(b"not an image").decode()) == []


@needs_model
def test_labels_match_nutrition_db_names():
    db = json.loads((Path(fc.__file__).parent / "nutrition_db.json").read_text(encoding="utf-8"))
    db_names = {d["name"] for d in db["dishes"]}
    names = [l for l in fc.labels() if l != fc.OTHER_LABEL]
    assert names and set(names) <= db_names


@needs_model
@pytest.mark.parametrize("fixture,dish", [("nasi_lemak.jpg", "Nasi Lemak"), ("satay.jpg", "Satay")])
def test_real_inference_on_fixture(fixture, dish):
    out = fc.classify(_b64(FIXTURES / fixture), top_k=3)
    names = [c["name"] for c in out["candidates"]]
    assert len(names) == 3 and fc.OTHER_LABEL not in names
    confs = [c["confidence"] for c in out["candidates"]]
    assert confs == sorted(confs, reverse=True) and all(0.0 <= c <= 1.0 for c in confs)
    assert names[0] == dish
    assert 0.0 <= out["other_confidence"] <= 1.0


@needs_model
def test_data_url_prefix_accepted():
    b64 = _b64(FIXTURES / "satay.jpg")
    assert fc.classify_image("data:image/jpeg;base64," + b64) == fc.classify_image(b64)


def test_canonical_name_maps_clear_matches_only():
    cands = ["Nasi Ayam", "Nasi Lemak", "Daging Rendang"]
    assert fc.canonical_name("Hainanese Chicken Rice", cands) == "Nasi Ayam"
    assert fc.canonical_name("nasi lemak", cands) == "Nasi Lemak"
    assert fc.canonical_name("Nasi Lemak Ayam Goreng", ["Nasi Lemak"]) == "Nasi Lemak"
    assert fc.canonical_name("Rendang", cands) == "Daging Rendang"        # exact single-word alias
    assert fc.canonical_name("Chicken Rendang", cands) is None           # single word: no containment
    # the whole point: a decomposed description maps back to the whole dish
    assert fc.canonical_name("Coconut rice with sambal", ["Nasi Lemak"]) == "Nasi Lemak"
    assert fc.canonical_name("Cheese burger", cands) is None
    assert fc.canonical_name("", cands) is None


def test_dish_category_from_db():
    assert fc.dish_category("Nasi Lemak") == "rice_dish"
    assert fc.dish_category("Not A Dish") == ""
