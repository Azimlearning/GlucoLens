/**
 * Pure helpers for the meal log flow: per-portion nutrition, totals, display names
 * and photo downscaling. No React here.
 */
import type { ItemNutrition, MealItem, NutritionTotals } from "@/lib/types"

const KEYS = ["calories_kcal", "carbs_g", "protein_g", "fat_g", "fiber_g", "sodium_mg"] as const

function n(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}

/** Nutrition for `portionG` grams of an item, from per-100 g values (preferred) or by scaling the analysed portion. */
export function itemNutrition(item: MealItem, portionG?: number): ItemNutrition {
  const portion = portionG ?? n(item.portion_g)
  const per100 = item.nutrition_per_100g
  if (per100 && KEYS.some((k) => n(per100[k]) > 0)) {
    return Object.fromEntries(KEYS.map((k) => [k, round1((n(per100[k]) * portion) / 100)])) as ItemNutrition
  }
  const base = item.nutrition ?? {}
  const original = n(item.portion_g)
  const ratio = original > 0 ? portion / original : 1
  return Object.fromEntries(KEYS.map((k) => [k, round1(n(base[k]) * ratio)])) as ItemNutrition
}

/** Glycaemic load for an item at a portion: GI × carbs ÷ 100. Falls back to scaling the analysed GL. */
export function itemGlycemicLoad(item: MealItem, portionG?: number): number {
  const carbs = n(itemNutrition(item, portionG).carbs_g)
  if (typeof item.gi === "number" && item.gi > 0) return round1((item.gi * carbs) / 100)
  const original = n(item.portion_g)
  const ratio = original > 0 && portionG !== undefined ? portionG / original : 1
  return round1(n(item.gl) * ratio)
}

/** Sum totals across the kept items at their chosen portions. */
export function computeTotals(items: MealItem[], portions: Record<number, number>, kept: Set<number>): NutritionTotals {
  const t: NutritionTotals = { calories_kcal: 0, carbs_g: 0, protein_g: 0, fat_g: 0, sodium_mg: 0, glycemic_load: 0, fiber_g: 0 }
  items.forEach((item, i) => {
    if (!kept.has(i)) return
    const p = portions[i] ?? n(item.portion_g)
    const nut = itemNutrition(item, p)
    t.calories_kcal += n(nut.calories_kcal)
    t.carbs_g += n(nut.carbs_g)
    t.protein_g += n(nut.protein_g)
    t.fat_g += n(nut.fat_g)
    t.sodium_mg += n(nut.sodium_mg)
    t.fiber_g = n(t.fiber_g) + n(nut.fiber_g)
    t.glycemic_load += itemGlycemicLoad(item, p)
  })
  return {
    calories_kcal: round1(t.calories_kcal),
    carbs_g: round1(t.carbs_g),
    protein_g: round1(t.protein_g),
    fat_g: round1(t.fat_g),
    sodium_mg: round1(t.sodium_mg),
    glycemic_load: round1(t.glycemic_load),
    fiber_g: round1(n(t.fiber_g)),
  }
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10
}

/** "Nasi Lemak, Teh Tarik" — up to three kept item names. */
export function mealName(items: MealItem[], kept: Set<number>): string {
  const names = items.filter((_, i) => kept.has(i)).map((i) => i.name).filter(Boolean)
  return names.slice(0, 3).join(", ") || "Meal"
}

export function suggestMealType(now: Date = new Date()): "breakfast" | "lunch" | "dinner" | "snack" {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", hour12: false }).format(now))
  if (h >= 5 && h < 11) return "breakfast"
  if (h >= 11 && h < 16) return "lunch"
  if (h >= 16 && h < 22) return "dinner"
  return "snack"
}

/** Photo types we offer in the picker. HEIC/HEIF only decode where the browser supports them (Safari). */
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.jfif,.png,.webp,.heic,.heif"

const MAX_EDGE = 1280

/**
 * Decode an image file, downscale its longest edge to 1280 px and re-encode as JPEG.
 * Returns bare base64 (no data: prefix) plus a preview URL the caller must revoke.
 */
export async function prepareMealPhoto(file: File): Promise<{ base64: string; previewUrl: string }> {
  const isImage = file.type.startsWith("image/") || /\.(jpe?g|jfif|png|webp|heic|heif)$/i.test(file.name)
  if (!isImage) throw new Error("That file isn't a photo. Please choose a JPG, PNG or WebP image.")
  if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too large (over 25 MB). Please choose a smaller one.")

  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error("This photo format can't be opened on this device. Please choose a JPG or PNG photo."))
      el.src = url
    })
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Couldn't prepare the photo. Please try again.")
    ctx.drawImage(img, 0, 0, w, h)
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85)
    return { base64: dataUrl.split(",")[1] ?? "", previewUrl: url }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}
