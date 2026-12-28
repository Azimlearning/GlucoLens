import type { AppProps } from "next/app"
import Head from "next/head"
import { AuthProvider } from "@/contexts/AuthContext"
import { ToastProvider } from "@/contexts/ToastContext"
import { ErrorBoundary } from "@/components/shared/ErrorBoundary"
import { Onboarding } from "@/components/shared/Onboarding"
import "@/styles/globals.css"
// Generated crew styles (docs/brand/crew.json). Imported here because Next's Pages
// Router only allows global CSS from _app — see DESIGN.md § Agent crew.
import "@/components/brand/agent-avatar.css"

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <title>GlucoLens — Clinical nutrition companion</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      <ErrorBoundary variant="page">
        <AuthProvider>
          <ToastProvider>
            <Component {...pageProps} />
            <Onboarding />
          </ToastProvider>
        </AuthProvider>
      </ErrorBoundary>
    </>
  )
}
