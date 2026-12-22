/**
 * GlucoLens design tokens v2 — "Clinical warmth, editorial confidence".
 * Every colour here is mirrored as a CSS variable in src/styles/globals.css.
 * See frontend/DESIGN.md for usage rules (contrast, roles, do/don't).
 *
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      screens: {
        xs: "420px",
      },
      colors: {
        // Brand — Turmeric Saffron (brand-* and gl-saffron-* are the same scale)
        brand: {
          50:  "#FAF1DF",
          100: "#F2DDB1",
          200: "#E8C98A",
          300: "#E2B469",
          400: "#D49A4E",
          500: "#C8893A",
          600: "#A8702A",
          700: "#82561E",
          800: "#623F14",
          900: "#4A2F10",
        },
        "gl-saffron": {
          50:  "#FAF1DF",
          100: "#F2DDB1",
          200: "#E8C98A",
          300: "#E2B469",
          400: "#D49A4E",
          500: "#C8893A",
          600: "#A8702A",
          700: "#82561E",
          800: "#623F14",
          900: "#4A2F10",
        },

        // Anchor tones
        "gl-ink":       "#1A1614",   // primary text, hero surfaces, sidebar
        "gl-ink-soft":  "#2B2622",   // secondary dark surface / hover on ink
        "gl-ink-line":  "#3A342F",   // hairlines on ink surfaces
        "gl-bg":        "#FBF8F3",   // app canvas
        "gl-bg-elev":   "#FFFDF8",   // cards
        "gl-bg-sunk":   "#F4F0E8",   // wells, inputs on cards, table headers

        // Warm stone neutrals. Text on light bg: use 500+ (AA). 400 = large/decorative only.
        "gl-stone": {
          50:  "#F1EDE4",
          100: "#E8E2D5",
          200: "#D6CDBB",
          300: "#B8AD96",
          400: "#8E8470",
          500: "#5E5849",
          600: "#3D3930",
        },

        // Traffic light — calibrated medical. base = fills/dots/bars, -soft = chip bg,
        // -ink = text on -soft (meets WCAG AA 4.5:1).
        "gl-green":      "#2D5F3F",
        "gl-green-soft": "#D8E4D6",
        "gl-green-ink":  "#24502F",
        "gl-amber":      "#B7791F",
        "gl-amber-soft": "#F2E2BC",
        "gl-amber-ink":  "#7A4E0E",
        "gl-red":        "#A33B2A",
        "gl-red-soft":   "#ECCEC4",
        "gl-red-ink":    "#842C1E",

        // Data-viz accents
        "gl-teal":      "#2D6A6A",
        "gl-teal-soft": "#CFE0DE",
        "gl-plum":      "#6B3F5C",
        "gl-plum-soft": "#E1CFD8",

        // Agent accents (see src/constants/agents.ts). One hue per agent, all earthy/muted.
        agent: {
          vision:       "#A8702A",
          nutrition:    "#3E7A4E",
          clinical:     "#2A6E6E",
          glucose:      "#A63D5A",
          alert:        "#C0582A",
          report:       "#4B53A0",
          dashboard:    "#5E5849",
          misinfo:      "#74407A",
          scheduling:   "#2C77A0",
          orchestrator: "#8A8F2A",
        },
      },

      fontFamily: {
        display: ['"General Sans"', '"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        sans:    ["Inter", "system-ui", "-apple-system", "sans-serif"],
        mono:    ['"JetBrains Mono"', "ui-monospace", '"SFMono-Regular"', "monospace"],
      },

      fontSize: {
        // Display scale — General Sans, used for key numerals and page heroes
        "display-xl": ["80px", { lineHeight: "1.0",  letterSpacing: "-0.03em" }],
        "display-lg": ["64px", { lineHeight: "1.02", letterSpacing: "-0.03em" }],
        "display":    ["48px", { lineHeight: "1.04", letterSpacing: "-0.025em" }],
        "metric-lg":  ["44px", { lineHeight: "1",    letterSpacing: "-0.03em" }],
        "metric":     ["32px", { lineHeight: "1",    letterSpacing: "-0.025em" }],
        "metric-sm":  ["24px", { lineHeight: "1",    letterSpacing: "-0.02em" }],
        // Headings
        "h1":         ["40px", { lineHeight: "1.1",  letterSpacing: "-0.02em" }],
        "h2":         ["32px", { lineHeight: "1.15", letterSpacing: "-0.015em" }],
        "h3":         ["24px", { lineHeight: "1.25", letterSpacing: "-0.01em" }],
        "h4":         ["20px", { lineHeight: "1.3",  letterSpacing: "-0.005em" }],
        // Body
        "body-lg":    ["18px", { lineHeight: "1.6"  }],
        "body":       ["16px", { lineHeight: "1.55" }],
        "sm":         ["14px", { lineHeight: "1.5"  }],
        "xs":         ["12px", { lineHeight: "1.5"  }],
        "2xs":        ["11px", { lineHeight: "1.4",  letterSpacing: "0.02em" }],
      },

      borderRadius: {
        sm:   "6px",
        DEFAULT: "10px",
        md:   "14px",
        lg:   "20px",
        xl:   "28px",
        pill: "999px",
      },

      boxShadow: {
        "gl-sm":   "0 1px 0 rgba(26,22,20,0.04), 0 1px 2px rgba(26,22,20,0.04)",
        "gl":      "0 2px 0 rgba(26,22,20,0.03), 0 8px 24px -10px rgba(26,22,20,0.10)",
        "gl-lg":   "0 4px 0 rgba(26,22,20,0.03), 0 24px 60px -20px rgba(26,22,20,0.18)",
        "gl-ink":  "0 1px 0 rgba(255,255,255,0.06) inset, 0 20px 50px -24px rgba(26,22,20,0.55)",
        "saffron": "0 1px 0 #E2B469 inset, 0 6px 16px -8px rgba(168,112,42,0.6)",
        "focus":   "0 0 0 3px rgba(200,137,58,0.35)",
      },

      transitionTimingFunction: {
        "spring-snap": "cubic-bezier(.2,.9,.3,1.1)",
        "spring-soft": "cubic-bezier(.34,1.56,.64,1)",
        "ease-gl":     "cubic-bezier(.2,.7,.2,1)",
      },

      transitionDuration: {
        fast: "140ms",
        DEFAULT: "260ms",
        slow: "460ms",
      },

      keyframes: {
        shimmer: {
          "0%":   { backgroundPosition: "-400px 0" },
          "100%": { backgroundPosition: "400px 0" },
        },
        fadeIn: {
          "0%":   { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        rise: {
          "0%":   { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        scaleIn: {
          "0%":   { opacity: "0", transform: "scale(0.96)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        slideUp: {
          "0%":   { opacity: "0", transform: "translateY(100%)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        agentPulse: {
          "0%":   { transform: "scale(1)",    opacity: "0.55" },
          "100%": { transform: "scale(1.45)", opacity: "0" },
        },
        progressIndeterminate: {
          "0%":   { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(250%)" },
        },
      },
      animation: {
        shimmer:          "shimmer 1.4s linear infinite",
        "fade-in":        "fadeIn 260ms cubic-bezier(.2,.7,.2,1) both",
        rise:             "rise 420ms cubic-bezier(.2,.7,.2,1) both",
        "scale-in":       "scaleIn 220ms cubic-bezier(.2,.7,.2,1) both",
        "slide-up":       "slideUp 320ms cubic-bezier(.2,.7,.2,1) both",
        "agent-pulse":    "agentPulse 1.6s cubic-bezier(.2,.7,.2,1) infinite",
        "spin-slow":      "spin 1.8s linear infinite",
        "progress-indeterminate": "progressIndeterminate 1.4s cubic-bezier(.2,.7,.2,1) infinite",
      },
    },
  },
  plugins: [],
}
