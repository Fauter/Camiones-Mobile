/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./contexts/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "#1E3A5F",
          50: "#E8EEF4",
          100: "#C5D4E5",
          200: "#9BB5D0",
          300: "#7196BB",
          400: "#4A78A6",
          500: "#1E3A5F",
          600: "#1A3354",
          700: "#152B47",
          800: "#11223A",
          900: "#0C1A2D",
        },
        accent: {
          DEFAULT: "#3B82F6",
          light: "#60A5FA",
          dark: "#2563EB",
        },
        success: {
          DEFAULT: "#10B981",
          light: "#34D399",
          dark: "#059669",
        },
        warning: {
          DEFAULT: "#F59E0B",
          light: "#FBBF24",
          dark: "#D97706",
        },
        danger: {
          DEFAULT: "#EF4444",
          light: "#F87171",
          dark: "#DC2626",
        },
        surface: {
          dark: "#0F1419",
          "dark-elevated": "#1A1F2E",
          "dark-card": "#232A3B",
          "dark-border": "#2D3548",
          light: "#F8FAFC",
          "light-elevated": "#FFFFFF",
          "light-card": "#FFFFFF",
          "light-border": "#E2E8F0",
        },
        text: {
          "dark-primary": "#F1F5F9",
          "dark-secondary": "#94A3B8",
          "dark-muted": "#64748B",
          "light-primary": "#0F172A",
          "light-secondary": "#475569",
          "light-muted": "#94A3B8",
        },
      },
      fontFamily: {
        sans: ["System"],
      },
    },
  },
  plugins: [],
};
