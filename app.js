// Wealth Flow Ledger — Money Flow, Chit Funds, Loans & Interest Tracker
// Zero-build Vanilla JS implementation with Supabase integration

(function () {
  // Helper: UUID Generator for Supabase UUID compatibility
  function generateUUID() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // Default Config (used only until the real row loads from Supabase)
  const INITIAL_CONFIG = {
    monthlyIncome: 0,
    currencySymbol: '₹',
    estimatedLivingExpenses: 0
  };

  // Simple toast notification so DB write failures are never silent
  function showToast(message, type = 'error') {
    let container = document.getElementById('wfl-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'wfl-toast-container';
      container.style.cssText = 'position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;max-width:360px;';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    const bg = type === 'error' ? '#dc2626' : type === 'success' ? '#059669' : '#334155';
    toast.style.cssText = `background:${bg};color:#fff;padding:10px 14px;border-radius:10px;font-size:12.5px;font-weight:500;box-shadow:0 4px 12px rgba(0,0,0,.2);`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), type === 'error' ? 6000 : 3500);
  }

  // Shared form-busy helper: spinner + disabled fields while a request is in flight.
  function setFormBusy(form, busy, savingLabel = 'Saving…') {
    if (!form) return;
    const btn = form.querySelector('button[type="submit"]');
    const fields = Array.from(form.elements);
    if (busy) {
      if (btn) {
        btn.dataset.originalHtml = btn.innerHTML;
        btn.innerHTML = `<span class="inline-flex items-center gap-1.5"><i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i>${savingLabel}</span>`;
      }
      fields.forEach(el => { el.disabled = true; });
      if (window.lucide) window.lucide.createIcons();
    } else {
      if (btn && btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
        delete btn.dataset.originalHtml;
      }
      fields.forEach(el => { el.disabled = false; });
      if (window.lucide) window.lucide.createIcons();
    }
  }

  // Global Config fallback
  const defaultConfigUrl = window.CONFIG?.supabase?.url || '';
  const defaultConfigKey = window.CONFIG?.supabase?.anonKey || '';

  // Application State — all record data now lives in Supabase only.
  // Arrays start empty and are populated exclusively by syncFromSupabase().
  let state = {
    activeTab: 'overview',
    searchQuery: '',
    modalType: 'none', // 'none' | 'chit' | 'loan' | 'lent' | 'repayment' | 'config' | 'schedule' | 'supabase_config' | 'expense'
    selectedItem: null,
    isLoading: true,
    syncError: null,
    session: null,
    paidChecklist: {},
    supabaseUrl: localStorage.getItem('wfl_supabase_url') || defaultConfigUrl,
    supabaseKey: localStorage.getItem('wfl_supabase_key') || defaultConfigKey,
    supabaseConnected: false,
    configId: null,
    config: INITIAL_CONFIG,
    chitts: [],
    loans: [],
    moneyLent: [],
    expenses: []
  };

  // Supabase Integration Client
  let supabase = null;

  function initSupabase() {
    state.isLoading = true;
    state.syncError = null;
    if (window.supabase && state.supabaseUrl && state.supabaseKey) {
      try {
        supabase = window.supabase.createClient(state.supabaseUrl, state.supabaseKey);
        state.supabaseConnected = true;
        // Fires immediately with the current session (if any), then again on
        // every sign-in/sign-out. This is the single source of truth for
        // whether we're allowed to talk to the data tables.
        supabase.auth.onAuthStateChange((_event, session) => {
          state.session = session;
          if (session) {
            syncFromSupabase();
          } else {
            resetDataState();
            state.isLoading = false;
            render();
          }
        });
      } catch (e) {
        console.warn('Supabase init failed:', e);
        supabase = null;
        state.supabaseConnected = false;
        state.isLoading = false;
        state.syncError = 'Could not connect to Supabase: ' + e.message;
        render();
      }
    } else {
      supabase = null;
      state.supabaseConnected = false;
      state.isLoading = false;
      state.syncError = window.supabase
        ? 'Supabase URL/Key are not configured.'
        : 'Supabase client library failed to load (check your network/CDN access).';
      render();
    }
  }

  function resetDataState() {
    state.chitts = [];
    state.loans = [];
    state.moneyLent = [];
    state.expenses = [];
    state.paidChecklist = {};
    state.configId = null;
    state.config = INITIAL_CONFIG;
    state.selectedItem = null;
    state.modalType = 'none';
    state.syncError = null;
  }

  // Row <-> app-state mappers (kept in one place so create/update/sync agree)
  function mapChitRow(c) {
    return {
      id: c.id,
      name: c.name,
      organizer: c.organizer || '',
      totalOutcomeAmount: Number(c.total_outcome_amount),
      monthlyInstallment: Number(c.monthly_installment),
      startDate: c.start_date,
      totalMonths: Number(c.total_months),
      completedMonths: Number(c.completed_months),
      dueDayOfMonth: Number(c.due_day_of_month || 5),
      status: c.status || 'active',
      auctionMonth: c.auction_month,
      actualReceivedAmount: c.actual_received_amount ? Number(c.actual_received_amount) : undefined,
      notes: c.notes || ''
    };
  }

  function mapLoanRow(l) {
    return {
      id: l.id,
      name: l.name,
      lender: l.lender,
      principalAmount: Number(l.principal_amount),
      interestRate: Number(l.interest_rate),
      totalMonths: Number(l.total_months),
      startDate: l.start_date,
      monthlyEmi: Number(l.monthly_emi),
      completedEmis: Number(l.completed_emis),
      dueDayOfMonth: Number(l.due_day_of_month || 10),
      status: l.status || 'active',
      notes: l.notes || ''
    };
  }

  function mapLentRow(m) {
    return {
      id: m.id,
      borrowerName: m.borrower_name,
      principalAmount: Number(m.principal_amount),
      dateGiven: m.date_given,
      interestRate: Number(m.interest_rate),
      interestType: m.interest_type,
      status: m.status || 'active',
      completionDate: m.completion_date,
      notes: m.notes || '',
      repayments: (m.repayments || []).map(mapRepaymentRow)
    };
  }

  function mapRepaymentRow(r) {
    return {
      id: r.id,
      date: r.date,
      amount: Number(r.amount),
      type: r.type,
      note: r.note || ''
    };
  }

  function mapExpenseRow(e) {
    return {
      id: e.id,
      name: e.name,
      amount: Number(e.amount),
      category: e.category,
      dueDayOfMonth: Number(e.due_day_of_month || 1),
      isActive: e.is_active !== false
    };
  }

  async function syncFromSupabase() {
    if (!supabase) {
      state.isLoading = false;
      render();
      return;
    }
    const errors = [];

    try {
      // 1. User Config (single row table)
      const { data: cfg, error: cfgErr } = await supabase.from('user_config').select('*').limit(1).maybeSingle();
      if (cfgErr) { errors.push('user_config: ' + cfgErr.message); }
      if (cfg) {
        state.configId = cfg.id;
        state.config = {
          monthlyIncome: Number(cfg.monthly_income),
          currencySymbol: cfg.currency_symbol || '₹',
          estimatedLivingExpenses: Number(cfg.estimated_living_expenses)
        };
      }

      // 2. Chit Funds
      const { data: ch, error: chErr } = await supabase.from('chitt_funds').select('*').order('created_at', { ascending: true });
      if (chErr) errors.push('chitt_funds: ' + chErr.message);
      state.chitts = (ch || []).map(mapChitRow);

      // 3. Loans
      const { data: ln, error: lnErr } = await supabase.from('loans').select('*').order('created_at', { ascending: true });
      if (lnErr) errors.push('loans: ' + lnErr.message);
      state.loans = (ln || []).map(mapLoanRow);
      if (!lnErr) await autoLogLoanEmis();

      // 4. Money Lent & Repayments
      const { data: ml, error: mlErr } = await supabase.from('money_lent').select('*, repayments(*)').order('created_at', { ascending: true });
      if (mlErr) errors.push('money_lent: ' + mlErr.message);
      state.moneyLent = (ml || []).map(mapLentRow);

      // 5. Fixed Expenses
      const { data: ex, error: exErr } = await supabase.from('fixed_expenses').select('*').order('created_at', { ascending: true });
      if (exErr) errors.push('fixed_expenses: ' + exErr.message);
      state.expenses = (ex || []).map(mapExpenseRow);

      // 6. Paid Checklist
      const { data: pc, error: pcErr } = await supabase.from('paid_checklist').select('*');
      if (pcErr) errors.push('paid_checklist: ' + pcErr.message);
      const checklistObj = {};
      (pc || []).forEach(item => { checklistObj[item.item_key] = item.is_paid; });
      state.paidChecklist = checklistObj;

      if (errors.length > 0) {
        console.error('Supabase sync errors:', errors);
        state.syncError = 'Some data failed to load from Supabase: ' + errors.join('; ');
        showToast('Failed to load some data from Supabase — check console for details.', 'error');
      } else {
        state.syncError = null;
      }
    } catch (err) {
      console.error('Supabase sync error:', err);
      state.syncError = 'Could not reach Supabase: ' + err.message;
      showToast(state.syncError, 'error');
    }

    state.isLoading = false;
    render();
  }

  // Formatting & Financial Calculation Helpers
  function formatCurrency(amount, symbol = '₹') {
    const safe = isNaN(amount) ? 0 : Math.round(amount);
    return `${symbol}${safe.toLocaleString('en-IN')}`;
  }

  function ordinalSuffix(day) {
    const d = Number(day) || 0;
    if (d % 10 === 1 && d % 100 !== 11) return 'st';
    if (d % 10 === 2 && d % 100 !== 12) return 'nd';
    if (d % 10 === 3 && d % 100 !== 13) return 'rd';
    return 'th';
  }

  // Whole-month "anniversary day" counter — used for interest crediting.
  // No proration: a month only counts once its anniversary day-of-month has
  // been reached or passed (e.g. lent on the 15th → the next full month of
  // interest is only credited once the calendar reaches the 15th again).
  function calculateMonthsDifference(fromDateStr, toDateStr = new Date().toISOString().slice(0, 10)) {
    const from = new Date(fromDateStr);
    const to = new Date(toDateStr);
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || to < from) return 0;
    let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
    if (to.getDate() < from.getDate()) months -= 1;
    return Math.max(0, months);
  }

  function formatMonthYear(dateStr) {
    if (!dateStr) return 'N/A';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  function calculateChitMetrics(chit) {
    const remainingMonths = Math.max(0, chit.totalMonths - chit.completedMonths);
    const totalPaid = chit.monthlyInstallment * chit.completedMonths;
    const remainingAmount = chit.monthlyInstallment * remainingMonths;
    const isCompleted = chit.completedMonths >= chit.totalMonths || chit.status === 'completed';
    const progressPercent = Math.min(100, Math.round((chit.completedMonths / (chit.totalMonths || 1)) * 100));

    let expectedOutcomeDate = 'Completed';
    if (!isCompleted) {
      const target = new Date();
      target.setMonth(target.getMonth() + remainingMonths);
      expectedOutcomeDate = target.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }

    return { remainingMonths, totalPaid, remainingAmount, expectedOutcomeDate, isCompleted, progressPercent };
  }

  function calculateLoanMetrics(loan) {
    const remainingEmis = Math.max(0, loan.totalMonths - loan.completedEmis);
    const totalPaidSoFar = loan.monthlyEmi * loan.completedEmis;
    const remainingAmount = loan.monthlyEmi * remainingEmis;
    const isCompleted = loan.completedEmis >= loan.totalMonths || loan.status === 'completed';
    const progressPercent = Math.min(100, Math.round((loan.completedEmis / (loan.totalMonths || 1)) * 100));

    let expectedPayoffDate = 'Payoff Completed';
    if (!isCompleted) {
      const target = new Date();
      target.setMonth(target.getMonth() + remainingEmis);
      expectedPayoffDate = target.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }

    return { remainingEmis, totalPaidSoFar, remainingAmount, expectedPayoffDate, isCompleted, progressPercent };
  }

  function calculateLentMetrics(item) {
    const endDateStr = item.status === 'completed' && item.completionDate ? item.completionDate : new Date().toISOString().slice(0, 10);
    const monthsElapsed = calculateMonthsDifference(item.dateGiven, endDateStr);

    let monthlyInterestAmount = 0;
    if (item.interestType === 'monthly_percent') {
      monthlyInterestAmount = item.principalAmount * (item.interestRate / 100);
    } else if (item.interestType === 'annual_percent') {
      monthlyInterestAmount = (item.principalAmount * (item.interestRate / 100)) / 12;
    } else if (item.interestType === 'fixed_monthly') {
      monthlyInterestAmount = item.interestRate;
    }

    const totalInterestEarned = monthlyInterestAmount * monthsElapsed;

    const interestReceivedSoFar = (item.repayments || [])
      .filter(r => r.type === 'interest')
      .reduce((sum, r) => sum + r.amount, 0);

    const principalRepaidSoFar = (item.repayments || [])
      .filter(r => r.type === 'principal')
      .reduce((sum, r) => sum + r.amount, 0);

    const pendingInterest = Math.max(0, totalInterestEarned - interestReceivedSoFar);
    const outstandingPrincipal = Math.max(0, item.principalAmount - principalRepaidSoFar);
    const totalExpectedOutcome = outstandingPrincipal + pendingInterest;
    const isCompleted = item.status === 'completed' || (outstandingPrincipal === 0 && pendingInterest <= 0);

    return {
      monthsElapsed,
      monthlyInterestAmount,
      totalInterestEarned,
      interestReceivedSoFar,
      principalRepaidSoFar,
      pendingInterest,
      outstandingPrincipal,
      totalExpectedOutcome,
      isCompleted
    };
  }

  // Calendar date of the Nth EMI (1-indexed) for a loan, based on its own
  // due_day_of_month. If the loan was disbursed after that day-of-month,
  // the first EMI falls in the following month (standard EMI convention).
  function getLoanEmiDate(loan, index) {
    const start = new Date(loan.startDate);
    const dueDay = loan.dueDayOfMonth || 5;
    let year = start.getFullYear();
    let month = start.getMonth();
    if (start.getDate() > dueDay) month += 1;
    month += (index - 1);
    return new Date(year, month, dueDay);
  }

  // How many of a loan's EMIs have a due date on/before `today` — i.e. how
  // many should already be considered "logged" regardless of whether anyone
  // manually clicked anything.
  function countDueEmisElapsed(loan, today = new Date()) {
    if (!loan.startDate || isNaN(new Date(loan.startDate).getTime())) return 0;
    let count = 0;
    for (let i = 1; i <= loan.totalMonths; i++) {
      if (getLoanEmiDate(loan, i) <= today) count = i; else break;
    }
    return count;
  }

  // Auto-logs EMIs whose due date has already passed. Only ever moves a
  // loan's completed count forward to match real elapsed time — it never
  // reduces it, so a manual correction (e.g. foreclosure, skipped EMI via
  // the -1 stepper) is never fought or overwritten by this. Runs once per
  // data load (page open / sign-in / reconnect), since there's no server
  // cron here — "auto" means "caught up next time the app is opened".
  async function autoLogLoanEmis() {
    if (!supabase) return;
    const today = new Date();
    const updates = [];
    for (const loan of state.loans) {
      if (loan.status !== 'active') continue;
      const dueCount = Math.min(loan.totalMonths, countDueEmisElapsed(loan, today));
      if (dueCount > loan.completedEmis) updates.push({ loan, dueCount });
    }
    if (updates.length === 0) return;

    for (const { loan, dueCount } of updates) {
      const { error } = await supabase.from('loans').update({ completed_emis: dueCount }).eq('id', loan.id);
      if (error) {
        console.error('Auto-log failed for loan', loan.name, error.message);
      } else {
        loan.completedEmis = dueCount;
      }
    }
    const names = updates.map(u => u.loan.name).join(', ');
    showToast(`Auto-logged this month's EMI for: ${names}`, 'success');
  }

  function calculateFixedDeductions() {
    const chittsDeduction = state.chitts
      .filter(c => c.status === 'active' && c.completedMonths < c.totalMonths)
      .reduce((sum, c) => sum + c.monthlyInstallment, 0);

    const loansDeduction = state.loans
      .filter(l => l.status === 'active' && l.completedEmis < l.totalMonths)
      .reduce((sum, l) => sum + l.monthlyEmi, 0);

    const expensesDeduction = state.expenses
      .filter(e => e.isActive)
      .reduce((sum, e) => sum + e.amount, 0);

    const totalFixedDeductions = chittsDeduction + loansDeduction + expensesDeduction;
    const totalOutflow = totalFixedDeductions + (state.config.estimatedLivingExpenses || 0);
    const netSurplus = state.config.monthlyIncome - totalOutflow;

    return { chittsDeduction, loansDeduction, expensesDeduction, totalFixedDeductions, netSurplus };
  }

  // Core Render Method
  function render() {
    const app = document.getElementById('app');
    if (!app) return;

    // While the very first Supabase fetch is in flight, show a loading
    // screen instead of any stale/fake data.
    if (state.isLoading) {
      app.innerHTML = `
        <div class="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500 py-24">
          <i data-lucide="loader-2" class="w-6 h-6 animate-spin"></i>
          <p class="text-sm font-medium">Loading your data from Supabase…</p>
        </div>
      `;
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    // Connected to Supabase but no signed-in user: show the login screen
    // instead of the app. Data tables are RLS-locked to authenticated users,
    // so there is nothing to show (or safely write) until this passes.
    if (state.supabaseConnected && !state.session) {
      app.innerHTML = renderLoginScreen();
      bindLoginEvents();
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    const summary = calculateFixedDeductions();
    const symbol = state.config.currencySymbol;

    app.innerHTML = `
      <!-- Header Bar -->
      <header class="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div class="flex flex-col sm:flex-row items-center justify-between py-3.5 gap-4">
            
            <div class="flex items-center gap-3">
              <div class="bg-gradient-to-tr from-indigo-600 to-emerald-500 p-2.5 rounded-xl text-white shadow-inner flex items-center justify-center">
                <i data-lucide="wallet" class="w-6 h-6"></i>
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <h1 class="font-bold text-lg sm:text-xl tracking-tight text-white font-display">
                    Wealth Flow Ledger
                  </h1>
                  <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${state.supabaseConnected ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'}">
                    ${state.supabaseConnected ? 'Supabase Active' : 'Not Connected'}
                  </span>
                </div>
                <p class="text-xs text-slate-400">
                  Monthly Outflows • Chit Funds • Loans & EMIs • Interest Earnings
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
              <div class="flex items-center gap-2 bg-slate-800/80 border border-slate-700/80 rounded-xl p-1.5 text-xs">
                <div class="px-2.5 py-1 rounded-lg bg-slate-900/60">
                  <span class="text-slate-400 block text-[10px] uppercase font-semibold">Fixed Outflow</span>
                  <span class="font-bold text-rose-400 text-sm">
                    ${formatCurrency(summary.totalFixedDeductions, symbol)}/mo
                  </span>
                </div>
                <div class="h-7 w-px bg-slate-700"></div>
                <div class="px-2.5 py-1 rounded-lg bg-slate-900/60">
                  <span class="text-slate-400 block text-[10px] uppercase font-semibold">Net Cash Surplus</span>
                  <span class="font-bold text-sm ${summary.netSurplus >= 0 ? 'text-emerald-400' : 'text-amber-400'}">
                    ${formatCurrency(summary.netSurplus, symbol)}
                  </span>
                </div>
              </div>

              <div class="flex items-center gap-1.5">
                ${state.session ? `
                <button id="btn-logout" class="p-2 rounded-lg bg-slate-800 hover:bg-rose-950/40 text-slate-300 hover:text-rose-300 border border-slate-700 transition" title="Signed in as ${state.session.user?.email || ''} — Sign Out">
                  <i data-lucide="log-out" class="w-4 h-4"></i>
                </button>` : ''}

                <button id="btn-supabase" class="p-2 rounded-lg ${state.supabaseConnected ? 'bg-emerald-900/50 text-emerald-300 border-emerald-700' : 'bg-slate-800 text-slate-200 border-slate-700'} border transition hover:bg-slate-700" title="Supabase Database Configuration">
                  <i data-lucide="database" class="w-4 h-4"></i>
                </button>

                <button id="btn-config" class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition" title="Configure Monthly Income & Parameters">
                  <i data-lucide="settings" class="w-4 h-4"></i>
                </button>

                <button id="btn-export" class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition" title="Export JSON Backup">
                  <i data-lucide="download" class="w-4 h-4"></i>
                </button>

                <label class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer" title="Import JSON Backup">
                  <i data-lucide="upload" class="w-4 h-4"></i>
                  <input type="file" id="input-import" accept=".json" class="hidden" />
                </label>

                <button id="btn-add-main" class="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs rounded-lg transition shadow-sm ml-1">
                  <i data-lucide="plus" class="w-4 h-4"></i>
                  <span>Add Record</span>
                </button>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1 overflow-x-auto pb-2 pt-1 no-scrollbar border-t border-slate-800/80">
            <button data-tab="overview" class="btn-tab flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition ${state.activeTab === 'overview' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
              <i data-lucide="layout-dashboard" class="w-4 h-4"></i>
              <span>Overview & Flow</span>
            </button>

            <button data-tab="deductions" class="btn-tab flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition ${state.activeTab === 'deductions' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
              <i data-lucide="calendar-clock" class="w-4 h-4"></i>
              <span>Monthly Fixed Deductions</span>
            </button>

            <button data-tab="chitts" class="btn-tab flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition ${state.activeTab === 'chitts' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
              <i data-lucide="piggy-bank" class="w-4 h-4 text-emerald-400"></i>
              <span>Chit Funds (Chitts)</span>
            </button>

            <button data-tab="loans" class="btn-tab flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition ${state.activeTab === 'loans' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
              <i data-lucide="landmark" class="w-4 h-4 text-amber-400"></i>
              <span>Loans & EMIs</span>
            </button>

            <button data-tab="lent" class="btn-tab flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition ${state.activeTab === 'lent' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
              <i data-lucide="hand-coins" class="w-4 h-4 text-cyan-400"></i>
              <span>Money Given on Interest</span>
            </button>
          </div>
        </div>
      </header>

      <!-- Main Body Container -->
      <main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

        ${state.syncError ? `
        <div class="flex items-start gap-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3.5 text-xs">
          <i data-lucide="alert-triangle" class="w-4 h-4 flex-shrink-0 mt-0.5"></i>
          <div>
            <p class="font-semibold">Supabase connection problem</p>
            <p class="mt-0.5 text-rose-700">${state.syncError}</p>
            <p class="mt-1 text-rose-700">Data shown below (if any) is not guaranteed to be current, and new records will not save until this is fixed. Check the Supabase icon in the header to review your URL/key.</p>
          </div>
        </div>` : ''}

        <!-- Search Bar -->
        <div class="flex items-center justify-between gap-4 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
          <div class="flex items-center gap-2.5 text-slate-400 w-full">
            <i data-lucide="search" class="w-4 h-4 flex-shrink-0"></i>
            <input
              id="search-box"
              type="text"
              placeholder="Search by name, bank, borrower, or chit group..."
              value="${state.searchQuery}"
              class="w-full text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none bg-transparent"
            />
            ${state.searchQuery ? `<button id="btn-clear-search" class="text-xs text-slate-400 hover:text-slate-600 px-2">Clear</button>` : ''}
          </div>
        </div>

        ${renderTabContent()}

      </main>

      <!-- Footer -->
      <footer class="bg-white border-t border-slate-200 py-6 mt-12 text-center text-xs text-slate-500">
        <div class="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>© Wealth Flow Ledger — ${state.supabaseConnected ? 'Connected to Supabase PostgreSQL Database' : 'Not Connected to Supabase'}</span>
          <span class="text-slate-400">Monthly Outflows • Chitts • Loans & EMIs • Interest Earnings</span>
        </div>
      </footer>

      ${renderModals()}
    `;

    bindEvents();
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  function renderLoginScreen() {
    return `
      <div class="flex-1 w-full flex items-center justify-center px-4 py-10 sm:py-16 bg-slate-950">
        <div class="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 sm:p-7 space-y-5">
          <div class="text-center space-y-2">
            <div class="mx-auto w-11 h-11 rounded-xl bg-gradient-to-tr from-indigo-600 to-emerald-500 flex items-center justify-center text-white shadow-inner">
              <i data-lucide="wallet" class="w-5 h-5"></i>
            </div>
            <div>
              <h1 class="font-bold text-lg text-slate-900 font-display">Wealth Flow Ledger</h1>
              <p class="text-xs text-slate-500 mt-0.5">Sign in to view and manage your finances</p>
            </div>
          </div>
          <form id="form-login" class="space-y-3.5" autocomplete="on">
            <div>
              <label for="login-email" class="block font-semibold text-slate-700 mb-1 text-xs">Email</label>
              <input
                type="email" id="login-email" name="email" required autocomplete="username" inputmode="email"
                class="w-full p-3 border border-slate-300 rounded-xl text-[16px] leading-tight focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </div>
            <div>
              <label for="login-password" class="block font-semibold text-slate-700 mb-1 text-xs">Password</label>
              <div class="relative">
                <input
                  type="password" id="login-password" name="password" required autocomplete="current-password"
                  class="w-full p-3 pr-11 border border-slate-300 rounded-xl text-[16px] leading-tight focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                />
                <button
                  type="button" id="btn-toggle-password" tabindex="-1"
                  class="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-slate-400 hover:text-slate-600"
                  aria-label="Show password" aria-pressed="false"
                >
                  <i data-lucide="eye" class="w-4 h-4 pointer-events-none"></i>
                </button>
              </div>
            </div>
            <div id="login-error" class="hidden text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5"></div>
            <button type="submit" class="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-sm shadow-md transition">Sign In</button>
          </form>
          <p class="text-center text-[11px] text-slate-400">No public sign-up — accounts are created directly in Supabase.</p>
        </div>
      </div>
    `;
  }

  function bindLoginEvents() {
    const form = document.getElementById('form-login');
    if (!form) return;

    const toggleBtn = document.getElementById('btn-toggle-password');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        const pwd = document.getElementById('login-password');
        const showing = pwd.type === 'text';
        pwd.type = showing ? 'password' : 'text';
        toggleBtn.setAttribute('aria-pressed', String(!showing));
        toggleBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        toggleBtn.innerHTML = `<i data-lucide="${showing ? 'eye' : 'eye-off'}" class="w-4 h-4 pointer-events-none"></i>`;
        if (window.lucide) window.lucide.createIcons();
        pwd.focus();
      };
    }

    form.onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-error');
      errBox.classList.add('hidden');
      if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }

      setFormBusy(form, true, 'Signing in…');
      const { error } = await supabase.auth.signInWithPassword({
        email: document.getElementById('login-email').value.trim(),
        password: document.getElementById('login-password').value
      });
      setFormBusy(form, false);

      if (error) {
        errBox.textContent = error.message;
        errBox.classList.remove('hidden');
        return;
      }
      // supabase.auth.onAuthStateChange picks up SIGNED_IN and loads data.
    };
  }

  function renderTabContent() {
    if (state.activeTab === 'overview') return renderOverview();
    if (state.activeTab === 'deductions') return renderDeductions();
    if (state.activeTab === 'chitts') return renderChitts();
    if (state.activeTab === 'loans') return renderLoans();
    if (state.activeTab === 'lent') return renderLent();
    return '';
  }

  function renderOverview() {
    const summary = calculateFixedDeductions();
    const symbol = state.config.currencySymbol;

    const activeChitts = state.chitts.filter(c => c.status === 'active');
    const chittsMonthlyTotal = activeChitts.reduce((sum, c) => sum + c.monthlyInstallment, 0);
    const totalChitOutcome = state.chitts.reduce((sum, c) => sum + c.totalOutcomeAmount, 0);

    const activeLoans = state.loans.filter(l => l.status === 'active');
    const loansMonthlyEmi = activeLoans.reduce((sum, l) => sum + l.monthlyEmi, 0);

    const lentMetrics = state.moneyLent.map(calculateLentMetrics);
    const totalInterestEarnedTillMonth = lentMetrics.reduce((sum, m) => sum + m.totalInterestEarned, 0);
    const totalPendingInterest = lentMetrics.reduce((sum, m) => sum + m.pendingInterest, 0);
    const totalOutstandingPrincipal = lentMetrics.reduce((sum, m) => sum + m.outstandingPrincipal, 0);

    return `
      <div class="space-y-6">
        
        <!-- Summary Cards Grid -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          
          <div data-tab-nav="deductions" class="card-nav bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer relative overflow-hidden">
            <div class="flex items-center justify-between mb-3">
              <span class="text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full uppercase tracking-wider">
                Fixed Outflow
              </span>
              <div class="p-2.5 bg-rose-50 text-rose-600 rounded-xl">
                <i data-lucide="arrow-down-circle" class="w-5 h-5"></i>
              </div>
            </div>
            <div class="mb-2">
              <div class="text-2xl font-bold text-slate-900 font-display">
                ${formatCurrency(summary.totalFixedDeductions, symbol)}
                <span class="text-xs font-normal text-slate-500 ml-1">/ mo</span>
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                Sum of Chitts + EMIs + Fixed Bills
              </p>
            </div>
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>Income: <strong class="text-slate-800">${formatCurrency(state.config.monthlyIncome, symbol)}</strong></span>
              <span class="font-semibold ${summary.netSurplus >= 0 ? 'text-emerald-600' : 'text-amber-600'}">
                Surplus: ${formatCurrency(summary.netSurplus, symbol)}
              </span>
            </div>
          </div>

          <div data-tab-nav="chitts" class="card-nav bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer relative overflow-hidden">
            <div class="flex items-center justify-between mb-3">
              <span class="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full uppercase tracking-wider">
                Chit Funds (${activeChitts.length} Active)
              </span>
              <div class="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
                <i data-lucide="piggy-bank" class="w-5 h-5"></i>
              </div>
            </div>
            <div class="mb-2">
              <div class="text-2xl font-bold text-slate-900 font-display">
                ${formatCurrency(chittsMonthlyTotal, symbol)}
                <span class="text-xs font-normal text-slate-500 ml-1">/ month</span>
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                Total Outcome Pool: <strong class="text-slate-800">${formatCurrency(totalChitOutcome, symbol)}</strong>
              </p>
            </div>
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span class="text-emerald-700 font-semibold">View Chitts →</span>
            </div>
          </div>

          <div data-tab-nav="loans" class="card-nav bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer relative overflow-hidden">
            <div class="flex items-center justify-between mb-3">
              <span class="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full uppercase tracking-wider">
                Loans (${activeLoans.length} Active)
              </span>
              <div class="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
                <i data-lucide="landmark" class="w-5 h-5"></i>
              </div>
            </div>
            <div class="mb-2">
              <div class="text-2xl font-bold text-slate-900 font-display">
                ${formatCurrency(loansMonthlyEmi, symbol)}
                <span class="text-xs font-normal text-slate-500 ml-1">/ month EMI</span>
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                Active Monthly EMIs
              </p>
            </div>
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span class="text-amber-700 font-semibold">View EMIs →</span>
            </div>
          </div>

          <div data-tab-nav="lent" class="card-nav bg-white rounded-2xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer relative overflow-hidden">
            <div class="flex items-center justify-between mb-3">
              <span class="text-[11px] font-semibold text-cyan-700 bg-cyan-50 border border-cyan-200 px-2.5 py-1 rounded-full uppercase tracking-wider">
                Money Given (${state.moneyLent.length} Persons)
              </span>
              <div class="p-2.5 bg-cyan-50 text-cyan-600 rounded-xl">
                <i data-lucide="hand-coins" class="w-5 h-5"></i>
              </div>
            </div>
            <div class="mb-2">
              <div class="text-2xl font-bold text-slate-900 font-display">
                ${formatCurrency(totalInterestEarnedTillMonth, symbol)}
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                Interest Earned (${formatCurrency(totalPendingInterest, symbol)} pending)
              </p>
            </div>
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>Outstanding: <strong class="text-slate-800">${formatCurrency(totalOutstandingPrincipal, symbol)}</strong></span>
            </div>
          </div>

        </div>

        <!-- Quick Actions Grid -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button id="quick-add-chit" class="p-4 bg-white hover:bg-emerald-50/50 border border-slate-200 hover:border-emerald-300 rounded-2xl shadow-sm text-left transition flex items-center justify-between group">
            <div class="flex items-center gap-3">
              <div class="p-3 bg-emerald-100 text-emerald-700 rounded-xl group-hover:scale-105 transition">
                <i data-lucide="piggy-bank" class="w-5 h-5"></i>
              </div>
              <div>
                <h3 class="font-bold text-sm text-slate-900">Add New Chit Fund</h3>
                <p class="text-xs text-slate-500">Track monthly chit installment & outcome</p>
              </div>
            </div>
            <i data-lucide="plus" class="w-5 h-5 text-slate-400 group-hover:text-emerald-600 transition"></i>
          </button>

          <button id="quick-add-loan" class="p-4 bg-white hover:bg-amber-50/50 border border-slate-200 hover:border-amber-300 rounded-2xl shadow-sm text-left transition flex items-center justify-between group">
            <div class="flex items-center gap-3">
              <div class="p-3 bg-amber-100 text-amber-700 rounded-xl group-hover:scale-105 transition">
                <i data-lucide="landmark" class="w-5 h-5"></i>
              </div>
              <div>
                <h3 class="font-bold text-sm text-slate-900">Add New Loan Entry</h3>
                <p class="text-xs text-slate-500">Track principal, rate & EMI schedule</p>
              </div>
            </div>
            <i data-lucide="plus" class="w-5 h-5 text-slate-400 group-hover:text-amber-600 transition"></i>
          </button>

          <button id="quick-add-lent" class="p-4 bg-white hover:bg-cyan-50/50 border border-slate-200 hover:border-cyan-300 rounded-2xl shadow-sm text-left transition flex items-center justify-between group">
            <div class="flex items-center gap-3">
              <div class="p-3 bg-cyan-100 text-cyan-700 rounded-xl group-hover:scale-105 transition">
                <i data-lucide="hand-coins" class="w-5 h-5"></i>
              </div>
              <div>
                <h3 class="font-bold text-sm text-slate-900">Record Money Given</h3>
                <p class="text-xs text-slate-500">Track interest earned till current month</p>
              </div>
            </div>
            <i data-lucide="plus" class="w-5 h-5 text-slate-400 group-hover:text-cyan-600 transition"></i>
          </button>
        </div>

      </div>
    `;
  }

  function renderDeductions() {
    const summary = calculateFixedDeductions();
    const symbol = state.config.currencySymbol;

    const activeChitts = state.chitts.filter(c => c.status === 'active' && c.completedMonths < c.totalMonths);
    const activeLoans = state.loans.filter(l => l.status === 'active' && l.completedEmis < l.totalMonths);
    const activeExpenses = state.expenses.filter(e => e.isActive);

    const allItems = [
      ...activeChitts.map(c => ({
        id: c.id,
        key: `chit_${c.id}`,
        name: c.name,
        type: 'Chit',
        amount: c.monthlyInstallment,
        dueDay: c.dueDayOfMonth,
        subtext: `Month ${c.completedMonths + 1} of ${c.totalMonths} (${c.totalMonths - c.completedMonths} left)`
      })),
      ...activeLoans.map(l => ({
        id: l.id,
        key: `loan_${l.id}`,
        name: l.name,
        type: 'Loan',
        amount: l.monthlyEmi,
        dueDay: l.dueDayOfMonth,
        subtext: `EMI ${l.completedEmis + 1} of ${l.totalMonths} (${l.totalMonths - l.completedEmis} left)`
      })),
      ...activeExpenses.map(e => ({
        id: e.id,
        key: `exp_${e.id}`,
        name: e.name,
        type: 'Bill/Expense',
        amount: e.amount,
        dueDay: e.dueDayOfMonth,
        subtext: `Fixed Category: ${e.category.toUpperCase()}`
      }))
    ].sort((a, b) => a.dueDay - b.dueDay);

    return `
      <div class="space-y-6">
        
        <div class="bg-gradient-to-r from-rose-950 via-slate-900 to-indigo-950 rounded-2xl p-6 text-white shadow-lg border border-rose-800/40">
          <div class="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="flex items-center gap-2">
                <div class="p-2 bg-rose-500/20 text-rose-400 rounded-xl border border-rose-500/30">
                  <i data-lucide="calendar-clock" class="w-6 h-6"></i>
                </div>
                <h2 class="text-xl font-bold font-display">Monthly Fixed Deductions Ledger</h2>
              </div>
              <p class="text-xs text-slate-300 max-w-xl">
                Consolidated view of mandatory monthly cash outflows: Chit Fund installments, Bank Loan EMIs, and Fixed recurring bills.
              </p>
            </div>

            <div class="flex items-center gap-3">
              <button id="btn-add-expense-page" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl transition shadow-md flex items-center gap-1.5">
                <i data-lucide="plus" class="w-4 h-4"></i>
                <span>New Fixed Bill</span>
              </button>
              <div class="bg-slate-800/90 border border-slate-700/80 p-3.5 rounded-xl text-right">
                <span class="text-[10px] uppercase font-bold text-slate-400 block">Total Monthly Deductions</span>
                <span class="text-xl font-bold text-rose-400 font-display">
                  ${formatCurrency(summary.totalFixedDeductions, symbol)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="p-5 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/60">
            <div>
              <h3 class="font-bold text-slate-900 text-base font-display">Chronological Monthly Payment Checklist</h3>
              <p class="text-xs text-slate-500">Sorted chronologically by due day of the month</p>
            </div>
          </div>

          <div class="divide-y divide-slate-100">
            ${allItems.map(item => {
              const isPaid = !!state.paidChecklist[item.key];
              return `
                <div class="p-4 flex items-center justify-between gap-4 hover:bg-slate-50 ${isPaid ? 'bg-emerald-50/30' : ''}">
                  <div class="flex items-center gap-3">
                    <button data-check-key="${item.key}" class="btn-check p-2 rounded-xl transition ${isPaid ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'}">
                      <i data-lucide="check-circle-2" class="w-5 h-5"></i>
                    </button>
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center">${item.dueDay}th</span>
                        <h4 class="font-bold text-sm ${isPaid ? 'line-through text-slate-500' : 'text-slate-900'}">${item.name}</h4>
                        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${item.type === 'Chit' ? 'bg-emerald-100 text-emerald-800' : item.type === 'Loan' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800'}">${item.type}</span>
                      </div>
                      <p class="text-xs text-slate-500 mt-0.5">${item.subtext}</p>
                    </div>
                  </div>
                  <div class="flex items-center gap-3">
                    <strong class="font-bold text-base font-display ${isPaid ? 'text-slate-500' : 'text-rose-600'}">${formatCurrency(item.amount, symbol)}</strong>
                    ${item.type === 'Bill/Expense' ? `
                      <button data-delete-expense="${item.id}" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

      </div>
    `;
  }

  function renderChitts() {
    const symbol = state.config.currencySymbol;
    const filtered = state.chitts.filter(c => c.name.toLowerCase().includes(state.searchQuery.toLowerCase()));

    return `
      <div class="space-y-6">
        
        <div class="bg-gradient-to-r from-emerald-900 via-slate-900 to-indigo-900 rounded-2xl p-6 text-white shadow-lg border border-emerald-800/40 flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold font-display">Chit Funds (Chitts) Tracker</h2>
            <p class="text-xs text-slate-300">Track active chit subscriptions, installment schedule, remaining months left, and expected outcome dates.</p>
          </div>
          <button id="btn-add-chit-page" class="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md flex items-center gap-1.5">
            <i data-lucide="plus" class="w-4 h-4"></i>
            <span>New Chit Group</span>
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          ${filtered.map(chit => {
            const metrics = calculateChitMetrics(chit);
            return `
              <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm hover:shadow-md">
                <div class="flex items-start justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 class="font-bold text-slate-900 text-base font-display">${chit.name}</h3>
                    <p class="text-xs text-slate-500">${chit.organizer || 'Self'} • Starts ${formatMonthYear(chit.startDate)}</p>
                  </div>
                  <div class="flex items-center gap-1">
                    <button data-edit-chit="${chit.id}" class="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500"><i data-lucide="edit-3" class="w-4 h-4"></i></button>
                    <button data-delete-chit="${chit.id}" class="p-1.5 hover:bg-rose-50 rounded-lg text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl">
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Target Outcome</span>
                    <span class="text-lg font-bold text-slate-900 font-display block">${formatCurrency(chit.totalOutcomeAmount, symbol)}</span>
                  </div>
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Monthly Installment</span>
                    <span class="text-lg font-bold text-emerald-600 font-display block">${formatCurrency(chit.monthlyInstallment, symbol)}/mo</span>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 text-xs">
                  <div class="bg-indigo-50 p-3 rounded-xl">
                    <span class="text-[10px] text-slate-500 block">Months Remaining</span>
                    <strong class="text-sm text-indigo-950 font-bold">${metrics.remainingMonths} Months Left</strong>
                  </div>
                  <div class="bg-emerald-50 p-3 rounded-xl">
                    <span class="text-[10px] text-slate-500 block">Expected Outcome Date</span>
                    <strong class="text-sm text-emerald-950 font-bold">${metrics.expectedOutcomeDate}</strong>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs mb-1">
                    <span>Paid: <strong>${chit.completedMonths}</strong> / ${chit.totalMonths} months</span>
                    <span>${metrics.progressPercent}%</span>
                  </div>
                  <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div class="bg-emerald-500 h-full" style="width: ${metrics.progressPercent}%"></div>
                  </div>
                </div>

                <div class="pt-2 flex items-center justify-between border-t border-slate-100">
                  <button data-chit-step="${chit.id}" data-delta="-1" class="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded-lg">-1 Month</button>
                  <button data-chit-step="${chit.id}" data-delta="1" class="px-3 py-1 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg">+1 Month Paid</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

      </div>
    `;
  }

  function renderLoans() {
    const symbol = state.config.currencySymbol;
    const filtered = state.loans.filter(l => l.name.toLowerCase().includes(state.searchQuery.toLowerCase()));

    return `
      <div class="space-y-6">
        
        <div class="bg-gradient-to-r from-amber-950 via-slate-900 to-indigo-900 rounded-2xl p-6 text-white shadow-lg border border-amber-800/40 flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold font-display">Loans & EMI Schedules Tracker</h2>
            <p class="text-xs text-slate-300">Track bank loans, EMI schedule breakdown, remaining EMI counts, and expected payoff dates.</p>
          </div>
          <button id="btn-add-loan-page" class="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md flex items-center gap-1.5">
            <i data-lucide="plus" class="w-4 h-4"></i>
            <span>New Loan Entry</span>
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          ${filtered.map(loan => {
            const metrics = calculateLoanMetrics(loan);
            return `
              <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm hover:shadow-md">
                <div class="flex items-start justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 class="font-bold text-slate-900 text-base font-display">${loan.name}</h3>
                    <p class="text-xs text-slate-500">Lender: ${loan.lender} • Started ${formatMonthYear(loan.startDate)}</p>
                  </div>
                  <div class="flex items-center gap-1">
                    <button data-schedule-loan="${loan.id}" class="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-lg text-xs font-semibold px-2 flex items-center gap-1">
                      <i data-lucide="list-ordered" class="w-3.5 h-3.5"></i> Schedule
                    </button>
                    <button data-edit-loan="${loan.id}" class="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500"><i data-lucide="edit-3" class="w-4 h-4"></i></button>
                    <button data-delete-loan="${loan.id}" class="p-1.5 hover:bg-rose-50 rounded-lg text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl">
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Original Principal</span>
                    <span class="text-lg font-bold text-slate-900 font-display block">${formatCurrency(loan.principalAmount, symbol)}</span>
                  </div>
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Monthly EMI</span>
                    <span class="text-lg font-bold text-amber-600 font-display block">${formatCurrency(loan.monthlyEmi, symbol)}/mo</span>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 text-xs">
                  <div class="bg-amber-50 p-3 rounded-xl">
                    <span class="text-[10px] text-slate-500 block">EMIs Remaining</span>
                    <strong class="text-sm text-amber-950 font-bold">${metrics.remainingEmis} Months Left</strong>
                  </div>
                  <div class="bg-indigo-50 p-3 rounded-xl">
                    <span class="text-[10px] text-slate-500 block">Expected Payoff Date</span>
                    <strong class="text-sm text-indigo-950 font-bold">${metrics.expectedPayoffDate}</strong>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs mb-1">
                    <span>Paid: <strong>${loan.completedEmis}</strong> / ${loan.totalMonths} EMIs</span>
                    <span>${metrics.progressPercent}%</span>
                  </div>
                  <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div class="bg-amber-500 h-full" style="width: ${metrics.progressPercent}%"></div>
                  </div>
                </div>

                <div class="pt-2 flex items-center justify-between border-t border-slate-100">
                  <button data-loan-step="${loan.id}" data-delta="-1" class="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 rounded-lg">-1 EMI</button>
                  <button data-loan-step="${loan.id}" data-delta="1" class="px-3 py-1 text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-lg">+1 EMI Paid</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

      </div>
    `;
  }

  function renderLent() {
    const symbol = state.config.currencySymbol;
    const filtered = state.moneyLent.filter(m => m.borrowerName.toLowerCase().includes(state.searchQuery.toLowerCase()));

    return `
      <div class="space-y-6">
        
        <div class="bg-gradient-to-r from-cyan-950 via-slate-900 to-indigo-950 rounded-2xl p-6 text-white shadow-lg border border-cyan-800/40 flex items-center justify-between">
          <div>
            <h2 class="text-xl font-bold font-display">Money Given on Interest Tracker</h2>
            <p class="text-xs text-slate-300">Track money lent, interest rates (% per month vaddi / per year), interest earned till current month, and repayment history.</p>
          </div>
          <button id="btn-add-lent-page" class="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md flex items-center gap-1.5">
            <i data-lucide="plus" class="w-4 h-4"></i>
            <span>Record Money Lent</span>
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          ${filtered.map(item => {
            const metrics = calculateLentMetrics(item);
            return `
              <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm hover:shadow-md">
                <div class="flex items-start justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 class="font-bold text-slate-900 text-base font-display">${item.borrowerName}</h3>
                    <p class="text-xs text-slate-500">Given on ${item.dateGiven}</p>
                  </div>
                  <div class="flex items-center gap-1">
                    <button data-edit-lent="${item.id}" class="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500"><i data-lucide="edit-3" class="w-4 h-4"></i></button>
                    <button data-delete-lent="${item.id}" class="p-1.5 hover:bg-rose-50 rounded-lg text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl">
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Principal Given</span>
                    <span class="text-lg font-bold text-slate-900 font-display block">${formatCurrency(item.principalAmount, symbol)}</span>
                  </div>
                  <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase">Interest Rate</span>
                    <span class="text-lg font-bold text-cyan-600 font-display block">
                      ${item.interestType === 'monthly_percent' ? `${item.interestRate}% / mo` : item.interestType === 'annual_percent' ? `${item.interestRate}% / yr` : `${formatCurrency(item.interestRate, symbol)} / mo`}
                    </span>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 text-xs">
                  <div class="bg-slate-100 p-3 rounded-xl">
                    <span class="text-[10px] text-slate-500 block">Duration Elapsed</span>
                    <strong class="text-sm text-slate-900 font-bold">${metrics.monthsElapsed} Months</strong>
                  </div>
                  <div class="bg-emerald-50 p-3 rounded-xl">
                    <span class="text-[10px] text-emerald-700 block">Interest Earned</span>
                    <strong class="text-sm text-emerald-950 font-bold">${formatCurrency(metrics.totalInterestEarned, symbol)}</strong>
                  </div>
                </div>

                <!-- Repayment Summary Pills -->
                ${(item.repayments && item.repayments.length > 0) ? `
                  <div class="bg-slate-50 p-3 rounded-xl space-y-2 text-xs">
                    <div class="flex items-center justify-between text-[11px] font-bold text-slate-600">
                      <span>Repayments Logged (${item.repayments.length})</span>
                      <span class="text-emerald-700">Recv: ${formatCurrency(metrics.interestReceivedSoFar, symbol)} int / ${formatCurrency(metrics.principalRepaidSoFar, symbol)} prin</span>
                    </div>
                    <div class="space-y-1 max-h-24 overflow-y-auto pr-1">
                      ${item.repayments.map(r => `
                        <div class="flex items-center justify-between text-[11px] text-slate-600 bg-white p-1.5 rounded-lg border border-slate-100">
                          <span>${r.date} • <strong class="${r.type === 'principal' ? 'text-indigo-600' : 'text-emerald-600'}">${r.type.toUpperCase()}</strong> ${r.note ? `(${r.note})` : ''}</span>
                          <strong class="text-slate-800">${formatCurrency(r.amount, symbol)}</strong>
                        </div>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}

                <div class="pt-2 flex items-center justify-between border-t border-slate-100">
                  <button data-toggle-settled="${item.id}" class="text-xs font-semibold px-2.5 py-1 rounded-lg border bg-slate-50 hover:bg-slate-100">
                    ${metrics.isCompleted ? 'Reopen Entry' : 'Mark Settled'}
                  </button>
                  <button data-repayment="${item.id}" class="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1">
                    <i data-lucide="receipt" class="w-3.5 h-3.5"></i>
                    <span>Log Repayment</span>
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

      </div>
    `;
  }

  // Render Modals
  function renderModals() {
    if (state.modalType === 'none') return '';

    if (state.modalType === 'config') {
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-lg font-display">Financial Parameters</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-config" class="space-y-4 text-xs">
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Currency Symbol</label>
                <input type="text" id="cfg-symbol" value="${state.config.currencySymbol}" required class="w-full p-2.5 border rounded-xl text-sm font-bold" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Monthly Net Income</label>
                <input type="number" id="cfg-income" value="${state.config.monthlyIncome}" required class="w-full p-2.5 border rounded-xl text-sm font-bold" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Estimated Living Expenses</label>
                <input type="number" id="cfg-living" value="${state.config.estimatedLivingExpenses}" required class="w-full p-2.5 border rounded-xl text-sm font-bold" />
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl shadow-md">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'supabase_config') {
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <div class="flex items-center gap-2">
                <i data-lucide="database" class="w-5 h-5 text-emerald-600"></i>
                <h3 class="font-bold text-slate-900 text-lg font-display">Supabase Integration Setup</h3>
              </div>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <p class="text-xs text-slate-600">
              Connect your Supabase PostgreSQL project to synchronize all money flow data live across devices.
            </p>
            <form id="form-supabase-config" class="space-y-4 text-xs">
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Supabase Project URL</label>
                <input type="url" id="sb-url" placeholder="https://xyzcompany.supabase.co" value="${state.supabaseUrl}" required class="w-full p-2.5 border rounded-xl font-mono text-xs" />
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Supabase Anon Public API Key</label>
                <input type="text" id="sb-key" placeholder="eyJhbGciOi..." value="${state.supabaseKey}" required class="w-full p-2.5 border rounded-xl font-mono text-xs" />
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Close</button>
                <button type="submit" class="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-md">Connect & Sync Live</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'chit') {
      const item = state.selectedItem || {};
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-lg font-display">${item.id ? 'Edit Chit Group' : 'Add New Chit Fund'}</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-chit" class="space-y-4 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Chit Name *</label>
                  <input type="text" id="chit-name" value="${item.name || ''}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Organizer / Company</label>
                  <input type="text" id="chit-org" value="${item.organizer || ''}" class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Target Pool Amount *</label>
                  <input type="number" id="chit-outcome" value="${item.totalOutcomeAmount || ''}" required class="w-full p-2.5 border rounded-xl font-bold" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Monthly Installment *</label>
                  <input type="number" id="chit-inst" value="${item.monthlyInstallment || ''}" required class="w-full p-2.5 border rounded-xl font-bold text-emerald-600" />
                </div>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Start Date *</label>
                  <input type="date" id="chit-start" value="${item.startDate || new Date().toISOString().slice(0, 10)}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Total Months *</label>
                  <input type="number" id="chit-total" value="${item.totalMonths || 25}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Paid Months</label>
                  <input type="number" id="chit-done" value="${item.completedMonths || 0}" required class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-md">Save Chit Fund</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'loan') {
      const item = state.selectedItem || {};
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-lg font-display">${item.id ? 'Edit Loan Entry' : 'Add New Loan Entry'}</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-loan" class="space-y-4 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Loan Name *</label>
                  <input type="text" id="loan-name" value="${item.name || ''}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Lender / Bank *</label>
                  <input type="text" id="loan-lender" value="${item.lender || ''}" required class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Principal Amount *</label>
                  <input type="number" id="loan-principal" value="${item.principalAmount || ''}" required class="w-full p-2.5 border rounded-xl font-bold" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Monthly EMI *</label>
                  <input type="number" id="loan-emi" value="${item.monthlyEmi || ''}" required class="w-full p-2.5 border rounded-xl font-bold text-amber-600" />
                </div>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Start Date *</label>
                  <input type="date" id="loan-start" value="${item.startDate || new Date().toISOString().slice(0, 10)}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Total Tenure (M)</label>
                  <input type="number" id="loan-total" value="${item.totalMonths || 12}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Paid EMIs</label>
                  <input type="number" id="loan-done" value="${item.completedEmis || 0}" required class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl shadow-md">Save Loan Entry</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'lent') {
      const item = state.selectedItem || {};
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-lg font-display">${item.id ? 'Edit Money Lent Record' : 'Record Money Given on Interest'}</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-lent" class="space-y-4 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Borrower Name *</label>
                  <input type="text" id="lent-borrower" value="${item.borrowerName || ''}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Principal Given *</label>
                  <input type="number" id="lent-principal" value="${item.principalAmount || ''}" required class="w-full p-2.5 border rounded-xl font-bold" />
                </div>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Date Given *</label>
                  <input type="date" id="lent-date" value="${item.dateGiven || new Date().toISOString().slice(0, 10)}" required class="w-full p-2.5 border rounded-xl" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Interest Rate *</label>
                  <input type="number" step="0.1" id="lent-rate" value="${item.interestRate || ''}" required class="w-full p-2.5 border rounded-xl font-bold text-cyan-600" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Interest Mode</label>
                  <select id="lent-type" class="w-full p-2.5 border rounded-xl">
                    <option value="monthly_percent" ${item.interestType === 'monthly_percent' ? 'selected' : ''}>% per Month (Vaddi)</option>
                    <option value="annual_percent" ${item.interestType === 'annual_percent' ? 'selected' : ''}>% per Year</option>
                    <option value="fixed_monthly" ${item.interestType === 'fixed_monthly' ? 'selected' : ''}>Fixed Amount/mo</option>
                  </select>
                </div>
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl shadow-md">Save Lent Entry</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'repayment') {
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-base font-display">Log Repayment Received</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-repayment" class="space-y-4 text-xs">
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Repayment Type</label>
                <select id="rep-type" class="w-full p-2.5 border rounded-xl font-bold">
                  <option value="interest">Interest Payment Received</option>
                  <option value="principal">Principal Amount Repaid</option>
                </select>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Amount Received *</label>
                  <input type="number" id="rep-amount" required class="w-full p-2.5 border rounded-xl font-bold text-emerald-600 text-sm" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Payment Date *</label>
                  <input type="date" id="rep-date" value="${new Date().toISOString().slice(0, 10)}" required class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Note / Description</label>
                <input type="text" id="rep-note" placeholder="e.g. Cleared interest for April & May" class="w-full p-2.5 border rounded-xl" />
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-md">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'expense') {
      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 class="font-bold text-slate-900 text-base font-display">Add Monthly Fixed Bill / Expense</h3>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <form id="form-expense" class="space-y-4 text-xs">
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Expense / Bill Name *</label>
                <input type="text" id="exp-name" placeholder="e.g. Electricity Bill, WiFi Rent" required class="w-full p-2.5 border rounded-xl" />
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Amount *</label>
                  <input type="number" id="exp-amount" required class="w-full p-2.5 border rounded-xl font-bold text-rose-600" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Due Day of Month *</label>
                  <input type="number" id="exp-day" min="1" max="31" value="1" required class="w-full p-2.5 border rounded-xl" />
                </div>
              </div>
              <div>
                <label class="block font-semibold text-slate-700 mb-1">Category</label>
                <select id="exp-category" class="w-full p-2.5 border rounded-xl">
                  <option value="rent">House Rent</option>
                  <option value="sip">Mutual Fund SIP / Investment</option>
                  <option value="insurance">Insurance Policy Premium</option>
                  <option value="utility">Utility / Bills</option>
                  <option value="other">Other Fixed Bill</option>
                </select>
              </div>
              <div class="flex justify-end gap-2 pt-3">
                <button type="button" class="btn-close-modal px-4 py-2 border rounded-xl font-medium">Cancel</button>
                <button type="submit" class="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md">Add Fixed Expense</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (state.modalType === 'schedule') {
      const loan = state.selectedItem || {};
      const items = Array.from({ length: loan.totalMonths }, (_, i) => ({
        index: i + 1,
        isPaid: i < loan.completedEmis,
        monthLabel: getLoanEmiDate(loan, i + 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
      }));

      return `
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div class="bg-white rounded-2xl p-6 max-w-xl w-full shadow-2xl modal-animate space-y-5">
            <div class="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 class="font-bold text-slate-900 text-base font-display">${loan.name} — EMI Schedule</h3>
                <p class="text-xs text-slate-500">${loan.completedEmis} of ${loan.totalMonths} EMIs completed • Due on the ${loan.dueDayOfMonth || 5}${ordinalSuffix(loan.dueDayOfMonth || 5)} of each month</p>
              </div>
              <button class="btn-close-modal p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-5 h-5"></i></button>
            </div>
            <div class="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
              ${items.map(item => `
                <div class="py-2.5 px-3 flex items-center justify-between hover:bg-slate-50">
                  <span class="font-bold text-slate-800">${item.monthLabel}</span>
                  <div class="flex items-center gap-3">
                    <span class="font-semibold text-slate-600">${formatCurrency(loan.monthlyEmi, state.config.currencySymbol)}</span>
                    <button data-toggle-emi="${item.index}" class="px-3 py-1 rounded-lg text-xs font-bold transition ${item.isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}">
                      ${item.isPaid ? 'Paid' : 'Pending'}
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>
            <div class="flex justify-end pt-2">
              <button class="btn-close-modal px-5 py-2 bg-slate-900 text-white font-bold rounded-xl">Done</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  }

  // Bind Event Listeners
  function bindEvents() {
    // Tab Navigation
    document.querySelectorAll('.btn-tab').forEach(btn => {
      btn.onclick = () => {
        state.activeTab = btn.dataset.tab;
        render();
      };
    });

    document.querySelectorAll('.card-nav').forEach(card => {
      card.onclick = () => {
        state.activeTab = card.dataset.tabNav;
        render();
      };
    });

    // Search Box
    const searchBox = document.getElementById('search-box');
    if (searchBox) {
      searchBox.oninput = (e) => {
        state.searchQuery = e.target.value;
        render();
      };
    }

    const btnClearSearch = document.getElementById('btn-clear-search');
    if (btnClearSearch) {
      btnClearSearch.onclick = () => {
        state.searchQuery = '';
        render();
      };
    }

    // Top Controls
    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
      btnLogout.onclick = async () => {
        if (!supabase) return;
        btnLogout.disabled = true;
        const { error } = await supabase.auth.signOut();
        btnLogout.disabled = false;
        if (error) { showToast('Failed to sign out: ' + error.message, 'error'); return; }
        // onAuthStateChange handles clearing state + rendering the login screen.
      };
    }

    const btnConfig = document.getElementById('btn-config');
    if (btnConfig) btnConfig.onclick = () => openModal('config');

    const btnSupabase = document.getElementById('btn-supabase');
    if (btnSupabase) btnSupabase.onclick = () => openModal('supabase_config');

    const btnExport = document.getElementById('btn-export');
    if (btnExport) {
      btnExport.onclick = () => {
        const exportable = {
          config: state.config,
          chitts: state.chitts,
          loans: state.loans,
          moneyLent: state.moneyLent,
          expenses: state.expenses,
          paidChecklist: state.paidChecklist
        };
        const json = JSON.stringify(exportable, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `WealthFlowLedger_Backup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
      };
    }

    const inputImport = document.getElementById('input-import');
    if (inputImport) {
      inputImport.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (evt) => {
          if (!supabase) {
            showToast('Not connected to Supabase — cannot restore a backup.', 'error');
            return;
          }
          try {
            const imported = JSON.parse(evt.target.result);
            const writeErrors = [];

            if (imported.config) {
              const cfgPayload = {
                monthly_income: imported.config.monthlyIncome,
                currency_symbol: imported.config.currencySymbol,
                estimated_living_expenses: imported.config.estimatedLivingExpenses
              };
              const { error } = state.configId
                ? await supabase.from('user_config').update(cfgPayload).eq('id', state.configId)
                : await supabase.from('user_config').insert(cfgPayload);
              if (error) writeErrors.push('config: ' + error.message);
            }
            if (Array.isArray(imported.chitts) && imported.chitts.length) {
              const { error } = await supabase.from('chitt_funds').upsert(imported.chitts.map(c => ({
                id: c.id, name: c.name, organizer: c.organizer, total_outcome_amount: c.totalOutcomeAmount,
                monthly_installment: c.monthlyInstallment, start_date: c.startDate, total_months: c.totalMonths,
                completed_months: c.completedMonths, due_day_of_month: c.dueDayOfMonth, status: c.status,
                auction_month: c.auctionMonth, actual_received_amount: c.actualReceivedAmount, notes: c.notes
              })));
              if (error) writeErrors.push('chitt_funds: ' + error.message);
            }
            if (Array.isArray(imported.loans) && imported.loans.length) {
              const { error } = await supabase.from('loans').upsert(imported.loans.map(l => ({
                id: l.id, name: l.name, lender: l.lender, principal_amount: l.principalAmount,
                interest_rate: l.interestRate, total_months: l.totalMonths, start_date: l.startDate,
                monthly_emi: l.monthlyEmi, completed_emis: l.completedEmis, due_day_of_month: l.dueDayOfMonth,
                status: l.status, notes: l.notes
              })));
              if (error) writeErrors.push('loans: ' + error.message);
            }
            if (Array.isArray(imported.moneyLent) && imported.moneyLent.length) {
              const { error } = await supabase.from('money_lent').upsert(imported.moneyLent.map(m => ({
                id: m.id, borrower_name: m.borrowerName, principal_amount: m.principalAmount,
                date_given: m.dateGiven, interest_rate: m.interestRate, interest_type: m.interestType,
                status: m.status, completion_date: m.completionDate, notes: m.notes
              })));
              if (error) {
                writeErrors.push('money_lent: ' + error.message);
              } else {
                const allRepayments = imported.moneyLent.flatMap(m => (m.repayments || []).map(r => ({
                  id: r.id, lent_id: m.id, date: r.date, amount: r.amount, type: r.type, note: r.note
                })));
                if (allRepayments.length) {
                  const { error: repErr } = await supabase.from('repayments').upsert(allRepayments);
                  if (repErr) writeErrors.push('repayments: ' + repErr.message);
                }
              }
            }
            if (Array.isArray(imported.expenses) && imported.expenses.length) {
              const { error } = await supabase.from('fixed_expenses').upsert(imported.expenses.map(x => ({
                id: x.id, name: x.name, amount: x.amount, category: x.category,
                due_day_of_month: x.dueDayOfMonth, is_active: x.isActive
              })));
              if (error) writeErrors.push('fixed_expenses: ' + error.message);
            }
            if (imported.paidChecklist && typeof imported.paidChecklist === 'object') {
              const rows = Object.entries(imported.paidChecklist).map(([item_key, is_paid]) => ({ item_key, is_paid }));
              if (rows.length) {
                const { error } = await supabase.from('paid_checklist').upsert(rows, { onConflict: 'item_key' });
                if (error) writeErrors.push('paid_checklist: ' + error.message);
              }
            }

            if (writeErrors.length) {
              console.error('Import errors:', writeErrors);
              showToast('Some records failed to import — check console.', 'error');
            } else {
              showToast('Backup restored to Supabase.', 'success');
            }
            await syncFromSupabase();
          } catch (err) {
            showToast('Invalid backup JSON file.', 'error');
          }
        };
        reader.readAsText(file);
      };
    }

    const btnAddMain = document.getElementById('btn-add-main');
    if (btnAddMain) {
      btnAddMain.onclick = () => {
        if (state.activeTab === 'chitts') openModal('chit');
        else if (state.activeTab === 'loans') openModal('loan');
        else if (state.activeTab === 'lent') openModal('lent');
        else if (state.activeTab === 'deductions') openModal('expense');
        else openModal('chit');
      };
    }

    // Quick Add Buttons
    const quickChit = document.getElementById('quick-add-chit') || document.getElementById('btn-add-chit-page');
    if (quickChit) quickChit.onclick = () => openModal('chit');

    const quickLoan = document.getElementById('quick-add-loan') || document.getElementById('btn-add-loan-page');
    if (quickLoan) quickLoan.onclick = () => openModal('loan');

    const quickLent = document.getElementById('quick-add-lent') || document.getElementById('btn-add-lent-page');
    if (quickLent) quickLent.onclick = () => openModal('lent');

    const btnAddExpensePage = document.getElementById('btn-add-expense-page');
    if (btnAddExpensePage) btnAddExpensePage.onclick = () => openModal('expense');

    // Checklist Toggles
    document.querySelectorAll('[data-check-key]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const key = btn.dataset.checkKey;
        const nextVal = !state.paidChecklist[key];
        const { error } = await supabase.from('paid_checklist').upsert({
          item_key: key,
          is_paid: nextVal
        }, { onConflict: 'item_key' });
        if (error) {
          showToast('Failed to save checklist item: ' + error.message, 'error');
          return;
        }
        state.paidChecklist[key] = nextVal;
        render();
      };
    });

    // Chit Steppers (+1 Month / -1 Month)
    document.querySelectorAll('[data-chit-step]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.chitStep;
        const delta = parseInt(btn.dataset.delta, 10);
        const chit = state.chitts.find(c => c.id === id);
        if (chit) {
          const nextVal = Math.max(0, Math.min(chit.totalMonths, chit.completedMonths + delta));
          const { error } = await supabase.from('chitt_funds').update({ completed_months: nextVal }).eq('id', id);
          if (error) {
            showToast('Failed to update chit: ' + error.message, 'error');
            return;
          }
          chit.completedMonths = nextVal;
          render();
        }
      };
    });

    // Loan Steppers (+1 EMI Paid / -1 EMI)
    document.querySelectorAll('[data-loan-step]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.loanStep;
        const delta = parseInt(btn.dataset.delta, 10);
        const loan = state.loans.find(l => l.id === id);
        if (loan) {
          const nextVal = Math.max(0, Math.min(loan.totalMonths, loan.completedEmis + delta));
          const { error } = await supabase.from('loans').update({ completed_emis: nextVal }).eq('id', id);
          if (error) {
            showToast('Failed to update loan: ' + error.message, 'error');
            return;
          }
          loan.completedEmis = nextVal;
          render();
        }
      };
    });

    // Schedule Modal Opener
    document.querySelectorAll('[data-schedule-loan]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.scheduleLoan;
        state.selectedItem = state.loans.find(l => l.id === id);
        openModal('schedule');
      };
    });

    // Edit Chit
    document.querySelectorAll('[data-edit-chit]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.editChit;
        state.selectedItem = state.chitts.find(c => c.id === id);
        openModal('chit');
      };
    });

    // Delete Chit
    document.querySelectorAll('[data-delete-chit]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.deleteChit;
        if (confirm('Delete this chit fund record?')) {
          const { error } = await supabase.from('chitt_funds').delete().eq('id', id);
          if (error) { showToast('Failed to delete: ' + error.message, 'error'); return; }
          state.chitts = state.chitts.filter(c => c.id !== id);
          render();
        }
      };
    });

    // Edit Loan
    document.querySelectorAll('[data-edit-loan]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.editLoan;
        state.selectedItem = state.loans.find(l => l.id === id);
        openModal('loan');
      };
    });

    // Delete Loan
    document.querySelectorAll('[data-delete-loan]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.deleteLoan;
        if (confirm('Delete this loan entry?')) {
          const { error } = await supabase.from('loans').delete().eq('id', id);
          if (error) { showToast('Failed to delete: ' + error.message, 'error'); return; }
          state.loans = state.loans.filter(l => l.id !== id);
          render();
        }
      };
    });

    // Edit Money Lent
    document.querySelectorAll('[data-edit-lent]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.editLent;
        state.selectedItem = state.moneyLent.find(m => m.id === id);
        openModal('lent');
      };
    });

    // Delete Money Lent
    document.querySelectorAll('[data-delete-lent]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.deleteLent;
        if (confirm('Delete this money lent record?')) {
          const { error } = await supabase.from('money_lent').delete().eq('id', id);
          if (error) { showToast('Failed to delete: ' + error.message, 'error'); return; }
          state.moneyLent = state.moneyLent.filter(m => m.id !== id);
          render();
        }
      };
    });

    // Delete Expense
    document.querySelectorAll('[data-delete-expense]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.deleteExpense;
        if (confirm('Delete this fixed expense / bill?')) {
          const { error } = await supabase.from('fixed_expenses').delete().eq('id', id);
          if (error) { showToast('Failed to delete: ' + error.message, 'error'); return; }
          state.expenses = state.expenses.filter(e => e.id !== id);
          render();
        }
      };
    });

    // Repayment Modal Opener
    document.querySelectorAll('[data-repayment]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.repayment;
        state.selectedItem = state.moneyLent.find(m => m.id === id);
        openModal('repayment');
      };
    });

    // Toggle Settled / Reopen Money Lent
    document.querySelectorAll('[data-toggle-settled]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const id = btn.dataset.toggleSettled;
        const item = state.moneyLent.find(m => m.id === id);
        if (item) {
          const nextStatus = item.status === 'completed' ? 'active' : 'completed';
          const nextCompletionDate = nextStatus === 'completed' ? new Date().toISOString().slice(0, 10) : null;
          const { error } = await supabase.from('money_lent').update({
            status: nextStatus,
            completion_date: nextCompletionDate
          }).eq('id', id);
          if (error) { showToast('Failed to update: ' + error.message, 'error'); return; }
          item.status = nextStatus;
          item.completionDate = nextCompletionDate;
          render();
        }
      };
    });

    // Close Modals
    document.querySelectorAll('.btn-close-modal').forEach(btn => {
      btn.onclick = closeModal;
    });

    // Form Submissions — Supabase-first: the write must succeed before the
    // UI reflects it. Nothing is treated as saved unless the DB confirms it.

    const formConfig = document.getElementById('form-config');
    if (formConfig) {
      formConfig.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        setFormBusy(formConfig, true);
        const payload = {
          monthly_income: parseFloat(document.getElementById('cfg-income').value) || 0,
          currency_symbol: document.getElementById('cfg-symbol').value,
          estimated_living_expenses: parseFloat(document.getElementById('cfg-living').value) || 0
        };
        const query = state.configId
          ? supabase.from('user_config').update(payload).eq('id', state.configId).select().single()
          : supabase.from('user_config').insert(payload).select().single();
        const { data, error } = await query;
        setFormBusy(formConfig, false);
        if (error) { showToast('Failed to save config: ' + error.message, 'error'); return; }
        state.configId = data.id;
        state.config = {
          monthlyIncome: Number(data.monthly_income),
          currencySymbol: data.currency_symbol || '₹',
          estimatedLivingExpenses: Number(data.estimated_living_expenses)
        };
        showToast('Saved.', 'success');
        closeModal();
      };
    }

    const formSupabase = document.getElementById('form-supabase-config');
    if (formSupabase) {
      formSupabase.onsubmit = (e) => {
        e.preventDefault();
        state.supabaseUrl = document.getElementById('sb-url').value.trim();
        state.supabaseKey = document.getElementById('sb-key').value.trim();
        localStorage.setItem('wfl_supabase_url', state.supabaseUrl);
        localStorage.setItem('wfl_supabase_key', state.supabaseKey);
        closeModal();
        initSupabase();
      };
    }

    const formChit = document.getElementById('form-chit');
    if (formChit) {
      formChit.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const editing = state.selectedItem && state.selectedItem.id;
        const row = {
          id: editing ? state.selectedItem.id : generateUUID(),
          name: document.getElementById('chit-name').value,
          organizer: document.getElementById('chit-org').value,
          total_outcome_amount: parseFloat(document.getElementById('chit-outcome').value) || 0,
          monthly_installment: parseFloat(document.getElementById('chit-inst').value) || 0,
          start_date: document.getElementById('chit-start').value,
          total_months: parseInt(document.getElementById('chit-total').value, 10) || 25,
          completed_months: parseInt(document.getElementById('chit-done').value, 10) || 0,
          due_day_of_month: editing ? state.selectedItem.dueDayOfMonth : 5,
          status: editing ? state.selectedItem.status : 'active'
        };

        setFormBusy(formChit, true);
        const { data, error } = await supabase.from('chitt_funds').upsert(row).select().single();
        setFormBusy(formChit, false);
        if (error) { showToast('Failed to save chit fund: ' + error.message, 'error'); return; }

        const mapped = mapChitRow(data);
        const idx = state.chitts.findIndex(c => c.id === mapped.id);
        if (idx !== -1) state.chitts[idx] = mapped; else state.chitts.push(mapped);
        showToast('Saved to Supabase.', 'success');
        closeModal();
      };
    }

    const formLoan = document.getElementById('form-loan');
    if (formLoan) {
      formLoan.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const editing = state.selectedItem && state.selectedItem.id;
        const row = {
          id: editing ? state.selectedItem.id : generateUUID(),
          name: document.getElementById('loan-name').value,
          lender: document.getElementById('loan-lender').value,
          principal_amount: parseFloat(document.getElementById('loan-principal').value) || 0,
          interest_rate: editing ? state.selectedItem.interestRate : 0,
          monthly_emi: parseFloat(document.getElementById('loan-emi').value) || 0,
          start_date: document.getElementById('loan-start').value,
          total_months: parseInt(document.getElementById('loan-total').value, 10) || 12,
          completed_emis: parseInt(document.getElementById('loan-done').value, 10) || 0,
          due_day_of_month: editing ? state.selectedItem.dueDayOfMonth : 5,
          status: editing ? state.selectedItem.status : 'active'
        };

        setFormBusy(formLoan, true);
        const { data, error } = await supabase.from('loans').upsert(row).select().single();
        setFormBusy(formLoan, false);
        if (error) { showToast('Failed to save loan: ' + error.message, 'error'); return; }

        const mapped = mapLoanRow(data);
        const idx = state.loans.findIndex(l => l.id === mapped.id);
        if (idx !== -1) state.loans[idx] = mapped; else state.loans.push(mapped);
        showToast('Saved to Supabase.', 'success');
        closeModal();
      };
    }

    const formLent = document.getElementById('form-lent');
    if (formLent) {
      formLent.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const editing = state.selectedItem && state.selectedItem.id;
        const row = {
          id: editing ? state.selectedItem.id : generateUUID(),
          borrower_name: document.getElementById('lent-borrower').value,
          principal_amount: parseFloat(document.getElementById('lent-principal').value) || 0,
          date_given: document.getElementById('lent-date').value,
          interest_rate: parseFloat(document.getElementById('lent-rate').value) || 0,
          interest_type: document.getElementById('lent-type').value,
          status: editing ? state.selectedItem.status : 'active'
        };

        setFormBusy(formLent, true);
        const { data, error } = await supabase.from('money_lent').upsert(row).select('*, repayments(*)').single();
        setFormBusy(formLent, false);
        if (error) { showToast('Failed to save record: ' + error.message, 'error'); return; }

        const mapped = mapLentRow(data);
        const idx = state.moneyLent.findIndex(m => m.id === mapped.id);
        if (idx !== -1) state.moneyLent[idx] = mapped; else state.moneyLent.push(mapped);
        showToast('Saved to Supabase.', 'success');
        closeModal();
      };
    }

    const formRepayment = document.getElementById('form-repayment');
    if (formRepayment) {
      formRepayment.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        if (!state.selectedItem) { closeModal(); return; }

        const row = {
          id: generateUUID(),
          lent_id: state.selectedItem.id,
          type: document.getElementById('rep-type').value,
          amount: parseFloat(document.getElementById('rep-amount').value) || 0,
          date: document.getElementById('rep-date').value,
          note: document.getElementById('rep-note').value
        };

        setFormBusy(formRepayment, true);
        const { data, error } = await supabase.from('repayments').insert(row).select().single();
        setFormBusy(formRepayment, false);
        if (error) { showToast('Failed to save repayment: ' + error.message, 'error'); return; }

        const lentItem = state.moneyLent.find(m => m.id === state.selectedItem.id);
        if (lentItem) {
          if (!lentItem.repayments) lentItem.repayments = [];
          lentItem.repayments.push(mapRepaymentRow(data));
        }
        showToast('Saved to Supabase.', 'success');
        closeModal();
      };
    }

    const formExpense = document.getElementById('form-expense');
    if (formExpense) {
      formExpense.onsubmit = async (e) => {
        e.preventDefault();
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const row = {
          id: generateUUID(),
          name: document.getElementById('exp-name').value,
          amount: parseFloat(document.getElementById('exp-amount').value) || 0,
          due_day_of_month: parseInt(document.getElementById('exp-day').value, 10) || 1,
          category: document.getElementById('exp-category').value,
          is_active: true
        };

        setFormBusy(formExpense, true);
        const { data, error } = await supabase.from('fixed_expenses').insert(row).select().single();
        setFormBusy(formExpense, false);
        if (error) { showToast('Failed to save expense: ' + error.message, 'error'); return; }

        state.expenses.push(mapExpenseRow(data));
        showToast('Saved to Supabase.', 'success');
        closeModal();
      };
    }

    document.querySelectorAll('[data-toggle-emi]').forEach(btn => {
      btn.onclick = async () => {
        if (!supabase) { showToast('Not connected to Supabase.', 'error'); return; }
        const index = parseInt(btn.dataset.toggleEmi, 10);
        if (state.selectedItem) {
          const { error } = await supabase.from('loans').update({ completed_emis: index }).eq('id', state.selectedItem.id);
          if (error) { showToast('Failed to update: ' + error.message, 'error'); return; }
          state.selectedItem.completedEmis = index;
          const loan = state.loans.find(l => l.id === state.selectedItem.id);
          if (loan) loan.completedEmis = index;
          render();
        }
      };
    });
  }

  function openModal(type) {
    state.modalType = type;
    render();
  }

  function closeModal() {
    state.modalType = 'none';
    state.selectedItem = null;
    render();
  }

  // Initial Startup
  initSupabase();
  render();
})();
