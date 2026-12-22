/**
 * Agent registry — the single source of truth for how each GlucoLens agent is
 * named, described and coloured in the UI. The artwork is the generated crew
 * (`components/brand/AgentAvatar.tsx` + `public/agents/<id>-badge.svg`, built
 * from docs/brand/crew.json); always render it through
 * `components/shared/AgentIcon.tsx`. Accent hexes here MUST match crew.json.
 *
 * Class strings are written out in full so Tailwind's JIT can see them.
 */
import type { AgentId } from "@/lib/types"

export interface AgentAccent {
  /** Hex for SVG strokes / charts. */
  hex: string
  /** Text colour on light surfaces (AA on gl-bg). */
  text: string
  /** Soft tinted fill used inside the icon frame. */
  softBg: string
  /** Frame border. */
  border: string
  /** Ring colour used for the running state. */
  ring: string
  /** Solid fill (progress segments, dots). */
  solid: string
}

export interface AgentDefinition {
  id: AgentId
  /** Backend agent number (Agent N in docs), null if unnumbered. */
  number: number | null
  /** Short name, e.g. "Vision". */
  name: string
  /** What it does, as a noun phrase — used in attributions ("Food recognition"). */
  role: string
  /** One-line description for tooltips / legends. */
  description: string
  /** Present-progressive label shown while it runs. */
  runningLabel: string
  /** Typical duration (ms) — drives the optimistic progress animation only. */
  typicalMs: number
  accent: AgentAccent
}

