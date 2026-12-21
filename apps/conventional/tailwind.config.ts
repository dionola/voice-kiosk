import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/ui/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/kiosk/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/pos/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/board/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/admin/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/status/src/**/*.{js,ts,jsx,tsx,mdx}",
    "../../packages/receipt/src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          red: "#E4002B",
          yellow: "#FFC72C",
          ink: "#1A1A1A",
        },
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
