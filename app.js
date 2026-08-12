// ============================================================
// Wealth Ledger — Public Dashboard
// Every number on screen is computed from Supabase rows fetched
// at render time — see database/calculations.md for the formulas
// implemented below (function names match 1:1).
// ============================================================
'use strict';

// ── Theme ────────────────────────────────────────────────────
(function applyTheme() {
  const t = CONFIG.theme; if (!t) return;
  const root = document.documentElement.style;
  const map = {
    '--c-primary': t.colors?.primary, '--c-primary-d': t.colors?.primaryDark, '--c-primary-l': t.colors?.primaryLight,
    '--c-secondary': t.colors?.secondary, '--c-accent': t.colors?.accent,
    '--c-bg': t.colors?.bg, '--c-surface': t.colors?.surface, '--c-text': t.colors?.text,
    '--c-text-2': t.colors?.text2, '--c-text-3': t.colors?.text3,
    '--c-income': t.colors?.income, '--c-expense': t.colors?.expense, '--c-investment': t.colors?.investment,
    '--c-warning': t.colors?.warning, '--c-neutral': t.colors?.neutral,
    '--c-border': t.colors?.border, '--c-border-d': t.colors?.borderDark,
    '--r-sm': t.radius?.sm, '--r-md': t.radius?.md, '--r-lg': t.radius?.lg, '--r-xl': t.radius?.xl, '--r-full': t.radius?.full,
    '--sh-sm': t.shadow?.sm, '--sh-md': t.shadow?.md, '--sh-lg': t.shadow?.lg,
    '--font-display': t.font?.display, '--font-body': t.font?.body,
  };
  Object.entries(map).forEach(([k, v]) => { if (v) root.setProperty(k, v); });
})();

// ── Dark mode (persisted) ───────────────────────────────────
(function initDarkMode() {
  const saved = localStorage.getItem('wl-theme');
  if (saved === 'dark') { document.documentElement.setAttribute('data-theme', 'dark'); }
})();
function toggleDarkMode() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (isDark) { document.documentElement.removeAttribute('data-theme'); localStorage.setItem('wl-theme', 'light'); }
  else { document.documentElement.setAttribute('data-theme', 'dark'); localStorage.setItem('wl-theme', 'dark'); }
  $('#darkModeToggle').textContent = isDark ? '🌙' : '☀️';
}

const sb = window.supabase.createClient(CONFIG.supabase.url, CONFIG.supabase.anonKey);
const CUR = CONFIG.app?.currency || '₹';
const LOCALE = CONFIG.app?.locale || 'en-IN';

const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtMoney = (n) => `${CUR}${Number(n || 0).toLocaleString(LOCALE, { maximumFractionDigits: 0 })}`;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const fmtMonthYear = (d) => d ? new Date(d).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }) : '—';
const monthBounds = (year, month) => { const start = `${year}-${String(month).padStart(2, '0')}-01`; const end = new Date(year, month, 0).toISOString().slice(0, 10); return { start, end }; };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// ============================================================
// AUTH
// ============================================================
async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) showApp(); else showLogin();
}
function showLogin() { $('#loginScreen').hidden = false; $('#appShell').hidden = true; }
function showApp() { $('#loginScreen').hidden = true; $('#appShell').hidden = false; goToTab('overview'); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim(), password = $('#loginPassword').value;
  const errEl = $('#loginError'); const btn = e.target.querySelector('button[type="submit"]');
  errEl.hidden = true; btn.disabled = true; btn.textContent = 'Signing in…';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Sign In';
  if (error) { errEl.textContent = error.message; errEl.hidden = false; return; }
  showApp();
});
$('#signOutBtn').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });
$('#darkModeToggle').addEventListener('click', toggleDarkMode);
$('#darkModeToggle').textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? '☀️' : '🌙';

// ── Tabs ─────────────────────────────────────────────────────
const RENDERERS = {
  overview: renderOverview, cashflow: renderCashflow, chitti: renderChittiTab, lending: renderLendingTab,
  loans: renderLoansTab, investments: renderInvestmentsTab, goals: renderGoalsTab, health: renderHealthTab,
};
function goToTab(tab) {
  $$('.topbar__nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.bottom-nav__btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#mainContent').innerHTML = '<div class="loading-state"><div class="spinner"></div>Loading…</div>';
  (RENDERERS[tab] || renderOverview)();
}
$$('.topbar__nav-btn, .more-drawer__item[data-tab]').forEach(b => b.addEventListener('click', () => { goToTab(b.dataset.tab); closeMoreDrawer(); }));
$$('.bottom-nav__btn').forEach(b => b.addEventListener('click', () => { if (b.dataset.tab === 'more') openMoreDrawer(); else goToTab(b.dataset.tab); }));
function openMoreDrawer() { $('#moreDrawer').hidden = false; }
function closeMoreDrawer() { $('#moreDrawer').hidden = true; }
$('#moreDrawerBackdrop').addEventListener('click', closeMoreDrawer);
$('#moreCloseBtn').addEventListener('click', closeMoreDrawer);

// ============================================================
// DATA LAYER
// ============================================================
async function fetchAll(table) { const { data, error } = await sb.from(table).select('*'); if (error) console.error(table, error); return data || []; }

async function loadCore() {
  const [accounts, transactions, investments, investmentTypes, assets, liabilities, lendingAccounts, lendingTx,
    loans, loanPayments, chittis, chittiMembers, chittiInst, budgets, categories, expenses, incomes, goals] = await Promise.all([
    fetchAll('financial_accounts'), fetchAll('transactions'), fetchAll('investments'), fetchAll('investment_types'),
    fetchAll('assets'), fetchAll('liabilities'), fetchAll('lending_accounts'), fetchAll('lending_transactions'),
    fetchAll('loans'), fetchAll('loan_payments'), fetchAll('chittis'), fetchAll('chitti_members'), fetchAll('chitti_installments'),
    fetchAll('budgets'), fetchAll('financial_categories'), fetchAll('expenses'), fetchAll('incomes'), fetchAll('savings_goals'),
  ]);
  return { accounts, transactions, investments, investmentTypes, assets, liabilities, lendingAccounts, lendingTx, loans, loanPayments, chittis, chittiMembers, chittiInst, budgets, categories, expenses, incomes, goals };
}