export const AGENTS: Record<AgentId, AgentDefinition> = {
  vision: {
    id: "vision",
    number: 1,
    name: "Vision",
    role: "Food recognition",
    description: "Identifies each dish and portion in your meal photo.",
    runningLabel: "Identifying dishes…",
    typicalMs: 9000,
    accent: {
      hex: "#A8702A",
      text: "text-agent-vision",
      softBg: "bg-[#F6E9D2]",
      border: "border-[#E6CFA6]",
      ring: "ring-agent-vision",
      solid: "bg-agent-vision",
    },
  },
  nutrition: {
    id: "nutrition",
    number: 2,
    name: "Nutrition",
    role: "Nutrition analysis",
    description: "Matches dishes to the Malaysian food database and totals carbs, GL and sodium.",
    runningLabel: "Calculating nutrition…",
    typicalMs: 2500,
    accent: {
      hex: "#3E7A4E",
      text: "text-agent-nutrition",
      softBg: "bg-[#E1ECE0]",
      border: "border-[#BFD5C0]",
      ring: "ring-agent-nutrition",
      solid: "bg-agent-nutrition",
    },
  },
  clinical: {
    id: "clinical",
    number: 3,
    name: "Clinical",
    role: "Clinical review",
    description: "Checks the meal against your targets, medications and allergens.",
    runningLabel: "Running clinical review…",
    typicalMs: 6000,
    accent: {
      hex: "#2A6E6E",
      text: "text-agent-clinical",
      softBg: "bg-[#DAE9E7]",
      border: "border-[#B5D2CF]",
      ring: "ring-agent-clinical",
      solid: "bg-agent-clinical",
    },
  },
  glucose: {
    id: "glucose",
    number: 4,
    name: "Glucose",
    role: "Glucose patterns",
    description: "Links your readings to meals and spots personal spike patterns.",
    runningLabel: "Analysing glucose patterns…",
    typicalMs: 2500,
    accent: {
      hex: "#A63D5A",
      text: "text-agent-glucose",
      softBg: "bg-[#F3DEE3]",
      border: "border-[#E3BCC7]",
      ring: "ring-agent-glucose",
      solid: "bg-agent-glucose",
    },
  },
  alert: {
    id: "alert",
    number: 5,
    name: "Alert",
    role: "Risk monitoring",
    description: "Flags target breaches and notifies you and your dietitian.",
    runningLabel: "Scanning for risk alerts…",
    typicalMs: 1500,
    accent: {
      hex: "#C0582A",
      text: "text-agent-alert",
      softBg: "bg-[#F6E1D5]",
      border: "border-[#EBC3AD]",
      ring: "ring-agent-alert",
      solid: "bg-agent-alert",
    },
  },
  report: {
    id: "report",
    number: 6,
    name: "Report",
    role: "Weekly report",
    description: "Compiles the week's meals and glucose into a clinical PDF.",
    runningLabel: "Compiling weekly report…",
    typicalMs: 12000,
    accent: {
      hex: "#4B53A0",
      text: "text-agent-report",
      softBg: "bg-[#E2E3F2]",
      border: "border-[#C3C6E4]",
      ring: "ring-agent-report",
      solid: "bg-agent-report",
    },
  },
  dashboard: {
    id: "dashboard",
    number: 7,
    name: "Dashboard",
    role: "Live dashboard",
    description: "Packages results and pushes them live to you and your dietitian.",
    runningLabel: "Updating your dashboard…",
    typicalMs: 2000,
    accent: {
      hex: "#5E5849",
      text: "text-agent-dashboard",
      softBg: "bg-[#ECE7DD]",
      border: "border-[#D6CDBB]",
      ring: "ring-agent-dashboard",
      solid: "bg-agent-dashboard",
    },
  },
  misinfo: {
    id: "misinfo",
    number: 8,
    name: "Fact-check",
    role: "Evidence check",
    description: "Searches trusted medical sources and weighs the claim against your profile.",
    runningLabel: "Checking the evidence…",
    typicalMs: 18000,
    accent: {
      hex: "#74407A",
      text: "text-agent-misinfo",
      softBg: "bg-[#EADDEB]",
      border: "border-[#D4BED6]",
      ring: "ring-agent-misinfo",
      solid: "bg-agent-misinfo",
    },
  },
  scheduling: {
    id: "scheduling",
    number: null,
    name: "Scheduling",
    role: "Meeting planner",
    description: "Drafts a focused consultation agenda from recent data.",
    runningLabel: "Drafting the meeting plan…",
    typicalMs: 9000,
    accent: {
      hex: "#2C77A0",
      text: "text-agent-scheduling",
      softBg: "bg-[#DCEAF2]",
      border: "border-[#B7D3E3]",
      ring: "ring-agent-scheduling",
      solid: "bg-agent-scheduling",
    },
  },
  orchestrator: {
    id: "orchestrator",
    number: 9,
    name: "Orchestrator",
    role: "Pipeline routing",
    description: "Routes each event through the right agents and records what ran.",
    runningLabel: "Routing to agents…",
    typicalMs: 300,
    accent: {
      hex: "#8A8F2A",
      text: "text-agent-orchestrator",
      softBg: "bg-[#ECEDD5]",
      border: "border-[#D3D5A6]",
      ring: "ring-agent-orchestrator",
      solid: "bg-agent-orchestrator",
    },
  },
}

export const AGENT_IDS = Object.keys(AGENTS) as AgentId[]

export function isAgentId(v: unknown): v is AgentId {
  return typeof v === "string" && v in AGENTS
}

/** Registry lookup that tolerates unknown ids (returns the dashboard agent's look). */
export function getAgent(id: string): AgentDefinition {
  return isAgentId(id) ? AGENTS[id] : { ...AGENTS.dashboard, id: id as AgentId, name: id, role: id }
}

/**
 * Expected agent order per backend event. Used for the optimistic "running"
 * state before the real `agent_trace` arrives; the trace then wins.
 */
export const PIPELINES = {
  meal_upload:   ["vision", "nutrition", "clinical", "dashboard"],
  meal_confirm:  ["alert", "dashboard"],
  glucose_entry: ["glucose", "alert", "dashboard"],
  misinfo:       ["misinfo", "dashboard"],
  weekly_report: ["report", "dashboard"],
  meeting_plan:  ["scheduling"],
  dashboard:     ["dashboard"],
} as const satisfies Record<string, readonly AgentId[]>

export type PipelineId = keyof typeof PIPELINES

/** The 8 pipeline agents shown in brand surfaces (login constellation, legends). */
export const CORE_AGENTS: AgentId[] = [
  "vision", "nutrition", "clinical", "glucose", "alert", "report", "dashboard", "misinfo",
]
