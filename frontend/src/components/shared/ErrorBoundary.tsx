import { Component, type ErrorInfo, type ReactNode } from "react"
import { RefreshCw, TriangleAlert } from "lucide-react"
import { Button } from "./Button"

interface Props {
  children: ReactNode
  /** Custom fallback; receives a reset callback. */
  fallback?: (reset: () => void) => ReactNode
  /** "page" fills the viewport (used in _app); "section" fits inside a card/column. */
  variant?: "page" | "section"
}

interface State {
  hasError: boolean
}

/** Catches render errors so one broken card can't blank the whole app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (process.env.NODE_ENV !== "production") console.error("ErrorBoundary caught:", error, info.componentStack)
  }

  reset = () => this.setState({ hasError: false })

  render() {
    if (!this.state.hasError) return this.props.children
    if (this.props.fallback) return this.props.fallback(this.reset)
    const page = this.props.variant === "page"
    return (
      <div role="alert" className={page ? "flex min-h-screen items-center justify-center bg-gl-bg p-6" : "py-10"}>
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
          <div aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-lg bg-gl-red-soft text-gl-red-ink">
            <TriangleAlert className="h-6 w-6" />
          </div>
          <h2 className="font-display text-h3 font-semibold text-gl-ink">Something went wrong</h2>
          <p className="text-sm text-gl-stone-500">
            This part of GlucoLens hit an unexpected problem. Your data is safe — try again, or reload the page.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" size="sm" leftIcon={<RefreshCw />} onClick={this.reset}>
              Try again
            </Button>
            {page && (
              <Button variant="ghost" size="sm" onClick={() => window.location.assign("/")}>
                Go to start
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }
}
