const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: { bg: c('bg'), surface: c('surface'), ink: c('ink'), muted: c('muted'), line: c('line'), forest: c('forest'), emerald: c('emerald'), tint: c('tint') },
      fontFamily: { display: ['"Bricolage Grotesque"', 'ui-sans-serif', 'system-ui', 'sans-serif'], sans: ['"Public Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
