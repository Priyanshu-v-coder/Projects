import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          bg: "var(--brand-bg, #f7f1e8)",
          cream: "var(--brand-cream, #fffaf2)",
          sand: "var(--brand-sand, #eee3d5)",
          brown: "var(--brand-brown, #38251d)",
          "brown-light": "var(--brand-brown-light, #684a39)",
          caramel: "var(--brand-caramel, #c58b55)",
          gold: "var(--brand-gold, #e8c99d)",
          text: "var(--brand-text, #34251e)",
          muted: "var(--brand-muted, #6b594f)",
          line: "var(--brand-line, #e8ddd0)",
          green: "var(--brand-green, #577b57)",
        },
      },
      fontFamily: {
        serif: ["Georgia", "Cambria", "Times New Roman", "serif"],
        sans: ["Arial", "Helvetica", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
