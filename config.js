// Wealth Flow Ledger - System Configuration
const CONFIG = {
  supabase: {
    url: 'https://oeszzsnvpgjcyfpxrtci.supabase.co',
    anonKey: 'sb_publishable_KrBa7utGa-WxCTRvebvgqg_pqP8CqJd',
  },
  app: {
    name: 'Wealth Flow Ledger',
    tagline: 'Money Flow, Chit Funds, Loans & Interest Tracker',
    currency: '₹',
    locale: 'en-IN',
  }
};

if (typeof window !== 'undefined') {
  window.CONFIG = CONFIG;
}
