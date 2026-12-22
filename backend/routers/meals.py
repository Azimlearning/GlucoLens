"""
Meal endpoints (patients only).

POST   /meals/upload     — analyse a photo (dry_run=true: analysis only; nothing saved, no alerts)
POST   /meals/confirm    — save an analysed meal, then raise alerts for it (meal_confirm pipeline)
GET    /meals/{meal_id}  — one of the caller's meals
DELETE /meals/{meal_id}  — delete one of the caller's meals (204, 404 if missing)
"""
import asyncio
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from backend.agents import orchestrator
from backend.middleware.auth import require_patient
from backend.middleware.rate_limit import rate_limit
from backend.models.requests import MealConfirmRequest, MealUploadRequest
from backend.models.responses import MealConfirmResponse, MealUploadResponse
from backend.routers.common import envelope, session_id_for
from backend.tools import firebase_tools
from backend.tools.normalize import now_iso
from backend.tools.profile_tools import complete_meal_item, normalize_meal

router = APIRouter(prefix="/meals", tags=["meals"])


def _meal_name(items: list[dict]) -> str:
    return ", ".join(str(i["name"]) for i in items[:3] if i.get("name")) or "Meal"


def build_meal_doc(uid: str, meal_id: str, *, name: str, meal_type: str, totals: dict,
                   items: list[dict], traffic_light: dict, risk_score: float, risk_breakdown: dict,
                   recommendations: list, drug_interactions: list,
                   applied_swaps: list[str] | None = None) -> dict:
    """Firestore meal document (current shape; legacy keys kept for older readers).

    Items are stored with their portion `nutrition` and nutrition-DB `match`.
    """
    return {
        "meal_id":           meal_id,
        "patient_id":        uid,
        "timestamp":         now_iso(),
        "name":              name,
        "meal_type":         meal_type,
        "traffic_light":     traffic_light,
        "risk_score":        risk_score,
        "meal_risk_score":   risk_score,
        "risk_breakdown":    risk_breakdown,
        "calories":          round(float(totals.get("calories_kcal", 0) or 0)),
        "carbs_g":           round(float(totals.get("carbs_g", 0) or 0)),
        "nutrition_totals":  totals,
        "meal_items":        [complete_meal_item(i) for i in items],
        "recommendations":   recommendations,
        "drug_interactions": drug_interactions,
        "swap_suggestions":  applied_swaps or [],
    }


@router.post("/upload", response_model=MealUploadResponse, dependencies=[Depends(rate_limit("meal_scan"))])
async def upload_meal(body: MealUploadRequest, request: Request,
                      user: dict = Depends(require_patient)) -> MealUploadResponse:
    uid = user["uid"]
    session_id = session_id_for(request)
    meal_id = "" if body.dry_run else str(uuid4())
    result = await orchestrator.run_pipeline("meal_upload", {
        "session_id": session_id,
        "patient_id": uid,
        "user_id": uid,
        "image_base64": body.image_base64,
        "meal_type": body.meal_type,
        "dry_run": body.dry_run,
        "meal_id": meal_id,
    })

    # Prefer enriched items (nutrition_per_item has per-item nutrition populated).
    items = result.get("nutrition_per_item") or result.get("meal_items") or []
    totals = result.get("nutrition_totals") or {}

    if meal_id and items:
        doc = build_meal_doc(
            uid, meal_id, name=_meal_name(items), meal_type=body.meal_type, totals=totals,
            items=items, traffic_light=result.get("traffic_light") or {},
            risk_score=float(result.get("risk_score") or 0),
            risk_breakdown=result.get("risk_breakdown") or {},
            recommendations=result.get("recommendations") or [],
            drug_interactions=result.get("drug_interactions") or [],
        )
        await asyncio.to_thread(firebase_tools.write_patient_meal, uid, meal_id, doc)
    elif meal_id:
        meal_id = ""  # nothing recognised → nothing saved

    return MealUploadResponse(
        **envelope(result, session_id),
        meal_id=meal_id,
        meal_items=items,
        unrecognized_items=result.get("unrecognized_items") or [],
        recognition_method=result.get("recognition_method") or "",
        local_candidates=result.get("local_candidates") or [],
        data_source=result.get("data_source") or "",
        nutrition_totals=totals,
        traffic_light=result.get("traffic_light") or {},
        risk_score=float(result.get("risk_score") or 0),
        risk_breakdown=result.get("risk_breakdown") or {},
        recommendations=result.get("recommendations") or [],
        drug_interactions=result.get("drug_interactions") or [],
        alerts=result.get("alerts") or [],
        dashboard_payload=result.get("dashboard_payload") or {},
    )


