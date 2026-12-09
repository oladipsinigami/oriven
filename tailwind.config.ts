import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        oriven: {
          canvas: '#160F0B',
          card: '#221813',
          elevated: '#2B1F18',
          well: '#19110D',
          cream: '#F4ECE0',
          'cream-soft': '#E7DAC6',
          secondary: '#C8B8A6',
          muted: '#9A8775',
          caramel: '#D49B63',
          olive: '#9EB05B',
          line: '#372920',
        },
      },
    },
  },
  plugins: [],
};

export default config;
