/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./dashboard.html",
    "./popup.html",
    "./tool.html",
    "./organize.html",
    "./viewer.html",
    "./tool-app.mjs",
    "./dashboard.js",
    "./lib/**/*.mjs",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        void: {
          DEFAULT: "#050508",
          raised: "#0a0a10",
          surface: "#0f0f16",
        },
      },
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Inter",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      boxShadow: {
        glass: "inset 0 1px 0 0 rgba(255,255,255,0.08)",
        "glow-sm": "0 0 28px -8px rgba(139, 92, 246, 0.4)",
        "glow-md": "0 0 56px -12px rgba(167, 139, 250, 0.42)",
        float: "0 24px 48px -12px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.05)",
      },
      transitionTimingFunction: {
        premium: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
      transitionDuration: {
        350: "350ms",
        450: "450ms",
      },
      keyframes: {
        ambient: {
          "0%, 100%": { opacity: "0.35" },
          "50%": { opacity: "0.6" },
        },
        "soft-pulse": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.65" },
        },
      },
      animation: {
        ambient: "ambient 14s ease-in-out infinite",
        "soft-pulse": "soft-pulse 3s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
