/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "rgb(var(--ink) / <alpha-value>)",
        paper: "rgb(var(--paper) / <alpha-value>)",
        cream: "rgb(var(--cream) / <alpha-value>)",
        lock: {
          DEFAULT: "rgb(var(--lock) / <alpha-value>)",
          dark: "rgb(var(--lock-dark) / <alpha-value>)",
          deep: "rgb(var(--lock-deep) / <alpha-value>)",
        },
        sun: "rgb(var(--sun) / <alpha-value>)",
        berry: {
          DEFAULT: "rgb(var(--berry) / <alpha-value>)",
          dark: "rgb(var(--berry-dark) / <alpha-value>)",
        },
        sky2: "rgb(var(--sky2) / <alpha-value>)",
        grape: "rgb(var(--grape) / <alpha-value>)",
      },
      fontFamily: {
        display: ["'YouTube Marquee'", "'Segoe UI Variable Display'", "ui-rounded", "Segoe UI", "system-ui", "sans-serif"],
        body: ["Segoe UI Variable Text", "Segoe UI", "system-ui", "sans-serif"],
      },
      boxShadow: {
        chunky: "none",
        card: "none",
      },
    },
  },
  plugins: [],
};
