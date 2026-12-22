import { Html, Head, Main, NextScript } from "next/document"

export default function Document() {
  return (
    <Html lang="en-MY">
      <Head>
        <meta name="description" content="GlucoLens turns a meal photo into clinical insight for people living with type 2 diabetes in Malaysia — and shares it with their dietitian." />
        <meta name="theme-color" content="#1A1614" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/logo-mark.svg" />

        {/* General Sans (display) — Fontshare */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link href="https://api.fontshare.com/v2/css?f[]=general-sans@500,600,700&display=swap" rel="stylesheet" />

        {/* Inter (UI) + JetBrains Mono (data) — Google Fonts */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </Head>
      <body className="bg-gl-bg text-gl-ink antialiased">
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
