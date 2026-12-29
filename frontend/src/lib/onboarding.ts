/**
 * First-login onboarding: words, targets and chapters for public/onboarding/ob-tour.js (see DESIGN.md "Onboarding").
 * Targets are `data-tour="..."` attributes on the real elements. No step writes data or calls an AI model.
 */
import type { UserRole } from "@/lib/types"

export interface TourStep {
  target: string
  title: string
  text: string
  action?: "click"
  optional?: boolean
  /** Prepare the page before the target is looked for (switch a tab, scroll it into view). */
  before?: () => void
}

export interface TourChapter {
  id: string
  title: string
  summary: string
  route: string
  steps: TourStep[]
}

interface Slide {
  title: string
  body: string[]
  grid?: { name: string; text: string }[]
  event?: string
  /** Inner SVG, viewBox 160 x 120. */
  picture?: string
}

export interface TourConfig {
  app: string
  user: string
  storageKey: string
  canStart: () => boolean
  navigate: (route: string) => void
  onRoute: (route: string) => boolean
  scrollOffset: number
  targetTimeout: number
  loadFailed: () => boolean
  scrollBottom: number
  launcher: { label: string; info: { title: string; lines: string[]; links: { text: string; href: string }[] } }
  slides: Slide[]
  chapters: TourChapter[]
}

declare global {
  interface Window {
    OBTour?: { init: (config: TourConfig) => void; destroy: () => void; openChecklist: () => void }
  }
}

