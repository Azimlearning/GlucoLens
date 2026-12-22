/* eslint-disable @next/next/no-img-element -- static local SVG badges; next/image adds nothing here */
import clsx from "clsx"
import AgentAvatar, { type AgentState } from "@/components/brand/AgentAvatar"
import { getAgent, isAgentId } from "@/constants/agents"
import type { AgentId, AgentVisualState } from "@/lib/types"

export type AgentIconSize = "xs" | "sm" | "md" | "lg" | "xl"

export interface AgentIconProps {
  agent: AgentId | string
  /** xs/sm (< 32px) render the flat badge; md/lg/xl render the full crew character. */
  size?: AgentIconSize
  /**
   * resting (default) = on its own, full colour · idle/pending = queued (grey) · running = working (bobs)
   * done = finished · fallback = finished on a fallback (amber marker) · error = failed · skipped = not run
   */
  state?: AgentVisualState
  /** Surface the icon sits on — sets the marker cut-out colour. */
  surface?: "light" | "ink"
  /** Pass when the agent's name is written next to the icon (hides it from screen readers). */
  decorative?: boolean
  className?: string
}

const PX: Record<AgentIconSize, number> = { xs: 20, sm: 28, md: 40, lg: 56, xl: 88 }

/** UI state → generated avatar state (the crew only has idle | running | done | error). */
export function toAvatarState(state: AgentVisualState): AgentState {
  switch (state) {
    case "running": return "running"
    case "error": return "error"
    case "idle":
    case "pending":
    case "skipped": return "idle"
    // resting, done and fallback all show the finished/content face
    default: return "done"
  }
}

const STATE_LABEL: Record<AgentVisualState, string> = {
  resting: "",
  idle: "waiting",
  pending: "waiting",
  running: "working",
  done: "done",
  fallback: "done using a fallback",
  error: "needs attention",
  skipped: "skipped",
}

const MARKER: Partial<Record<AgentVisualState, string>> = {
  running: "bg-brand-500 motion-safe:animate-pulse",
  done: "bg-gl-green",
  fallback: "bg-gl-amber",
  error: "bg-gl-red",
}

/**
 * The one way to show an agent. Same crew character for every agent — only the
 * accent colour and the prop change (see docs/brand/crew.json).
 *
 *   <AgentIcon agent="vision" size="md" state="running" />
 *   <AgentIcon agent="alert" size="xs" decorative />   // badge, name written beside it
 */
export function AgentIcon({ agent, size = "md", state = "resting", surface = "light", decorative, className }: AgentIconProps) {
  const def = getAgent(agent)
  const id = isAgentId(agent) ? agent : "dashboard"
  const px = PX[size]
  const label = `${def.name} agent${STATE_LABEL[state] ? `, ${STATE_LABEL[state]}` : ""}`
  const a11y = decorative
    ? { "aria-hidden": true as const }
    : { role: "img" as const, "aria-label": label, title: `${def.name} · ${def.role}` }
  const cutout = surface === "ink" ? "ring-gl-ink" : "ring-gl-bg-elev"

  // Small spots: the flat badge (circle + prop) reads better than the character.
  if (size === "xs" || size === "sm") {
    const marker = MARKER[state]
    return (
      <span {...a11y} className={clsx("relative inline-flex shrink-0", className)}>
        <img
          src={`/agents/${id}-badge.svg`}
          alt=""
          width={px}
          height={px}
          draggable={false}
          className={clsx(
            "block select-none transition-[opacity,filter] duration ease-gl",
            (state === "idle" || state === "pending" || state === "skipped") && "opacity-50 grayscale",
          )}
        />
        {marker && (
          <span
            aria-hidden="true"
            className={clsx("absolute -bottom-0.5 -right-0.5 rounded-full ring-2", size === "xs" ? "h-2 w-2" : "h-2.5 w-2.5", marker, cutout)}
          />
        )}
      </span>
    )
  }

  return (
    <span {...a11y} className={clsx("relative inline-flex shrink-0", state === "skipped" && "opacity-60", className)}>
      <AgentAvatar agent={id} state={toAvatarState(state)} size={px} decorative />
      {state === "fallback" && (
        <span
          aria-hidden="true"
          className={clsx(
            "absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full bg-gl-amber font-bold leading-none text-white ring-2",
            size === "md" ? "h-4 w-4 text-[10px]" : "h-5 w-5 text-xs",
            cutout,
          )}
        >
          !
        </span>
      )}
    </span>
  )
}
