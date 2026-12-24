/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#F4F1EA",
        paper: "#0D0D10",
        cream: "#17171C",
        lock: { DEFAULT: "#FF0421", dark: "#C7041B", deep: "#FF0421" },
        sun: "#FF0421",
        berry: { DEFAULT: "#FF0421", dark: "#FF7A6B" },
        sky2: "#A8A29E",
        grape: "#A39E93",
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
