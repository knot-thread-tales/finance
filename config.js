// Wealth Flow Ledger - System Configuration
const CONFIG = {
  supabase: {
    url: 'https://tcsyauxkchynhiwkycoz.supabase.co',
    anonKey: 'sb_publishable_Kr4eCoIF98CXihaVh1IcUw_j5HVZoBN',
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