@router.post("/confirm", response_model=MealConfirmResponse, dependencies=[Depends(rate_limit("write"))])
async def confirm_meal(body: MealConfirmRequest, request: Request,
                       user: dict = Depends(require_patient)) -> MealConfirmResponse:
    """Save a previously analysed (dry-run) meal, then run alert → dashboard for it."""
    uid = user["uid"]
    session_id = session_id_for(request)
    meal_id = str(uuid4())
    # Portions may have been edited on the review screen: rescore from the items (no LLM).
    scored = {
        "nutrition_totals": body.nutrition_totals, "traffic_light": body.traffic_light,
        "risk_score": body.risk_score, "risk_breakdown": body.risk_breakdown,
        "drug_interactions": body.drug_interactions,
    }
    try:
        rescored = await asyncio.to_thread(orchestrator.rescore_meal, uid, body.meal_items)
        if rescored:
            scored.update(rescored)
    except Exception:  # noqa: BLE001 — keep the analysed values if rescoring fails
        pass
    doc = build_meal_doc(
        uid, meal_id, name=body.meal_name.strip(), meal_type=body.meal_type,
        totals=scored["nutrition_totals"], items=body.meal_items, traffic_light=scored["traffic_light"],
        risk_score=scored["risk_score"], risk_breakdown=scored["risk_breakdown"],
        recommendations=body.recommendations,
        drug_interactions=scored["drug_interactions"], applied_swaps=body.applied_swaps,
    )
    await asyncio.to_thread(firebase_tools.write_patient_meal, uid, meal_id, doc)

    result = await orchestrator.run_pipeline("meal_confirm", {
        "session_id": session_id,
        "patient_id": uid,
        "user_id": uid,
        "meal_id": meal_id,
        "meal_type": body.meal_type,
        "nutrition_totals": scored["nutrition_totals"],
        "nutrition_per_item": doc["meal_items"],
        "meal_items": doc["meal_items"],
        "traffic_light": scored["traffic_light"],
        "risk_score": scored["risk_score"],
        "risk_breakdown": scored["risk_breakdown"],
        "recommendations": body.recommendations,
        "drug_interactions": scored["drug_interactions"],
    })
    return MealConfirmResponse(
        **envelope(result, session_id),
        meal_id=meal_id,
        risk_score=scored["risk_score"],
        risk_breakdown=scored["risk_breakdown"],
        nutrition_totals=scored["nutrition_totals"] or {},
        traffic_light=scored["traffic_light"] or {},
        drug_interactions=scored["drug_interactions"] or [],
        alerts=result.get("alerts") or [],
    )


@router.get("/{meal_id}")
def get_meal(meal_id: str, user: dict = Depends(require_patient)) -> dict:
    raw = firebase_tools.fetch_patient_doc(user["uid"], "meals", meal_id)
    if raw is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found.")
    return {"success": True, "meal": normalize_meal(raw, meal_id)}


@router.delete("/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meal(meal_id: str, user: dict = Depends(require_patient)) -> Response:
    uid = user["uid"]
    if not firebase_tools.delete_patient_doc(uid, "meals", meal_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found.")
    orchestrator.invalidate_dashboard_cache(uid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
