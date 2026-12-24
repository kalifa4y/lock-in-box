/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#20242e",
        paper: "#fffdf6",
        cream: "#fff6e5",
        lock: { DEFAULT: "#41b883", dark: "#2f9e6e", deep: "#1f7a54" },
        sun: "#ffb020",
        berry: { DEFAULT: "#ff6b6b", dark: "#b82e2e" },
        sky2: "#3ea6ff",
        grape: "#8b5cf6",
        cardboard: "#e8b06f",
      },
      fontFamily: {
        display: ["Segoe UI Variable Display", "ui-rounded", "Segoe UI", "system-ui", "sans-serif"],
        body: ["Segoe UI Variable Text", "Segoe UI", "system-ui", "sans-serif"],
      },
      boxShadow: {
        chunky: "0 4px 0 0 rgba(32,36,46,0.16)",
        card: "0 10px 30px rgba(32,36,46,0.08)",
      },
    },
  },
  plugins: [],
};
