/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        brand: {
          50:  '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4F46E5',
          700: '#4338CA',
        },
        violet: { 500: '#7C3AED', 600: '#6D28D9' },
        surface: {
          DEFAULT: '#FFFFFF',
          2: '#F7F8FA',
          3: '#F1F3F7',
        },
        border: { DEFAULT: '#E8EAED', strong: '#CBD5E1' },
        ink:    { DEFAULT: '#0F172A', sub: '#64748B', muted: '#94A3B8' },
      },
      borderRadius: {
        card:   '20px',
        dialog: '24px',
        btn:    '14px',
        input:  '14px',
      },
      boxShadow: {
        card:    '0 10px 40px rgba(15,23,42,0.06)',
        'card-md': '0 4px 16px rgba(15,23,42,0.08)',
        hover:   '0 20px 60px rgba(15,23,42,0.10)',
        brand:   '0 8px 32px rgba(79,70,229,0.22)',
        'inner-sm': 'inset 0 1px 0 rgba(255,255,255,0.8)',
      },
    },
  },
  plugins: [],
}