// calcAccountBalance / financial figures — mirrors database/calculations.md
function calcFigures(d) {
  const activeAccounts = d.accounts.filter(a => a.active);
  const totalCash = activeAccounts.filter(a => a.account_type === 'Cash').reduce((s, a) => s + Number(a.current_balance), 0);
  const totalBank = activeAccounts.filter(a => ['Savings Account', 'Current Account', 'Wallet'].includes(a.account_type)).reduce((s, a) => s + Number(a.current_balance), 0);
  const totalCreditCardOwed = activeAccounts.filter(a => a.account_type === 'Credit Card').reduce((s, a) => s + Number(a.current_balance), 0);

  const activeInvestments = d.investments.filter(i => i.active && ['active', 'partial_redeemed'].includes(i.status));
  const totalInvested = activeInvestments.reduce((s, i) => s + Number(i.invested_amount), 0);
  const totalInvestmentValue = activeInvestments.reduce((s, i) => s + Number(i.current_value), 0);
  const totalAssets = d.assets.filter(a => a.active).reduce((s, a) => s + Number(a.current_value), 0);
  const totalLiabilities = d.liabilities.filter(l => l.active).reduce((s, l) => s + Number(l.outstanding_amount), 0);

  const lendingByAccount = d.lendingAccounts.filter(l => l.active).map(l => calcLendingMetrics(l, d.lendingTx));
  const totalOutstandingLending = lendingByAccount.filter(l => l.status === 'active').reduce((s, l) => s + l.outstanding, 0);
  const totalInterestExpected = lendingByAccount.reduce((s, l) => s + Math.max(0, l.expectedInterest - l.interestReceived), 0);
  const totalInterestReceived = lendingByAccount.reduce((s, l) => s + l.interestReceived, 0);

  const loansByLoan = d.loans.filter(l => l.active).map(l => calcLoanMetrics(l, d.loanPayments));
  const totalLoanOutstanding = loansByLoan.filter(l => l.status === 'active').reduce((s, l) => s + l.outstanding, 0);

  const chittiByChitti = d.chittis.filter(c => c.active).map(c => calcChittiMetrics(c, d.chittiInst));

  const now = new Date(); const { start, end } = monthBounds(now.getFullYear(), now.getMonth() + 1);
  const monthlyIncome = d.incomes.filter(i => i.active && i.income_date >= start && i.income_date <= end).reduce((s, i) => s + Number(i.amount), 0);
  const monthlyExpense = d.expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);

  const netWorth = totalCash + totalBank + totalInvestmentValue + totalAssets + totalOutstandingLending - totalLoanOutstanding - totalLiabilities - totalCreditCardOwed;

  return { totalCash, totalBank, totalCreditCardOwed, totalInvested, totalInvestmentValue, totalAssets, totalLiabilities,
    lendingByAccount, totalOutstandingLending, totalInterestExpected, totalInterestReceived,
    loansByLoan, totalLoanOutstanding, chittiByChitti, monthlyIncome, monthlyExpense, monthlySavings: monthlyIncome - monthlyExpense, netWorth };
}

function calcLendingMetrics(l, allTx) {
  const txs = allTx.filter(t => t.lending_account_id === l.id && t.active);
  const given = txs.filter(t => t.transaction_type === 'principal_given').reduce((s, t) => s + Number(t.amount), 0);
  const received = txs.filter(t => t.transaction_type === 'principal_received').reduce((s, t) => s + Number(t.amount), 0);
  const interestReceived = txs.filter(t => t.transaction_type === 'interest_received').reduce((s, t) => s + Number(t.amount), 0);
  const outstanding = given - received;
  const days = Math.max(0, Math.floor((new Date() - new Date(l.start_date)) / 86400000));
  const months = days / 30.44;
  let monthlyInterest = 0, expectedInterest = 0;
  if (l.interest_type === 'monthly_percentage') { monthlyInterest = outstanding * (l.interest_rate / 100); expectedInterest = monthlyInterest * months; }
  else if (l.interest_type === 'annual_percentage') { monthlyInterest = outstanding * (l.interest_rate / 100) / 12; expectedInterest = outstanding * (l.interest_rate / 100) * (days / 365); }
  else if (l.interest_type === 'fixed') { expectedInterest = Number(l.interest_rate); }
  const roiPct = given > 0 ? (interestReceived / given) * 100 : 0;
  const totalReceivable = outstanding + Math.max(0, expectedInterest - interestReceived);
  return { ...l, given, received, interestReceived, outstanding, days, monthlyInterest, expectedInterest, roiPct, totalReceivable };
}

function calcLoanMetrics(l, allPayments) {
  const payments = allPayments.filter(p => p.loan_id === l.id && p.status === 'paid');
  const totalPrincipalPaid = payments.reduce((s, p) => s + Number(p.principal_component), 0);
  const totalInterestPaid = payments.reduce((s, p) => s + Number(p.interest_component), 0);
  const outstanding = Number(l.principal_amount) - totalPrincipalPaid;
  const remainingEmis = Math.max(0, l.tenure_months - payments.length);
  const pending = allPayments.filter(p => p.loan_id === l.id && ['pending', 'overdue'].includes(p.status)).sort((a, b) => a.payment_date.localeCompare(b.payment_date));
  const nextEmiDate = pending[0]?.payment_date || null;
  const completionDate = addMonths(l.start_date, l.tenure_months);
  return { ...l, totalPrincipalPaid, totalInterestPaid, outstanding, remainingEmis, nextEmiDate, completionDate, paidCount: payments.length };
}
function addMonths(dateStr, months) { const d = new Date(dateStr); d.setMonth(d.getMonth() + months); return d.toISOString().slice(0, 10); }

