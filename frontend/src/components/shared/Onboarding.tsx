import { useEffect, useRef } from "react"
import { useRouter } from "next/router"
import { useAuth } from "@/contexts/AuthContext"
import { api } from "@/lib/api"
import { tourConfig } from "@/lib/onboarding"

let engine: Promise<void> | null = null

/** Add the tour's stylesheet and script once per page load. */
function loadEngine(): Promise<void> {
  engine ??= new Promise<void>((resolve, reject) => {
    const css = document.createElement("link")
    css.rel = "stylesheet"
    css.href = "/onboarding/ob-tour.css"
    const js = document.createElement("script")
    js.src = "/onboarding/ob-tour.js"
    // Wait for the styles too, so the intro never flashes unstyled.
    css.onload = () => document.body.appendChild(js)
    js.onload = () => resolve()
    css.onerror = js.onerror = () => {
      engine = null
      css.remove()
      js.remove()
      reject(new Error("Couldn't load the tour"))
    }
    document.head.appendChild(css)
  })
  return engine
}

const firstPatientCache = new Map<string, Promise<string | null>>()

/** The dietitian's highest-risk patient, for the "Patient record" chapter. Asked at most once per browser session. */
function firstPatient(uid: string): Promise<string | null> {
  let found = firstPatientCache.get(uid)
  if (!found) {
    const key = `glucolens.tour-patient.${uid}`
    const saved = window.sessionStorage.getItem(key)
    found = saved
      ? Promise.resolve(saved)
      : api.getCaseload().then(
          (list) => {
            const id = list[0]?.patient_id ?? null
            if (id) window.sessionStorage.setItem(key, id)
            return id
          },
          () => null,
        )
    firstPatientCache.set(uid, found)
  }
  return found
}

/** First-login intro, guided tour and "Tour" launcher. Mounted once in _app; renders nothing itself. */
export function Onboarding() {
  const { user } = useAuth()
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router
  const uid = user?.uid
  const role = user?.role

  // The launcher's position depends on the page (ob-tour.css).
  useEffect(() => {
    document.body.dataset.tourPage = router.pathname
  }, [router.pathname])

  useEffect(() => {
    if (!uid || !role) return
    let cancelled = false
    void (async () => {
      await loadEngine()
      const patientId = role === "dietitian" ? await firstPatient(uid) : null
      if (cancelled) return
      window.OBTour?.init(tourConfig({ uid, role, patientId, navigate: (r) => void routerRef.current.push(r) }))
    })().catch(() => undefined) // the app works without the tour
    return () => {
      cancelled = true
      window.OBTour?.destroy()
    }
  }, [uid, role])

  return null
}
