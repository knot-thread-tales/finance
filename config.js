// ============================================================
// Personal Finance Management System — Configuration
// Edit ONLY this file to point the app at your Supabase project
// or re-theme it. Both index.html and admin.html load this file.
// ============================================================

const CONFIG = {
  supabase: {
    // Replace with your own Supabase project — see README.md
    url: 'https://tcsyauxkchynhiwkycoz.supabase.co',
    anonKey: 'sb_publishable_Kr4eCoIF98CXihaVh1IcUw_j5HVZoBN',
  },
  app: {
    name: 'Wealth Ledger',
    tagline: 'Your complete financial picture, in one place.',
    currency: '₹',
    currencyCode: 'INR',
    locale: 'en-IN',
  },
  pagination: {
    rowsPerPage: 25,
  },
  search: {
    debounceMs: 300,
  },
  // ── Theme ──────────────────────────────────────────────────
  // Mirrors the CSS custom properties in the ":root" tokens block
  // of styles.css / admin.css. Edit values here to re-theme the
  // whole app — no need to touch the CSS files. applyTheme() in
  // app.js / admin.js pushes these onto :root at load.
  theme: {
    colors: {
      primary:      '#4F46E5',
      primaryDark:  '#4338CA',
      primaryLight: '#818CF8',
      secondary:    '#0EA5E9',
      accent:       '#8B5CF6',
      bg:           '#F7F8FB',
      surface:      '#FFFFFF',
      text:         '#161A23',
      text2:        '#5B6270',
      text3:        '#9AA1AE',
      income:       '#16A34A',
      expense:      '#DC2626',
      investment:   '#2563EB',
      warning:      '#D97706',
      neutral:      '#6B7280',
      success:      '#16A34A',
      error:        '#DC2626',
      border:       '#E7E9F0',
      borderDark:   '#D3D7E2',
    },
    radius: {
      sm:   '8px',
      md:   '14px',
      lg:   '20px',
      xl:   '28px',
      full: '9999px',
    },
    shadow: {
      sm: '0 1px 2px rgba(22,26,35,.05), 0 1px 4px rgba(22,26,35,.04)',
      md: '0 4px 12px rgba(22,26,35,.08), 0 1px 4px rgba(22,26,35,.05)',
      lg: '0 12px 32px rgba(22,26,35,.12), 0 2px 8px rgba(22,26,35,.06)',
      xl: '0 24px 64px rgba(22,26,35,.16)',
    },
    transition: {
      fast: '140ms ease',
      mid:  '260ms ease',
      slow: '420ms ease',
    },
    font: {
      display: "'Sora', system-ui, -apple-system, sans-serif",
      body:    "'Inter', system-ui, -apple-system, sans-serif",
      mono:    "'JetBrains Mono', ui-monospace, monospace",
    },
    layout: {
      maxWidth: '1320px',
    },
  },
};

Object.freeze(CONFIG);