function calcChittiMetrics(c, allInst) {
  const inst = allInst.filter(i => i.chitti_id === c.id && i.active);
  const paidInstallments = inst.filter(i => i.status === 'paid').length;
  const remainingInstallments = c.number_of_installments - paidInstallments;
  const totalPaid = inst.reduce((s, i) => s + Number(i.paid_amount), 0);
  const remainingAmount = Number(c.total_amount) - totalPaid;
  const pending = inst.filter(i => ['pending', 'partial', 'overdue'].includes(i.status)).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const nextDueDate = pending[0]?.due_date || null;
  const progressPct = c.number_of_installments > 0 ? (paidInstallments / c.number_of_installments) * 100 : 0;
  return { ...c, paidInstallments, remainingInstallments, totalPaid, remainingAmount, nextDueDate, progressPct };
}

function calcInvestmentMetrics(inv) {
  const profit = Number(inv.current_value) - Number(inv.invested_amount);
  const profitPct = inv.invested_amount > 0 ? (profit / Number(inv.invested_amount)) * 100 : 0;
  const holdingYears = (new Date() - new Date(inv.investment_date)) / (365.25 * 86400000);
  let annualizedReturn = null;
  if (holdingYears >= 0.08 && inv.invested_amount > 0 && inv.current_value >= 0) {
    annualizedReturn = (Math.pow(Number(inv.current_value) / Number(inv.invested_amount), 1 / holdingYears) - 1) * 100;
  }
  return { ...inv, profit, profitPct, annualizedReturn };
}

function calcBudgetUsage(b, expenses) {
  const { start, end } = monthBounds(b.year, b.month);
  const spent = expenses.filter(x => x.active && x.category_id === b.category_id && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);
  const remaining = Number(b.budget_amount) - spent;
  const usedPct = b.budget_amount > 0 ? (spent / b.budget_amount) * 100 : 0;
  return { ...b, spent, remaining, usedPct, overBudget: spent > b.budget_amount, alertTriggered: usedPct >= b.alert_percentage };
}

function getVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }
function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r || 0}, ${g || 0}, ${b || 0}, ${alpha})`;
}
function chartPalette(n) { const base = ['#4F46E5', '#0EA5E9', '#16A34A', '#D97706', '#DC2626', '#8B5CF6', '#EC4899', '#14B8A6']; return Array.from({ length: n }, (_, i) => base[i % base.length]); }
let chartRegistry = [];
function destroyCharts() { chartRegistry.forEach(c => c.destroy()); chartRegistry = []; }
function mkChart(el, cfg) { const c = new Chart(el, cfg); chartRegistry.push(c); return c; }

// ============================================================
// OVERVIEW TAB
// ============================================================
async function renderOverview() {
  const d = await loadCore(); const f = calcFigures(d);
  destroyCharts();
  const main = $('#mainContent');
  main.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><span class="kpi-card__icon">💰</span><div class="kpi-card__label">Available Cash</div><div class="kpi-card__value">${fmtMoney(f.totalCash)}</div></div>
      <div class="kpi-card"><span class="kpi-card__icon">🏦</span><div class="kpi-card__label">Bank Balance</div><div class="kpi-card__value">${fmtMoney(f.totalBank)}</div></div>
      <div class="kpi-card kpi-card--investment"><span class="kpi-card__icon">📈</span><div class="kpi-card__label">Investments</div><div class="kpi-card__value">${fmtMoney(f.totalInvestmentValue)}</div></div>
      <div class="kpi-card kpi-card--expense"><span class="kpi-card__icon">💸</span><div class="kpi-card__label">Monthly Expenses</div><div class="kpi-card__value">${fmtMoney(f.monthlyExpense)}</div></div>
      <div class="kpi-card kpi-card--income"><span class="kpi-card__icon">💵</span><div class="kpi-card__label">Monthly Income</div><div class="kpi-card__value">${fmtMoney(f.monthlyIncome)}</div></div>
      <div class="kpi-card kpi-card--income"><span class="kpi-card__icon">🎯</span><div class="kpi-card__label">Monthly Savings</div><div class="kpi-card__value">${fmtMoney(f.monthlySavings)}</div></div>
      <div class="kpi-card"><span class="kpi-card__icon">🤝</span><div class="kpi-card__label">Money Given</div><div class="kpi-card__value">${fmtMoney(f.totalOutstandingLending)}</div></div>
      <div class="kpi-card"><span class="kpi-card__icon">🏠</span><div class="kpi-card__label">Net Worth</div><div class="kpi-card__value">${fmtMoney(f.netWorth)}</div></div>
    </div>

    <div class="grid-2">
      <div class="section"><h3>Income vs Expense</h3><div class="chart-wrap"><canvas id="chIE"></canvas></div></div>
      <div class="section"><h3>Expense Categories (this month)</h3><div class="chart-wrap"><canvas id="chCat"></canvas></div></div>
    </div>
    <div class="grid-2">
      <div class="section"><h3>Investment Allocation</h3><div class="chart-wrap chart-wrap--sm"><canvas id="chInvAlloc"></canvas></div></div>
      <div class="section"><h3>Loan Outstanding</h3><div class="chart-wrap chart-wrap--sm"><canvas id="chLoanOut"></canvas></div></div>
    </div>
    <div class="section"><h3>Savings Goal Progress</h3><div id="goalProgressList"></div></div>
    <div class="section"><h3>Net Worth Growth</h3><div class="chart-wrap"><canvas id="chNetWorth"></canvas></div></div>
  `;

  mkChart($('#chIE'), { type: 'bar', data: { labels: ['This Month'], datasets: [
    { label: 'Income', data: [f.monthlyIncome], backgroundColor: getVar('--c-income'), borderRadius: 6 },
    { label: 'Expense', data: [f.monthlyExpense], backgroundColor: getVar('--c-expense'), borderRadius: 6 } ] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });

  const now = new Date(); const { start, end } = monthBounds(now.getFullYear(), now.getMonth() + 1);
  const catMap = {};
  d.expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).forEach(x => {
    const cat = d.categories.find(c => c.id === x.category_id)?.name || 'Uncategorized';
    catMap[cat] = (catMap[cat] || 0) + Number(x.amount);
  });
  mkChart($('#chCat'), { type: 'doughnut', data: { labels: Object.keys(catMap), datasets: [{ data: Object.values(catMap), backgroundColor: chartPalette(Object.keys(catMap).length) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } } } });

  const invByType = {};
  d.investments.filter(i => i.active && ['active', 'partial_redeemed'].includes(i.status)).forEach(i => {
    const t = d.investmentTypes.find(t => t.id === i.investment_type_id)?.name || 'Other';
    invByType[t] = (invByType[t] || 0) + Number(i.current_value);
  });
  mkChart($('#chInvAlloc'), { type: 'pie', data: { labels: Object.keys(invByType), datasets: [{ data: Object.values(invByType), backgroundColor: chartPalette(Object.keys(invByType).length) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } } } });

  mkChart($('#chLoanOut'), { type: 'bar', data: { labels: f.loansByLoan.map(l => l.loan_name), datasets: [{ label: 'Outstanding', data: f.loansByLoan.map(l => l.outstanding), backgroundColor: getVar('--c-warning'), borderRadius: 6 }] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } } });

  const activeGoals = d.goals.filter(g => g.active && g.status === 'active');
  $('#goalProgressList').innerHTML = !activeGoals.length ? '<div class="empty-state">No savings goals yet — add one in Admin → Planning → Savings Goals.</div>' :
    activeGoals.map(g => { const pct = clamp((g.current_amount / (g.target_amount || 1)) * 100, 0, 100); return `
      <div style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;font-size:.85rem;margin-bottom:6px"><strong>${esc(g.goal_name)}</strong><span>${fmtMoney(g.current_amount)} / ${fmtMoney(g.target_amount)}</span></div>
        <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
      </div>`; }).join('');

  await renderNetWorthTrend(d, f);
}

