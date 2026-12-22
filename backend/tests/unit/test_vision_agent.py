"""Vision agent: item coercion, decomposition parsing, dedup, caching (OpenAI/Tavily mocked)."""
import base64
import io

import pytest
from PIL import Image

from backend.agents import vision_agent as va
from backend.utils.cache import image_recognition_cache


@pytest.fixture(autouse=True)
def _clear_cache():
    image_recognition_cache.clear()
    yield
    image_recognition_cache.clear()


@pytest.fixture(autouse=True)
def _no_local_model(monkeypatch):
    """Default: local classifier has no opinion. Tests of the hint/fallback paths override it."""
    monkeypatch.setattr(va.food_classifier, "classify",
                        lambda img, top_k=3: {"candidates": [], "other_confidence": 0.0})


def _local(monkeypatch, candidates, other=0.0, threshold=0.5):
    monkeypatch.setattr(va.food_classifier, "classify",
                        lambda img, top_k=3: {"candidates": candidates, "other_confidence": other})
    monkeypatch.setattr(va.food_classifier, "fallback_threshold", lambda: threshold)


def _jpeg_b64(size=(64, 64)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", size, (200, 120, 40)).save(buf, format="JPEG")
    return base64.b64encode(buf.getvalue()).decode()


def test_coerce_item_canonical_portion_and_confidence():
    item = va.coerce_item({"name": " Nasi Lemak ", "portion_estimate_g": "350g", "confidence": 85,
                           "components": ["rice", {"name": "sambal"}, ""], "region": "my"})
    assert item == {"name": "Nasi Lemak", "portion_g": 350, "confidence": 0.85,
                    "components": ["rice", "sambal"], "region": "MY"}


def test_coerce_item_rejects_nameless_and_clamps():
    assert va.coerce_item({"portion_g": 100}) is None
    assert va.coerce_item("nope") is None
    big = va.coerce_item({"name": "Teh Tarik", "portion_g": 99999, "confidence": -1, "region": "XX"})
    assert big["portion_g"] == 1500 and big["confidence"] == 0.0 and big["region"] == "OTHER"
    missing = va.coerce_item({"name": "Nasi Putih"})
    assert missing["portion_g"] == 150  # rule-based default


def test_parse_decomposition_object_wrapper_scales_portions():
    parent = {"name": "Nasi Campur", "portion_g": 400, "confidence": 0.7, "region": "MY", "components": []}
    raw = {"components": [{"name": "Nasi Putih", "portion_g": 150, "confidence": 0.9},
                          {"name": "Ayam Goreng", "portion_g": 50, "confidence": 0.8}]}
    parts = va.parse_decomposition(raw, parent)
    assert [p["name"] for p in parts] == ["Nasi Putih", "Ayam Goreng"]
    assert sum(p["portion_g"] for p in parts) == 400
    assert all(p["parent_dish"] == "Nasi Campur" and p["confidence"] <= 0.7 for p in parts)


def test_parse_decomposition_bare_list_and_garbage():
    parent = {"name": "Mixed rice", "portion_g": 300, "confidence": 0.6, "region": "MY"}
    assert len(va.parse_decomposition([{"name": "Rice", "portion_g": 300}], parent)) == 1
    assert va.parse_decomposition({"foo": "bar"}, parent) == []
    assert va.parse_decomposition(None, parent) == []


def test_decompose_falls_back_to_parent(monkeypatch):
    monkeypatch.setattr(va.openai_tools, "chat_json", lambda *a, **k: None)
    parent = {"name": "Nasi Kandar", "portion_g": 400, "confidence": 0.7, "region": "MY", "components": []}
    assert va.decompose_mixed_dish(parent) == [parent]


def test_prepare_image_downscales_large_images():
    out = va.prepare_image("data:image/jpeg;base64," + _jpeg_b64((3000, 2000)))
    img = Image.open(io.BytesIO(base64.b64decode(out)))
    assert max(img.size) <= va.IMAGE_MAX_SIDE_PX


def test_cache_key_ignores_data_url_prefix():
    b64 = _jpeg_b64()
    assert va.image_cache_key(b64) == va.image_cache_key("data:image/jpeg;base64," + b64)


def _state(img):
    return {"event_type": "meal_upload", "image_base64": img, "session_id": "s"}


def test_node_no_duplicates_and_flags(monkeypatch):
    monkeypatch.setattr(va, "recognize_food_items", lambda img, hints=None: {
        "meal_items": [va.coerce_item({"name": "Nasi Lemak", "portion_g": 300, "confidence": 0.9}),
                       va.coerce_item({"name": "Kuih Mystery", "portion_g": 60, "confidence": 0.5})],
        "unrecognized_items": [{"name": "Kuih Mystery", "reason": "unsure"}],
    })
    monkeypatch.setattr(va, "search_malaysian_food", lambda q: {"confirmed": False, "variants": []})
    out = va.node(_state(_jpeg_b64()))
    names = [i["name"] for i in out["meal_items"]]
    assert names == ["Nasi Lemak", "Kuih Mystery"]
    unrec = [u["name"] for u in out["unrecognized_items"]]
    assert unrec.count("Kuih Mystery") == 1  # model + tavily flags collapsed
    flagged = {i["name"]: i["needs_user_confirmation"] for i in out["meal_items"]}
    assert flagged == {"Nasi Lemak": False, "Kuih Mystery": True}
    assert out["recognition_method"] == "gpt4v+tavily"


def test_node_cache_hit_returns_copy(monkeypatch):
    calls = []

    def fake(img, hints=None):
        calls.append(1)
        return {"meal_items": [va.coerce_item({"name": "Roti Canai", "portion_g": 90, "confidence": 0.95})],
                "unrecognized_items": []}

    monkeypatch.setattr(va, "recognize_food_items", fake)
    img = _jpeg_b64()
    first = va.node(_state(img))
    first["meal_items"][0]["name"] = "mutated"
    second = va.node(_state(img))
    assert len(calls) == 1 and second["cached"] is True
    assert second["meal_items"][0]["name"] == "Roti Canai"


def test_node_api_failure_reports_error(monkeypatch):
    def boom(img, hints=None):
        raise RuntimeError("openai down")
    monkeypatch.setattr(va, "recognize_food_items", boom)
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "error" and out["meal_items"] == []
    assert out["errors"][0]["agent"] == "vision"


def test_node_no_image_and_wrong_event():
    assert va.node({"event_type": "glucose_entry"}) == {}
    assert va.node({"event_type": "meal_upload"})["recognition_method"] == "no_input"


def test_recognize_retries_with_strict_prompt(monkeypatch):
    systems = []

    def fake_vision(system, user, img, **k):
        systems.append(system)
        return "oops not json" if len(systems) == 1 else '{"meal_items": [{"name": "Laksa", "portion_g": 400}]}'

    monkeypatch.setattr(va.openai_tools, "vision_completion", fake_vision)
    out = va.recognize_food_items("abc")
    assert len(systems) == 2 and out["meal_items"][0]["name"] == "Laksa"


# === Local classifier integration (LLM mocked) ===

NASI_LEMAK_TOP3 = [{"name": "Nasi Lemak", "confidence": 0.82},
                   {"name": "Nasi Goreng", "confidence": 0.07},
                   {"name": "Nasi Kandar", "confidence": 0.03}]


def test_hints_reach_the_llm_user_prompt(monkeypatch):
    _local(monkeypatch, NASI_LEMAK_TOP3)
    prompts = []

    def fake_vision(system, user, img, **k):
        prompts.append(user)
        return '{"meal_items": [{"name": "Nasi Lemak", "portion_g": 300, "confidence": 0.9}]}'

    monkeypatch.setattr(va.openai_tools, "vision_completion", fake_vision)
    va.node(_state(_jpeg_b64()))
    assert "- Nasi Lemak: 0.82" in prompts[0] and "- Nasi Goreng: 0.07" not in prompts[0]  # < hint floor
    assert "separately served item" in prompts[0]


def test_no_hint_text_without_candidates(monkeypatch):
    prompts = []
    monkeypatch.setattr(va.openai_tools, "vision_completion",
                        lambda s, u, i, **k: prompts.append(u) or '{"meal_items": []}')
    va.node(_state(_jpeg_b64()))
    assert prompts[0] == va.VISION_USER_PROMPT.format(local_hint="")


def test_llm_agrees_with_local_top1_maps_name_and_sets_method(monkeypatch):
    _local(monkeypatch, NASI_LEMAK_TOP3)
    monkeypatch.setattr(va, "recognize_food_items", lambda img, hints=None: {
        "meal_items": [va.coerce_item({"name": "Coconut rice with sambal", "portion_g": 320, "confidence": 0.7}),
                       va.coerce_item({"name": "Teh Tarik", "portion_g": 250, "confidence": 0.9})],
        "unrecognized_items": []})
    monkeypatch.setattr(va, "search_malaysian_food", lambda q: pytest.fail("agreed item needs no web check"))
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "gpt4v+local"
    main, drink = out["meal_items"]
    assert main["name"] == "Nasi Lemak" and main["llm_name"] == "Coconut rice with sambal"
    assert main["confidence"] == 0.82 and main["portion_g"] == 320       # LLM portion kept
    assert main["verification"] == "local_model_agrees"
    assert drink["name"] == "Teh Tarik"                                 # side item still listed
    assert out["local_candidates"] == NASI_LEMAK_TOP3


def test_llm_disagrees_keeps_gpt4v(monkeypatch):
    _local(monkeypatch, NASI_LEMAK_TOP3)
    monkeypatch.setattr(va, "recognize_food_items", lambda img, hints=None: {
        "meal_items": [va.coerce_item({"name": "Roti Canai", "portion_g": 90, "confidence": 0.9})],
        "unrecognized_items": []})
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "gpt4v"
    assert [i["name"] for i in out["meal_items"]] == ["Roti Canai"]


def test_llm_down_falls_back_to_confident_local(monkeypatch):
    _local(monkeypatch, NASI_LEMAK_TOP3, other=0.05, threshold=0.6)

    def boom(img, hints=None):
        raise RuntimeError("provider 503")

    monkeypatch.setattr(va, "recognize_food_items", boom)
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "local_model"
    [item] = out["meal_items"]
    assert item["name"] == "Nasi Lemak" and item["region"] == "MY" and item["components"] == []
    assert item["portion_g"] == va.CATEGORY_PORTION_G["rice_dish"]
    assert item["needs_user_confirmation"] is True and item["verification"] == "local_model"
    assert out["unrecognized_items"][0]["reason"] == "local_model_only"
    assert "errors" not in out
    # not cached: the next upload retries the LLM
    assert va.image_recognition_cache.get(va.image_cache_key(_state(_jpeg_b64())["image_base64"])) is None


def test_llm_empty_falls_back_to_confident_local(monkeypatch):
    _local(monkeypatch, [{"name": "Satay", "confidence": 0.9}], other=0.02, threshold=0.6)
    monkeypatch.setattr(va, "recognize_food_items",
                        lambda img, hints=None: {"meal_items": [], "unrecognized_items": []})
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "local_model"
    assert out["meal_items"][0]["name"] == "Satay"


def test_llm_down_and_local_unsure_reports_error(monkeypatch):
    _local(monkeypatch, [{"name": "Laksa", "confidence": 0.35}], other=0.4, threshold=0.6)

    def boom(img, hints=None):
        raise RuntimeError("provider 503")

    monkeypatch.setattr(va, "recognize_food_items", boom)
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "error" and out["meal_items"] == []
    assert out["local_candidates"] == [{"name": "Laksa", "confidence": 0.35}]


def test_local_must_beat_other_class(monkeypatch):
    _local(monkeypatch, [{"name": "Laksa", "confidence": 0.45}], other=0.5, threshold=0.4)
    monkeypatch.setattr(va, "recognize_food_items",
                        lambda img, hints=None: {"meal_items": [], "unrecognized_items": []})
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "gpt4v" and out["meal_items"] == []


def test_llm_timeout_falls_back_within_budget(monkeypatch):
    import threading
    import time

    _local(monkeypatch, NASI_LEMAK_TOP3, other=0.05, threshold=0.6)
    release = threading.Event()

    def slow(img, hints=None):
        release.wait(5)
        return {"meal_items": [], "unrecognized_items": []}

    monkeypatch.setattr(va, "recognize_food_items", slow)
    monkeypatch.setattr(va, "_llm_wait_s", lambda elapsed_s=0.0: 0.2)
    t0 = time.monotonic()
    out = va.node(_state(_jpeg_b64()))
    release.set()
    assert time.monotonic() - t0 < 2.0
    assert out["recognition_method"] == "local_model"


def test_llm_wait_leaves_room_inside_node_timeout(monkeypatch):
    monkeypatch.setattr(va.settings, "VISION_NODE_TIMEOUT_S", 40, raising=False)
    monkeypatch.setattr(va.settings, "OPENAI_VISION_BUDGET_S", 32, raising=False)
    assert va._llm_wait_s() == 34.0
    assert va._llm_wait_s(5.0) == 31.0


def test_local_classifier_exception_is_contained(monkeypatch):
    def boom(img, top_k=3):
        raise RuntimeError("onnx exploded")

    monkeypatch.setattr(va.food_classifier, "classify", boom)
    monkeypatch.setattr(va, "recognize_food_items", lambda img, hints=None: {
        "meal_items": [va.coerce_item({"name": "Laksa", "portion_g": 400, "confidence": 0.9})],
        "unrecognized_items": []})
    out = va.node(_state(_jpeg_b64()))
    assert out["recognition_method"] == "gpt4v" and out["local_candidates"] == []
