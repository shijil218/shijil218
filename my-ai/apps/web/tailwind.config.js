/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'Noto Sans Malayalam', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'system-ui', 'sans-serif'] },
      colors: { brand: { 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed' } },
      keyframes: { pop: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } } },
      animation: { pop: 'pop .25s ease-out' },
    },
  },
  plugins: [],
};