async function renderNetWorthTrend(d, f) {
  const { data: snapshots } = await sb.from('net_worth_snapshots').select('*').order('snapshot_date', { ascending: true });
  const points = (snapshots || []).map(s => ({ x: s.snapshot_date, y: Number(s.net_worth) }));
  points.push({ x: new Date().toISOString().slice(0, 10), y: f.netWorth });
  if (points.length < 2) {
    $('#chNetWorth').closest('.section').innerHTML = '<h3>Net Worth Growth</h3><div class="empty-state">Not enough history yet — net worth snapshots build up monthly as you use the app.</div>';
    return;
  }
  mkChart($('#chNetWorth'), { type: 'line', data: { labels: points.map(p => fmtDate(p.x)), datasets: [{ label: 'Net Worth', data: points.map(p => p.y), borderColor: getVar('--c-primary'), backgroundColor: 'transparent', tension: .3, pointRadius: 3 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } } });
}

// ============================================================
// CASH FLOW TAB
// ============================================================
async function renderCashflow() {
  const d = await loadCore();
  const now = new Date(); const { start, end } = monthBounds(now.getFullYear(), now.getMonth() + 1);
  const tx = d.transactions.filter(t => t.active && t.transaction_date >= start && t.transaction_date <= end);
  const sum = (type) => tx.filter(t => t.transaction_type === type).reduce((s, t) => s + Number(t.amount), 0);
  const lendingGiven = d.lendingTx.filter(t => t.active && t.transaction_type === 'principal_given' && t.transaction_date >= start && t.transaction_date <= end).reduce((s, t) => s + Number(t.amount), 0);
  const totalBalance = d.accounts.filter(a => a.active).reduce((s, a) => s + Number(a.current_balance), 0);
  const netChange = sum('income') + sum('loan_received') + sum('interest_received') + sum('chitti_income') - sum('expense') - sum('investment') - sum('loan_repayment') - lendingGiven;
  const opening = totalBalance - netChange;
  const closing = totalBalance;

  // Last 6 months trend
  const months = []; for (let i = 5; i >= 0; i--) { const dd = new Date(); dd.setMonth(dd.getMonth() - i); months.push(dd); }
  const trend = months.map(mo => {
    const { start: s2, end: e2 } = monthBounds(mo.getFullYear(), mo.getMonth() + 1);
    const inc = d.incomes.filter(x => x.active && x.income_date >= s2 && x.income_date <= e2).reduce((s, x) => s + Number(x.amount), 0);
    const exp = d.expenses.filter(x => x.active && x.expense_date >= s2 && x.expense_date <= e2).reduce((s, x) => s + Number(x.amount), 0);
    return { label: mo.toLocaleDateString(LOCALE, { month: 'short' }), inc, exp };
  });

  destroyCharts();
  $('#mainContent').innerHTML = `
    <div class="grid-2">
      <div class="section">
        <h3>Cash Flow — ${now.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })}</h3>
        <table class="simple-table"><tbody>
          <tr><td>Opening Balance</td><td style="text-align:right">${fmtMoney(opening)}</td></tr>
          <tr><td>+ Income</td><td style="text-align:right;color:var(--c-income)">${fmtMoney(sum('income'))}</td></tr>
          <tr><td>+ Loan Received</td><td style="text-align:right;color:var(--c-income)">${fmtMoney(sum('loan_received'))}</td></tr>
          <tr><td>+ Interest Received</td><td style="text-align:right;color:var(--c-income)">${fmtMoney(sum('interest_received'))}</td></tr>
          <tr><td>+ Other Income (Chitti)</td><td style="text-align:right;color:var(--c-income)">${fmtMoney(sum('chitti_income'))}</td></tr>
          <tr><td>− Expenses</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(sum('expense'))}</td></tr>
          <tr><td>− Investments</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(sum('investment'))}</td></tr>
          <tr><td>− Loan Payments (EMI)</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(sum('loan_repayment'))}</td></tr>
          <tr><td>− Money Given</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(lendingGiven)}</td></tr>
          <tr style="font-weight:700;border-top:2px solid var(--c-border)"><td>= Closing Balance</td><td style="text-align:right">${fmtMoney(closing)}</td></tr>
        </tbody></table>
      </div>
      <div class="section"><h3>6-Month Trend</h3><div class="chart-wrap"><canvas id="chTrend"></canvas></div></div>
    </div>`;

  mkChart($('#chTrend'), { type: 'line', data: { labels: trend.map(t => t.label), datasets: [
    { label: 'Income', data: trend.map(t => t.inc), borderColor: getVar('--c-income'), backgroundColor: 'transparent', tension: .3 },
    { label: 'Expense', data: trend.map(t => t.exp), borderColor: getVar('--c-expense'), backgroundColor: 'transparent', tension: .3 } ] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });
}

// ============================================================
// CHITTI TAB
// ============================================================
async function renderChittiTab() {
  const d = await loadCore(); const f = calcFigures(d);
  destroyCharts();
  const main = $('#mainContent');
  if (!f.chittiByChitti.length) { main.innerHTML = '<div class="section"><div class="empty-state">No chittis yet. Add one in Admin → Chitti → Chittis.</div></div>'; return; }

  // All members across all chittis with a scheduled payout month, soonest first —
  // this is the "Dad — January 2027 / Anu — March 2028" payout calendar.
  const scheduled = d.chittiMembers.filter(m => m.active && m.payout_month)
    .map(m => ({ ...m, chittiName: d.chittis.find(c => c.id === m.chitti_id)?.name || '—' }))
    .sort((a, b) => a.payout_month.localeCompare(b.payout_month));

  main.innerHTML = `
    ${scheduled.length ? `<div class="section"><h3>Payout Calendar</h3>
      <div class="payout-calendar">${scheduled.map(m => {
        const isPast = new Date(m.payout_month) < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
        return `<div class="payout-row${isPast ? ' payout-row--past' : ''}">
          <div class="payout-row__member">${esc(m.member_name)}</div>
          <div class="payout-row__chitti">${esc(m.chittiName)}</div>
          <div class="payout-row__month">${fmtMonthYear(m.payout_month)}</div>
        </div>`;
      }).join('')}</div>
    </div>` : ''}
    <div class="grid-2">
      <div class="section"><h3>Paid vs Remaining Amount</h3><div class="chart-wrap"><canvas id="chChittiPaid"></canvas></div></div>
      <div class="section"><h3>Installments Progress</h3><div class="chart-wrap"><canvas id="chChittiInst"></canvas></div></div>
    </div>
    <div class="section"><h3>Your Chittis</h3>${f.chittiByChitti.map(c => {
      const members = d.chittiMembers.filter(m => m.active && m.chitti_id === c.id);
      return `
    <div class="entity-card">
      <div class="entity-card__top">
        <div><div class="entity-card__title">${esc(c.name)}</div><div class="entity-card__meta">${fmtDate(c.start_date)} → ${fmtDate(c.maturity_date)}</div></div>
        <span class="tag tag--${c.status}">${esc(c.status)}</span>
      </div>
      <div class="progress-bar"><div class="progress-bar__fill" style="width:${clamp(c.progressPct, 0, 100)}%"></div></div>
      <div class="entity-card__stats">
        <div><div class="entity-stat__label">Total Amount</div><div class="entity-stat__value">${fmtMoney(c.total_amount)}</div></div>
        <div><div class="entity-stat__label">Monthly Installment</div><div class="entity-stat__value">${fmtMoney(c.monthly_installment)}</div></div>
        <div><div class="entity-stat__label">Paid</div><div class="entity-stat__value">${c.paidInstallments} / ${c.number_of_installments}</div></div>
        <div><div class="entity-stat__label">Remaining</div><div class="entity-stat__value">${c.remainingInstallments}</div></div>
        <div><div class="entity-stat__label">Total Paid</div><div class="entity-stat__value">${fmtMoney(c.totalPaid)}</div></div>
        <div><div class="entity-stat__label">Remaining Amount</div><div class="entity-stat__value">${fmtMoney(c.remainingAmount)}</div></div>
        <div><div class="entity-stat__label">Next Due</div><div class="entity-stat__value">${c.nextDueDate ? fmtDate(c.nextDueDate) : '—'}</div></div>
        <div><div class="entity-stat__label">Maturity</div><div class="entity-stat__value">${fmtDate(c.maturity_date)}</div></div>
      </div>
      ${members.length ? `<div class="entity-card__members">${members.map(m => `
        <div class="member-chip"><span>${esc(m.member_name)}</span>${m.payout_month ? `<span class="member-chip__month">${fmtMonthYear(m.payout_month)}</span>` : ''}</div>
      `).join('')}</div>` : ''}
    </div>`; }).join('')}</div>`;

  mkChart($('#chChittiPaid'), { type: 'bar', data: { labels: f.chittiByChitti.map(c => c.name), datasets: [
    { label: 'Paid', data: f.chittiByChitti.map(c => c.totalPaid), backgroundColor: getVar('--c-income'), borderRadius: 6 },
    { label: 'Remaining', data: f.chittiByChitti.map(c => c.remainingAmount), backgroundColor: getVar('--c-warning'), borderRadius: 6 } ] },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { legend: { position: 'bottom' } } } });

  mkChart($('#chChittiInst'), { type: 'doughnut', data: { labels: f.chittiByChitti.map(c => c.name), datasets: [{ data: f.chittiByChitti.map(c => c.progressPct), backgroundColor: chartPalette(f.chittiByChitti.length) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.parsed.toFixed(0)}% installments paid` } } } } });
}

// ============================================================
// LENDING TAB
// ============================================================
async function renderLendingTab() {
  const d = await loadCore(); const f = calcFigures(d);
  destroyCharts();
  const main = $('#mainContent');
  const header = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-card__label">Outstanding Principal</div><div class="kpi-card__value">${fmtMoney(f.totalOutstandingLending)}</div></div>
      <div class="kpi-card kpi-card--income"><div class="kpi-card__label">Interest Received</div><div class="kpi-card__value">${fmtMoney(f.totalInterestReceived)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">Interest Expected</div><div class="kpi-card__value">${fmtMoney(f.totalInterestExpected)}</div></div>
    </div>`;
  if (!f.lendingByAccount.length) { main.innerHTML = header + '<div class="section"><div class="empty-state">No money given to others yet. Add a person in Admin → Lending → People.</div></div>'; return; }
  main.innerHTML = header + `
    <div class="grid-2">
      <div class="section"><h3>Principal vs. Interest, by Person</h3><div class="chart-wrap"><canvas id="chLendingByPerson"></canvas></div></div>
      <div class="section"><h3>Interest: Received vs. Expected</h3><div class="chart-wrap"><canvas id="chLendingInterest"></canvas></div></div>
    </div>
    <div class="section"><h3>People</h3>${f.lendingByAccount.map(l => `
    <div class="entity-card">
      <div class="entity-card__top">
        <div><div class="entity-card__title">${esc(l.person_name)}</div><div class="entity-card__meta">Since ${fmtDate(l.start_date)} · ${l.days} days outstanding</div></div>
        <span class="tag tag--${l.status}">${esc(l.status)}</span>
      </div>
      <div class="entity-card__stats">
        <div><div class="entity-stat__label">Principal</div><div class="entity-stat__value">${fmtMoney(l.principal_amount)}</div></div>
        <div><div class="entity-stat__label">Interest Rate</div><div class="entity-stat__value">${l.interest_rate}% (${l.interest_type.replace('_', ' ')})</div></div>
        <div><div class="entity-stat__label">Outstanding Principal</div><div class="entity-stat__value">${fmtMoney(l.outstanding)}</div></div>
        <div><div class="entity-stat__label">Monthly Interest</div><div class="entity-stat__value">${l.interest_type === 'fixed' ? '—' : fmtMoney(l.monthlyInterest)}</div></div>
        <div><div class="entity-stat__label">Interest Earned</div><div class="entity-stat__value">${fmtMoney(l.expectedInterest)}</div></div>
        <div><div class="entity-stat__label">Interest Received</div><div class="entity-stat__value">${fmtMoney(l.interestReceived)}</div></div>
        <div><div class="entity-stat__label">You Should Get (as of today)</div><div class="entity-stat__value" style="color:var(--c-income)">${fmtMoney(l.totalReceivable)}</div></div>
        <div><div class="entity-stat__label">ROI</div><div class="entity-stat__value">${l.roiPct.toFixed(1)}%</div></div>
      </div>
    </div>`).join('')}</div>`;

  mkChart($('#chLendingByPerson'), { type: 'bar', data: { labels: f.lendingByAccount.map(l => l.person_name), datasets: [
    { label: 'Outstanding Principal', data: f.lendingByAccount.map(l => l.outstanding), backgroundColor: getVar('--c-primary'), borderRadius: 6 },
    { label: 'You Should Get (incl. interest)', data: f.lendingByAccount.map(l => l.totalReceivable), backgroundColor: getVar('--c-income'), borderRadius: 6 } ] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });

  mkChart($('#chLendingInterest'), { type: 'bar', data: { labels: f.lendingByAccount.map(l => l.person_name), datasets: [
    { label: 'Interest Received', data: f.lendingByAccount.map(l => l.interestReceived), backgroundColor: getVar('--c-income'), borderRadius: 6 },
    { label: 'Interest Still Expected', data: f.lendingByAccount.map(l => Math.max(0, l.expectedInterest - l.interestReceived)), backgroundColor: getVar('--c-warning'), borderRadius: 6 } ] },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { legend: { position: 'bottom' } } } });
}

// ============================================================
// LOANS TAB
// ============================================================
async function renderLoansTab() {
  const d = await loadCore(); const f = calcFigures(d);
  destroyCharts();
  const main = $('#mainContent');
  const header = `<div class="kpi-grid"><div class="kpi-card kpi-card--expense"><div class="kpi-card__label">Total Loan Outstanding</div><div class="kpi-card__value">${fmtMoney(f.totalLoanOutstanding)}</div></div></div>`;
  if (!f.loansByLoan.length) { main.innerHTML = header + '<div class="section"><div class="empty-state">No loans yet. Add one in Admin → Loans → Loans.</div></div>'; return; }
  main.innerHTML = header + `
    <div class="section"><h3>Principal Paid vs. Outstanding</h3><div class="chart-wrap"><canvas id="chLoanPaid"></canvas></div></div>
    <div class="section"><h3>Your Loans</h3>${f.loansByLoan.map(l => `
    <div class="entity-card">
      <div class="entity-card__top">
        <div><div class="entity-card__title">${esc(l.loan_name)}</div><div class="entity-card__meta">${esc(l.lender)} · started ${fmtDate(l.start_date)}</div></div>
        <span class="tag tag--${l.status}">${esc(l.status)}</span>
      </div>
      <div class="entity-card__stats">
        <div><div class="entity-stat__label">Principal</div><div class="entity-stat__value">${fmtMoney(l.principal_amount)}</div></div>
        <div><div class="entity-stat__label">EMI</div><div class="entity-stat__value">${fmtMoney(l.emi_amount)}</div></div>
        <div><div class="entity-stat__label">Outstanding Principal</div><div class="entity-stat__value">${fmtMoney(l.outstanding)}</div></div>
        <div><div class="entity-stat__label">Principal Paid</div><div class="entity-stat__value">${fmtMoney(l.totalPrincipalPaid)}</div></div>
        <div><div class="entity-stat__label">Interest Paid</div><div class="entity-stat__value">${fmtMoney(l.totalInterestPaid)}</div></div>
        <div><div class="entity-stat__label">Remaining EMIs</div><div class="entity-stat__value">${l.remainingEmis}</div></div>
        <div><div class="entity-stat__label">Next EMI</div><div class="entity-stat__value">${l.nextEmiDate ? fmtDate(l.nextEmiDate) : '—'}</div></div>
        <div><div class="entity-stat__label">Completion</div><div class="entity-stat__value">${fmtDate(l.completionDate)}</div></div>
      </div>
    </div>`).join('')}</div>`;

  mkChart($('#chLoanPaid'), { type: 'bar', data: { labels: f.loansByLoan.map(l => l.loan_name), datasets: [
    { label: 'Principal Paid', data: f.loansByLoan.map(l => l.totalPrincipalPaid), backgroundColor: getVar('--c-income'), borderRadius: 6 },
    { label: 'Outstanding', data: f.loansByLoan.map(l => l.outstanding), backgroundColor: getVar('--c-expense'), borderRadius: 6 } ] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { legend: { position: 'bottom' } } } });
}

// ============================================================
// INVESTMENTS TAB
// ============================================================
async function renderInvestmentsTab() {
  const d = await loadCore();
  destroyCharts();
  const active = d.investments.filter(i => i.active).map(calcInvestmentMetrics);
  const totalInvested = active.reduce((s, i) => s + Number(i.invested_amount), 0);
  const totalValue = active.reduce((s, i) => s + Number(i.current_value), 0);
  const totalProfit = totalValue - totalInvested;
  const main = $('#mainContent');
  const header = `<div class="kpi-grid">
    <div class="kpi-card"><div class="kpi-card__label">Invested Amount</div><div class="kpi-card__value">${fmtMoney(totalInvested)}</div></div>
    <div class="kpi-card kpi-card--investment"><div class="kpi-card__label">Current Value</div><div class="kpi-card__value">${fmtMoney(totalValue)}</div></div>
    <div class="kpi-card ${totalProfit >= 0 ? 'kpi-card--income' : 'kpi-card--expense'}"><div class="kpi-card__label">Profit / Loss</div><div class="kpi-card__value">${totalProfit >= 0 ? '+' : ''}${fmtMoney(totalProfit)}</div></div>
  </div>`;
  if (!active.length) { main.innerHTML = header + '<div class="section"><div class="empty-state">No investments yet. Add one in Admin → Investments → Investments.</div></div>'; return; }
  main.innerHTML = header + `
    <div class="grid-2">
      <div class="section"><h3>Invested vs. Current Value</h3><div class="chart-wrap"><canvas id="chInvHoldings"></canvas></div></div>
      <div class="section"><h3>Allocation by Type</h3><div class="chart-wrap"><canvas id="chInvAllocTab"></canvas></div></div>
    </div>
    <div class="section"><h3>Holdings</h3>${active.map(i => `
    <div class="entity-card">
      <div class="entity-card__top">
        <div><div class="entity-card__title">${esc(i.investment_name)}</div><div class="entity-card__meta">Since ${fmtDate(i.investment_date)}</div></div>
        <span class="tag tag--${i.status}">${esc(i.status.replace('_', ' '))}</span>
      </div>
      <div class="entity-card__stats">
        <div><div class="entity-stat__label">Invested</div><div class="entity-stat__value">${fmtMoney(i.invested_amount)}</div></div>
        <div><div class="entity-stat__label">Current Value</div><div class="entity-stat__value">${fmtMoney(i.current_value)}</div></div>
        <div><div class="entity-stat__label">Profit</div><div class="entity-stat__value" style="color:${i.profit >= 0 ? 'var(--c-income)' : 'var(--c-expense)'}">${i.profit >= 0 ? '+' : ''}${fmtMoney(i.profit)}</div></div>
        <div><div class="entity-stat__label">Profit %</div><div class="entity-stat__value">${i.profitPct.toFixed(1)}%</div></div>
        <div><div class="entity-stat__label">Annualized Return</div><div class="entity-stat__value">${i.annualizedReturn === null ? '—' : i.annualizedReturn.toFixed(1) + '%'}</div></div>
      </div>
    </div>`).join('')}</div>`;

  mkChart($('#chInvHoldings'), { type: 'bar', data: { labels: active.map(i => i.investment_name), datasets: [
    { label: 'Invested', data: active.map(i => i.invested_amount), backgroundColor: getVar('--c-neutral'), borderRadius: 6 },
    { label: 'Current Value', data: active.map(i => i.current_value), backgroundColor: getVar('--c-investment'), borderRadius: 6 } ] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });

  const invByType = {};
  active.forEach(i => { const t = d.investmentTypes.find(t => t.id === i.investment_type_id)?.name || 'Other'; invByType[t] = (invByType[t] || 0) + Number(i.current_value); });
  mkChart($('#chInvAllocTab'), { type: 'pie', data: { labels: Object.keys(invByType), datasets: [{ data: Object.values(invByType), backgroundColor: chartPalette(Object.keys(invByType).length) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } } } });
}

// ============================================================
// GOALS TAB
// ============================================================
async function renderGoalsTab() {
  const d = await loadCore();
  destroyCharts();
  const goals = d.goals.filter(g => g.active);
  const main = $('#mainContent');
  if (!goals.length) { main.innerHTML = '<div class="section"><div class="empty-state">No savings goals yet. Add one in Admin → Planning → Savings Goals.</div></div>'; return; }
  main.innerHTML = `
    <div class="section"><h3>Current vs. Target</h3><div class="chart-wrap"><canvas id="chGoals"></canvas></div></div>
    <div class="section"><h3>Savings Goals</h3>${goals.map(g => { const pct = clamp((g.current_amount / (g.target_amount || 1)) * 100, 0, 100); return `
    <div class="entity-card">
      <div class="entity-card__top">
        <div><div class="entity-card__title">${esc(g.goal_name)}</div><div class="entity-card__meta">${g.target_date ? 'Target: ' + fmtDate(g.target_date) : 'No target date'} · Priority: ${esc(g.priority)}</div></div>
        <span class="tag tag--${g.status}">${esc(g.status)}</span>
      </div>
      <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
      <div class="entity-card__stats">
        <div><div class="entity-stat__label">Current</div><div class="entity-stat__value">${fmtMoney(g.current_amount)}</div></div>
        <div><div class="entity-stat__label">Target</div><div class="entity-stat__value">${fmtMoney(g.target_amount)}</div></div>
        <div><div class="entity-stat__label">Progress</div><div class="entity-stat__value">${pct.toFixed(0)}%</div></div>
      </div>
    </div>`; }).join('')}</div>`;

  mkChart($('#chGoals'), { type: 'bar', data: { labels: goals.map(g => g.goal_name), datasets: [
    { label: 'Current', data: goals.map(g => g.current_amount), backgroundColor: getVar('--c-income'), borderRadius: 6 },
    { label: 'Target', data: goals.map(g => g.target_amount), backgroundColor: getVar('--c-border-d'), borderRadius: 6 } ] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });
}

// ============================================================
// HEALTH SCORE TAB
// ============================================================
async function renderHealthTab() {
  const d = await loadCore(); const f = calcFigures(d);
  destroyCharts();
  const savingsRatePct = f.monthlyIncome > 0 ? ((f.monthlyIncome - f.monthlyExpense) / f.monthlyIncome) * 100 : 0;
  const savingsScore = clamp(savingsRatePct * 2.5, 0, 100);

  const avgMonthlyExpense = f.monthlyExpense || 1;
  const liquid = f.totalCash + f.totalBank;
  const emergencyScore = clamp((liquid / (avgMonthlyExpense * 6)) * 100, 0, 100);

  const grossAssets = f.totalCash + f.totalBank + f.totalInvestmentValue + f.totalAssets + f.totalOutstandingLending;
  const debtScore = clamp(100 - ((f.totalLoanOutstanding + f.totalLiabilities) / (grossAssets || 1)) * 100, 0, 100);

  let positiveMonths = 0;
  for (let i = 0; i < 6; i++) {
    const dd = new Date(); dd.setMonth(dd.getMonth() - i);
    const { start, end } = monthBounds(dd.getFullYear(), dd.getMonth() + 1);
    const inc = d.incomes.filter(x => x.active && x.income_date >= start && x.income_date <= end).reduce((s, x) => s + Number(x.amount), 0);
    const exp = d.expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);
    if (inc - exp > 0) positiveMonths++;
  }
  const cashFlowScore = clamp((positiveMonths / 6) * 100, 0, 100);
  const investmentRatioPct = grossAssets > 0 ? (f.totalInvestmentValue / grossAssets) * 100 : 0;
  const investmentScore = clamp(investmentRatioPct * 2, 0, 100);

  let budgetScore = 100, budgetNote = 'No budgets configured yet — nothing to fail.';
  const activeBudgets = d.budgets.filter(b => b.active);
  if (activeBudgets.length) {
    let within = 0, total = 0;
    for (let i = 0; i < 3; i++) {
      const dd = new Date(); dd.setMonth(dd.getMonth() - i);
      const monthBudgets = activeBudgets.filter(b => b.month === dd.getMonth() + 1 && b.year === dd.getFullYear());
      monthBudgets.forEach(b => { total++; const u = calcBudgetUsage(b, d.expenses); if (!u.overBudget) within++; });
    }
    budgetScore = total ? clamp((within / total) * 100, 0, 100) : 100;
    budgetNote = total ? `${within} of ${total} category-months stayed within budget (last 3 months).` : 'No budgets set for the last 3 months.';
  }

  const items = [
    { label: 'Savings Rate', score: savingsScore, note: `Saved ${fmtMoney(f.monthlyIncome - f.monthlyExpense)} of ${fmtMoney(f.monthlyIncome)} income this month.` },
    { label: 'Emergency Fund', score: emergencyScore, note: `${fmtMoney(liquid)} liquid vs. ~${fmtMoney(avgMonthlyExpense * 6)} (6 months of expenses).` },
    { label: 'Debt Ratio', score: debtScore, note: `${fmtMoney(f.totalLoanOutstanding + f.totalLiabilities)} owed against ${fmtMoney(grossAssets)} in assets.` },
    { label: 'Cash Flow', score: cashFlowScore, note: `${positiveMonths} of the last 6 months had positive cash flow.` },
    { label: 'Investment Ratio', score: investmentScore, note: `${investmentRatioPct.toFixed(1)}% of assets are invested.` },
    { label: 'Budget Discipline', score: budgetScore, note: budgetNote },
  ];
  const overall = Math.round(items.reduce((s, i) => s + i.score, 0) / items.length);

  $('#mainContent').innerHTML = `
    <div class="section">
      <div class="health-hero"><div class="health-hero__score">${overall}<span style="font-size:1.4rem;color:var(--c-text-3)">/100</span></div><div class="health-hero__label">Financial Health Score</div></div>
      <div class="chart-wrap" style="max-width:480px;margin:0 auto 10px"><canvas id="chHealthRadar"></canvas></div>
      <div class="health-grid">
        ${items.map(i => `<div class="health-item">
          <div class="health-item__top"><span class="health-item__label">${esc(i.label)}</span><span class="health-item__score">${Math.round(i.score)}/100</span></div>
          <div class="progress-bar"><div class="progress-bar__fill" style="width:${i.score}%"></div></div>
          <div class="health-item__note">${esc(i.note)}</div>
        </div>`).join('')}
      </div>
      <div class="disclaimer">This is a personal planning indicator, not financial advice.</div>
    </div>`;

  mkChart($('#chHealthRadar'), { type: 'radar', data: { labels: items.map(i => i.label), datasets: [{ label: 'Score', data: items.map(i => Math.round(i.score)), backgroundColor: hexToRgba(getVar('--c-primary'), 0.25), borderColor: getVar('--c-primary'), pointBackgroundColor: getVar('--c-primary') }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { r: { min: 0, max: 100, ticks: { stepSize: 25, backdropColor: 'transparent' }, pointLabels: { font: { size: 10 } } } }, plugins: { legend: { display: false } } } });
}

// ============================================================
// INIT
// ============================================================
checkSession();