const el = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`)
const click = (name: string, when: (node: HTMLElement) => boolean) => () => {
  const node = el(name)
  if (node && when(node)) node.click()
}

const mealMode = click("log-mode-meal", (n) => n.getAttribute("aria-checked") !== "true")
const consultTab = click("patient-tab-consult", (n) => n.getAttribute("aria-selected") !== "true")
/** The tab list scrolls sideways on phones; an off-screen tab cannot be lit. */
const showConsultTab = () => el("patient-tab-consult")?.scrollIntoView({ block: "nearest", inline: "nearest" })

const badge = (agent: string, x: number, y: number) =>
  `<image href="/agents/${agent}-badge.svg" x="${x}" y="${y}" width="52" height="52"/>`
const LOGO = '<image href="/logo-mark.svg" x="30" y="10" width="100" height="100"/>'
const crew = (a: string, b: string, c: string, d: string) =>
  badge(a, 24, 4) + badge(b, 84, 4) + badge(c, 24, 64) + badge(d, 84, 64)

const GOOD_TO_KNOW: Slide = {
  title: "Good to know",
  body: [
    "The analysis is live AI and can be wrong. It supports your care team and never replaces them.",
    "The demo accounts are shared: everyone sees and can change the same sample records. <b>Don't enter real health information.</b>",
  ],
  event: "UM Deep Tech Challenge 2026",
  picture: badge("misinfo", 54, 34),
}

const PATIENT_SLIDES: Slide[] = [
  {
    title: "Welcome to GlucoLens",
    body: ["Snap a Malaysian meal and see what it does to your blood sugar, checked against your own targets and medicines."],
    picture: LOGO,
  },
  {
    title: "What you'll do",
    body: [],
    grid: [
      { name: "Photo your plate", text: "Get a risk score before you save." },
      { name: "Log glucose", text: "Add a reading from your meter." },
      { name: "Check claims", text: "Test a health tip you heard." },
      { name: "Share it", text: "Your dietitian sees what you save." },
    ],
    picture: crew("vision", "glucose", "misinfo", "report"),
  },
  GOOD_TO_KNOW,
]

const DIETITIAN_SLIDES: Slide[] = [
  {
    title: "Welcome to GlucoLens",
    body: ["See what your patients ate between visits, sorted by who needs you first."],
    picture: LOGO,
  },
  {
    title: "What you'll do",
    body: [],
    grid: [
      { name: "Review the caseload", text: "Highest risk at the top." },
      { name: "Clear alerts", text: "Meals and readings over target." },
      { name: "Discuss claims", text: "What patients heard and asked." },
      { name: "Prepare a visit", text: "Agenda and weekly PDF." },
    ],
    picture: crew("dashboard", "alert", "misinfo", "scheduling"),
  },
  GOOD_TO_KNOW,
]

const PATIENT_CHAPTERS: TourChapter[] = [
  {
    id: "home", title: "Home", summary: "Your day at a glance", route: "/patient",
    steps: [
      { target: "home-hero", title: "Today", text: "Your latest reading, and how often you stayed in range over 14 days." },
      { target: "home-stats", title: "Your averages", text: "Your last 14 days in four numbers; the meal risk colour shows low, moderate or high." },
      { target: "home-alerts", title: "Alerts", text: "Meals and readings that went over your targets. Your dietitian sees them too." },
      { target: "nav", title: "Getting around", text: "Everything is one tap away from here." },
    ],
  },
  {
    id: "log", title: "Log a meal", summary: "Photo to answer", route: "/patient/log",
    steps: [
      { target: "log-photo", title: "Snap your plate", text: "One photo from above is enough. GlucoLens knows nasi lemak from nasi kandar.", before: mealMode },
      { target: "log-mealtype", title: "Which meal", text: "Pick the meal so your trends compare like with like.", before: mealMode },
      { target: "log-pipeline", title: "Who checks it", text: "Four agents find the food, count the carbs, check your targets and update your record. You review before anything is saved.", before: mealMode },
      { target: "log-mode", title: "Log a reading", text: "Tap here to enter a blood sugar reading instead.", action: "click" },
    ],
  },
  {
    id: "meals", title: "Meals", summary: "Everything you ate", route: "/patient/history",
    steps: [
      { target: "history-range", title: "Choose the period", text: "Look back over 14, 30 or 90 days." },
      { target: "history-list", title: "Your meals", text: "Each one keeps its risk score. Open it to see why, or delete a mistake." },
    ],
  },
  {
    id: "trends", title: "Trends", summary: "Spot the pattern", route: "/patient/trends",
    steps: [
      { target: "trends-range", title: "Zoom in", text: "Tap to look at the last week only.", action: "click" },
      { target: "trends-chart", title: "Your readings", text: "The green band is your safe range. The small marks along the bottom are your meals." },
      { target: "trends-risk", title: "Meal risk", text: "See how risky your meals were each day, and which day was toughest." },
    ],
  },
  {
    id: "check", title: "Check", summary: "Is that claim true?", route: "/patient/check",
    steps: [
      { target: "check-form", title: "Heard something?", text: "Paste a claim from WhatsApp or TikTok in your own words." },
      { target: "check-examples", title: "Try an example", text: "Tap one to fill it in. Nothing is sent until you press Check.", action: "click" },
      { target: "check-past", title: "Past checks", text: "Answers use trusted sources and your medicines. Your dietitian can discuss them with you.", optional: true },
    ],
  },
  {
    id: "care", title: "Care", summary: "Your care team", route: "/patient/care",
    steps: [
      { target: "care-dietitian", title: "Your dietitian", text: "The person who sees the meals, readings and claims you save." },
      { target: "care-report", title: "Weekly report", text: "A PDF of your week to keep or bring along." },
      { target: "care-prep", title: "Before a visit", text: "Get a short list of things to talk about." },
    ],
  },
  {
    id: "profile", title: "Profile", summary: "Your targets", route: "/patient/profile",
    steps: [
      { target: "profile-details", title: "Your medicines", text: "They matter: your meals and health claims are checked against them." },
      { target: "profile-targets", title: "Your targets", text: "Set by your care team. Every meal you log is checked against these." },
    ],
  },
]

function dietitianChapters(patientId: string | null): TourChapter[] {
  const chapters: TourChapter[] = [
    {
      id: "caseload", title: "Caseload", summary: "Who needs you first", route: "/dietitian",
      steps: [
        { target: "caseload-stats", title: "Your caseload", text: "High-risk patients, unseen alerts and claims to discuss, across everyone assigned to you." },
        { target: "caseload-table", title: "Sorted by risk", text: "Highest weekly meal risk first. Open a patient for the full record." },
        { target: "nav", title: "Getting around", text: "Caseload and Inbox are always here." },
      ],
    },
    {
      id: "inbox", title: "Inbox", summary: "Clear what is new", route: "/dietitian/inbox",
      steps: [
        { target: "inbox-alerts", title: "Alerts", text: "Meals and readings over target. Mark them seen once you have dealt with them." },
        { target: "inbox-claims", title: "Health claims", text: "What patients asked about, with the verdict they were given. Mark it discussed after you talk." },
      ],
    },
  ]
  if (patientId) {
    chapters.push({
      id: "patient", title: "Patient record", summary: "One patient, in depth", route: `/dietitian/${encodeURIComponent(patientId)}`,
      steps: [
        { target: "patient-profile", title: "Clinical picture", text: "HbA1c, medicines and per-meal targets in one place." },
        { target: "patient-stats", title: "Last 14 days", text: "Time in range, glucose, meals, alerts and open claims at a glance." },
        { target: "patient-tabs", title: "Everything they logged", text: "Meals, alerts and health claims each have a tab." },
        { target: "patient-tab-consult", title: "Prepare the visit", text: "Tap Consultation.", action: "click", before: showConsultTab },
        { target: "patient-plan", title: "Consultation plan", text: "Press Generate agenda to draft one from this patient's own data.", before: consultTab },
        { target: "patient-pdf", title: "Weekly report", text: "A PDF of this patient's week for the file.", before: consultTab },
      ],
    })
  }
  return chapters
}

export function tourConfig(opts: {
  uid: string
  role: UserRole
  patientId: string | null
  navigate: (route: string) => void
}): TourConfig {
  const patient = opts.role === "patient"
  return {
    app: "GlucoLens",
    user: opts.uid,
    storageKey: "glucolens",
    // Only inside the signed-in app shell, never on the sign-in page.
    canStart: () => window.location.pathname !== "/" && !!document.getElementById("main"),
    navigate: opts.navigate,
    onRoute: (route) => window.location.pathname === route,
    scrollOffset: 64,
    targetTimeout: 12000, // a patient record can take a while on a cold API
    // Nothing is loading any more and an error is showing (ErrorState): don't wait for the content.
    loadFailed: () => !!document.querySelector("#main [data-load-failed]") && !document.querySelector('#main [aria-busy="true"]'),
    scrollBottom: 64,
    launcher: {
      label: "Tour",
      info: {
        title: "Explore GlucoLens",
        lines: [
          "What is real: meal photos and health claims are analysed live by AI, which can be wrong.",
          "The patients are sample records and the demo accounts are shared. Don't enter real health information.",
        ],
        links: [{ text: "Source on GitHub", href: "https://github.com/Azimlearning/GlucoLens" }],
      },
    },
    slides: patient ? PATIENT_SLIDES : DIETITIAN_SLIDES,
    chapters: patient ? PATIENT_CHAPTERS : dietitianChapters(opts.patientId),
  }
}
