// ============================================================
// Wealth Ledger — Admin Panel
// Requires: config.js, @supabase/supabase-js UMD, xlsx, chart.js
// ============================================================
'use strict';

// ── Theme ────────────────────────────────────────────────────
(function applyTheme() {
  const t = CONFIG.theme; if (!t) return;
  const root = document.documentElement.style;
  const map = {
    '--c-primary': t.colors?.primary, '--c-primary-d': t.colors?.primaryDark, '--c-primary-l': t.colors?.primaryLight,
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

const sb = window.supabase.createClient(CONFIG.supabase.url, CONFIG.supabase.anonKey);
const CUR = CONFIG.app?.currency || '₹';
const LOCALE = CONFIG.app?.locale || 'en-IN';

const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtMoney = (n) => `${CUR}${Number(n || 0).toLocaleString(LOCALE, { maximumFractionDigits: 0 })}`;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const fmtMonthYear = (d) => d ? new Date(d).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' }) : '—';
const todayISO = () => new Date().toISOString().slice(0, 10);
const monthBounds = (year, month) => { const start = `${year}-${String(month).padStart(2, '0')}-01`; const end = new Date(year, month, 0).toISOString().slice(0, 10); return { start, end }; };

function toast(msg, type = '') {
  const host = $('#adminToastHost');
  const t = document.createElement('div');
  t.className = `admin-toast${type ? ' admin-toast--' + type : ''}`;
  t.textContent = msg;
  host.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3400);
}

// ============================================================
// TABLE CONFIGS — one entry per admin-managed table
// ============================================================
const TABLE_CONFIGS = {
  // ── Master data ──────────────────────────────────────────
  financial_categories: {
    label: 'Categories', order: [{ col: 'sort_order', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text', required: true },
      { key: 'type', label: 'Type', type: 'select', required: true, options: [
        { value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'investment', label: 'Investment' },
        { value: 'transfer', label: 'Transfer' }, { value: 'loan', label: 'Loan' }, { value: 'interest', label: 'Interest' }, { value: 'other', label: 'Other' } ] },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'icon', label: 'Icon (emoji)', type: 'text' },
      { key: 'color', label: 'Color (hex)', type: 'text' },
      { key: 'sort_order', label: 'Sort Order', type: 'number', default: 0 },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['icon', 'name', 'type', 'code', 'active'],
  },
  payment_modes: {
    label: 'Payment Modes', order: [{ col: 'sort_order', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text', required: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'sort_order', label: 'Sort Order', type: 'number', default: 0 },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'code', 'active'],
  },
  financial_accounts: {
    label: 'Accounts', order: [{ col: 'account_name', asc: true }],
    columns: [
      { key: 'account_name', label: 'Account Name', type: 'text', required: true },
      { key: 'account_type', label: 'Account Type', type: 'select', required: true, options: [
        { value: 'Cash', label: 'Cash' }, { value: 'Savings Account', label: 'Savings Account' }, { value: 'Current Account', label: 'Current Account' },
        { value: 'Credit Card', label: 'Credit Card' }, { value: 'Wallet', label: 'Wallet' }, { value: 'Other', label: 'Other' } ] },
      { key: 'bank_name', label: 'Bank Name', type: 'text' },
      { key: 'account_number_masked', label: 'Account No. (masked)', type: 'text' },
      { key: 'opening_balance', label: 'Opening Balance', type: 'number', default: 0 },
      { key: 'current_balance', label: 'Current Balance', type: 'number', default: 0, readOnlyField: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['account_name', 'account_type', 'bank_name', 'current_balance', 'active'],
    money: ['opening_balance', 'current_balance'],
  },
  income_sources: {
    label: 'Income Sources', order: [{ col: 'name', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'description', 'active'],
  },
  investment_types: {
    label: 'Investment Types', order: [{ col: 'name', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'code', label: 'Code', type: 'text', required: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'code', 'active'],
  },

  // ── Transactions ─────────────────────────────────────────
  transactions: {
    label: 'Transactions', order: [{ col: 'transaction_date', asc: false }], dateField: 'transaction_date',
    columns: [
      { key: 'transaction_date', label: 'Date', type: 'date', required: true, default: todayISO() },
      { key: 'transaction_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' },
        { value: 'investment', label: 'Investment' }, { value: 'loan_given', label: 'Loan Given (to others)' }, { value: 'loan_received', label: 'Loan Received' }, { value: 'loan_repayment', label: 'Loan Repayment (EMI)' },
        { value: 'interest_received', label: 'Interest Received' }, { value: 'interest_paid', label: 'Interest Paid' }, { value: 'chitti_income', label: 'Chitti Income' } ] },
      { key: 'account_id', label: 'Account', type: 'select', required: true, options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'category_id', label: 'Category', type: 'select', options: { table: 'financial_categories', valueKey: 'id', labelKey: 'name' } },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'payment_mode_id', label: 'Payment Mode', type: 'select', options: { table: 'payment_modes', valueKey: 'id', labelKey: 'name' } },
      { key: 'reference', label: 'Reference #', type: 'text' },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['transaction_date', 'transaction_type', 'amount', 'account_id', 'description', 'active'],
    lookupDisplay: { account_id: { table: 'financial_accounts', labelKey: 'account_name' }, category_id: { table: 'financial_categories', labelKey: 'name' } },
    money: ['amount'],
  },
  incomes: {
    label: 'Income', order: [{ col: 'income_date', asc: false }], dateField: 'income_date',
    columns: [
      { key: 'income_date', label: 'Date', type: 'date', required: true, default: todayISO() },
      { key: 'income_source_id', label: 'Source', type: 'select', options: { table: 'income_sources', valueKey: 'id', labelKey: 'name' } },
      { key: 'account_id', label: 'Account', type: 'select', required: true, options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'category_id', label: 'Category', type: 'select', options: { table: 'financial_categories', valueKey: 'id', labelKey: 'name', filter: { type: 'income' } } },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'recurring', label: 'Recurring', type: 'checkbox' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['income_date', 'account_id', 'category_id', 'amount', 'active'],
    lookupDisplay: { account_id: { table: 'financial_accounts', labelKey: 'account_name' }, category_id: { table: 'financial_categories', labelKey: 'name' } },
    money: ['amount'], ledger: { type: 'income', amountKey: 'amount', dateKey: 'income_date', accountKey: 'account_id', categoryKey: 'category_id', descKey: 'description' },
  },
  expenses: {
    label: 'Expenses', order: [{ col: 'expense_date', asc: false }], dateField: 'expense_date',
    columns: [
      { key: 'expense_date', label: 'Date', type: 'date', required: true, default: todayISO() },
      { key: 'account_id', label: 'Account', type: 'select', required: true, options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'category_id', label: 'Category', type: 'select', options: { table: 'financial_categories', valueKey: 'id', labelKey: 'name', filter: { type: 'expense' } } },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'payment_mode_id', label: 'Payment Mode', type: 'select', options: { table: 'payment_modes', valueKey: 'id', labelKey: 'name' } },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'recurring', label: 'Recurring', type: 'checkbox' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['expense_date', 'account_id', 'category_id', 'amount', 'active'],
    lookupDisplay: { account_id: { table: 'financial_accounts', labelKey: 'account_name' }, category_id: { table: 'financial_categories', labelKey: 'name' } },
    money: ['amount'], ledger: { type: 'expense', amountKey: 'amount', dateKey: 'expense_date', accountKey: 'account_id', categoryKey: 'category_id', descKey: 'description' },
  },
  recurring_transactions: {
    label: 'Recurring Transactions', order: [{ col: 'next_date', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'transaction_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'transfer', label: 'Transfer' }, { value: 'investment', label: 'Investment' },
        { value: 'loan_given', label: 'Loan Given (to others)' }, { value: 'loan_received', label: 'Loan Received' }, { value: 'loan_repayment', label: 'Loan Repayment (EMI)' }, { value: 'interest_received', label: 'Interest Received' }, { value: 'interest_paid', label: 'Interest Paid' } ] },
      { key: 'category_id', label: 'Category', type: 'select', options: { table: 'financial_categories', valueKey: 'id', labelKey: 'name' } },
      { key: 'account_id', label: 'Account', type: 'select', required: true, options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'frequency', label: 'Frequency', type: 'select', required: true, options: [
        { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'yearly', label: 'Yearly' } ] },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true, default: todayISO() },
      { key: 'end_date', label: 'End Date', type: 'date' },
      { key: 'next_date', label: 'Next Due', type: 'date', required: true, default: todayISO() },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'transaction_type', 'amount', 'frequency', 'next_date', 'active'], money: ['amount'],
  },

  // ── Chitti ───────────────────────────────────────────────
  chittis: {
    label: 'Chittis', order: [{ col: 'start_date', asc: false }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'total_amount', label: `Total Amount (${CUR})`, type: 'number', required: true },
      { key: 'monthly_installment', label: `Monthly Installment (${CUR})`, type: 'number', required: true },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'maturity_date', label: 'Maturity Date', type: 'date', required: true },
      { key: 'number_of_installments', label: '# Installments', type: 'number', required: true },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'defaulted', label: 'Defaulted' }, { value: 'cancelled', label: 'Cancelled' } ] },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'total_amount', 'monthly_installment', 'maturity_date', 'status', 'active'], money: ['total_amount', 'monthly_installment'],
  },
  chitti_members: {
    label: 'Chitti Members', order: [{ col: 'member_name', asc: true }],
    columns: [
      { key: 'chitti_id', label: 'Chitti', type: 'select', required: true, options: { table: 'chittis', valueKey: 'id', labelKey: 'name' } },
      { key: 'member_name', label: 'Member Name', type: 'text', required: true },
      { key: 'mobile', label: 'Mobile', type: 'text' },
      { key: 'relationship', label: 'Relationship', type: 'text' },
      { key: 'total_committed', label: `Total Committed (${CUR})`, type: 'number', default: 0 },
      { key: 'payout_month', label: 'Expected Payout Month', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'defaulted', label: 'Defaulted' }, { value: 'exited', label: 'Exited' } ] },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['member_name', 'chitti_id', 'payout_month', 'relationship', 'status', 'active'],
    lookupDisplay: { chitti_id: { table: 'chittis', labelKey: 'name' } }, money: ['total_committed'],
    monthYearFields: ['payout_month'],
  },
  chitti_installments: {
    label: 'Chitti Installments', order: [{ col: 'due_date', asc: true }], dateField: 'due_date',
    columns: [
      { key: 'chitti_id', label: 'Chitti', type: 'select', required: true, options: { table: 'chittis', valueKey: 'id', labelKey: 'name' } },
      { key: 'member_id', label: 'Member', type: 'select', required: true, options: { table: 'chitti_members', valueKey: 'id', labelKey: 'member_name' } },
      { key: 'installment_number', label: '#', type: 'number', required: true },
      { key: 'due_date', label: 'Due Date', type: 'date', required: true },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'paid_amount', label: `Paid Amount (${CUR})`, type: 'number', default: 0 },
      { key: 'paid_date', label: 'Paid Date', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', default: 'pending', options: [
        { value: 'pending', label: 'Pending' }, { value: 'partial', label: 'Partial' }, { value: 'paid', label: 'Paid' }, { value: 'overdue', label: 'Overdue' }, { value: 'waived', label: 'Waived' } ] },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['chitti_id', 'member_id', 'installment_number', 'due_date', 'amount', 'status'],
    lookupDisplay: { chitti_id: { table: 'chittis', labelKey: 'name' }, member_id: { table: 'chitti_members', labelKey: 'member_name' } }, money: ['amount', 'paid_amount'],
  },
  chitti_transactions: {
    label: 'Chitti Transactions', order: [{ col: 'transaction_date', asc: false }], dateField: 'transaction_date',
    columns: [
      { key: 'chitti_id', label: 'Chitti', type: 'select', required: true, options: { table: 'chittis', valueKey: 'id', labelKey: 'name' } },
      { key: 'member_id', label: 'Member', type: 'select', options: { table: 'chitti_members', valueKey: 'id', labelKey: 'member_name' } },
      { key: 'installment_id', label: 'Installment', type: 'select', options: { table: 'chitti_installments', valueKey: 'id', labelKey: 'installment_number' } },
      { key: 'account_id', label: 'Account', type: 'select', options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'transaction_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'contribution', label: 'Contribution' }, { value: 'payout', label: 'Payout' }, { value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }, { value: 'other', label: 'Other' } ] },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'transaction_date', label: 'Date', type: 'date', required: true, default: todayISO() },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['transaction_date', 'chitti_id', 'transaction_type', 'amount', 'active'],
    lookupDisplay: { chitti_id: { table: 'chittis', labelKey: 'name' } }, money: ['amount'],
    ledger: { amountKey: 'amount', dateKey: 'transaction_date', accountKey: 'account_id', descKey: 'notes',
      // Every transaction_type here represents real money movement, so each
      // maps to a ledger posting rather than only 'payout'/'income' —
      // otherwise recording a 'contribution' (money YOU pay into the
      // chitti) would silently have no effect on your account balance.
      typeMap: { contribution: 'expense', payout: 'chitti_income', income: 'chitti_income', expense: 'expense', other: null } },
  },

  // ── Lending ──────────────────────────────────────────────
  lending_accounts: {
    label: 'People (Lending)', order: [{ col: 'start_date', asc: false }],
    columns: [
      { key: 'person_name', label: 'Person Name', type: 'text', required: true },
      { key: 'mobile', label: 'Mobile', type: 'text' },
      { key: 'principal_amount', label: `Principal (${CUR})`, type: 'number', required: true },
      { key: 'interest_rate', label: 'Interest Rate (%)', type: 'number', default: 0 },
      { key: 'interest_type', label: 'Interest Type', type: 'select', required: true, options: [
        { value: 'monthly_percentage', label: 'Monthly %' }, { value: 'annual_percentage', label: 'Annual %' }, { value: 'fixed', label: 'Fixed Amount' } ] },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'due_date', label: 'Due Date', type: 'date' },
      { key: 'purpose', label: 'Purpose', type: 'text' },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'closed', label: 'Closed' }, { value: 'defaulted', label: 'Defaulted' }, { value: 'written_off', label: 'Written Off' } ] },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['person_name', 'principal_amount', 'interest_rate', 'start_date', 'status', 'active'], money: ['principal_amount'],
  },
  lending_transactions: {
    label: 'Lending Transactions', order: [{ col: 'transaction_date', asc: false }], dateField: 'transaction_date',
    columns: [
      { key: 'lending_account_id', label: 'Person', type: 'select', required: true, options: { table: 'lending_accounts', valueKey: 'id', labelKey: 'person_name' } },
      { key: 'transaction_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'principal_given', label: 'Principal Given' }, { value: 'principal_received', label: 'Principal Received' }, { value: 'interest_received', label: 'Interest Received' }, { value: 'adjustment', label: 'Adjustment' } ] },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number', required: true },
      { key: 'transaction_date', label: 'Date', type: 'date', required: true, default: todayISO() },
      { key: 'account_id', label: 'Account', type: 'select', options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['transaction_date', 'lending_account_id', 'transaction_type', 'amount', 'active'],
    lookupDisplay: { lending_account_id: { table: 'lending_accounts', labelKey: 'person_name' } }, money: ['amount'],
    ledger: { amountKey: 'amount', dateKey: 'transaction_date', accountKey: 'account_id', descKey: 'notes',
      typeMap: { principal_given: 'loan_given', principal_received: 'income', interest_received: 'interest_received', adjustment: null } },
  },

  // ── Loans ────────────────────────────────────────────────
  loans: {
    label: 'Loans', order: [{ col: 'start_date', asc: false }],
    columns: [
      { key: 'loan_name', label: 'Loan Name', type: 'text', required: true },
      { key: 'lender', label: 'Lender', type: 'text', required: true },
      { key: 'principal_amount', label: `Principal (${CUR})`, type: 'number', required: true },
      { key: 'interest_rate', label: 'Interest Rate (%)', type: 'number', default: 0 },
      { key: 'tenure_months', label: 'Tenure (months)', type: 'number', required: true },
      { key: 'start_date', label: 'Start Date', type: 'date', required: true },
      { key: 'end_date', label: 'End Date', type: 'date' },
      { key: 'emi_amount', label: `EMI (${CUR})`, type: 'number', required: true },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'closed', label: 'Closed' }, { value: 'defaulted', label: 'Defaulted' }, { value: 'foreclosed', label: 'Foreclosed' } ] },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['loan_name', 'lender', 'principal_amount', 'emi_amount', 'status', 'active'], money: ['principal_amount', 'emi_amount'],
  },
  loan_payments: {
    label: 'Loan Payments', order: [{ col: 'payment_date', asc: false }], dateField: 'payment_date',
    columns: [
      { key: 'loan_id', label: 'Loan', type: 'select', required: true, options: { table: 'loans', valueKey: 'id', labelKey: 'loan_name' } },
      { key: 'payment_date', label: 'Payment Date', type: 'date', required: true, default: todayISO() },
      { key: 'emi_number', label: 'EMI #', type: 'number', required: true },
      { key: 'principal_component', label: `Principal (${CUR})`, type: 'number', required: true },
      { key: 'interest_component', label: `Interest (${CUR})`, type: 'number', required: true },
      { key: 'total_amount', label: `Total (${CUR})`, type: 'number', required: true },
      { key: 'account_id', label: 'Account', type: 'select', options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'status', label: 'Status', type: 'select', default: 'paid', options: [
        { value: 'paid', label: 'Paid' }, { value: 'pending', label: 'Pending' }, { value: 'overdue', label: 'Overdue' }, { value: 'skipped', label: 'Skipped' } ] },
      { key: 'notes', label: 'Notes', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['payment_date', 'loan_id', 'emi_number', 'total_amount', 'status', 'active'],
    lookupDisplay: { loan_id: { table: 'loans', labelKey: 'loan_name' } }, money: ['principal_component', 'interest_component', 'total_amount'],
    ledger: { type: 'loan_repayment', amountKey: 'total_amount', dateKey: 'payment_date', accountKey: 'account_id', descKey: 'notes', onlyWhen: (r) => r.status === 'paid' },
  },

  // ── Investments ──────────────────────────────────────────
  investments: {
    label: 'Investments', order: [{ col: 'investment_date', asc: false }], dateField: 'investment_date',
    columns: [
      { key: 'investment_type_id', label: 'Type', type: 'select', required: true, options: { table: 'investment_types', valueKey: 'id', labelKey: 'name' } },
      { key: 'investment_name', label: 'Name', type: 'text', required: true },
      { key: 'account_id', label: 'Funded From', type: 'select', options: { table: 'financial_accounts', valueKey: 'id', labelKey: 'account_name' } },
      { key: 'invested_amount', label: `Invested Amount (${CUR})`, type: 'number', required: true },
      { key: 'current_value', label: `Current Value (${CUR})`, type: 'number', default: 0 },
      { key: 'investment_date', label: 'Investment Date', type: 'date', required: true, default: todayISO() },
      { key: 'maturity_date', label: 'Maturity Date', type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'matured', label: 'Matured' }, { value: 'redeemed', label: 'Redeemed' }, { value: 'partial_redeemed', label: 'Partially Redeemed' } ] },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['investment_name', 'investment_type_id', 'invested_amount', 'current_value', 'status', 'active'],
    lookupDisplay: { investment_type_id: { table: 'investment_types', labelKey: 'name' } }, money: ['invested_amount', 'current_value'],
    ledger: { type: 'investment', amountKey: 'invested_amount', dateKey: 'investment_date', accountKey: 'account_id', descKey: 'investment_name', onlyOnCreate: true },
  },

  // ── Assets & Liabilities ─────────────────────────────────
  assets: {
    label: 'Assets', order: [{ col: 'asset_name', asc: true }],
    columns: [
      { key: 'asset_name', label: 'Asset Name', type: 'text', required: true },
      { key: 'asset_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'House', label: 'House' }, { value: 'Land', label: 'Land' }, { value: 'Vehicle', label: 'Vehicle' }, { value: 'Gold', label: 'Gold' }, { value: 'Electronics', label: 'Electronics' }, { value: 'Other', label: 'Other' } ] },
      { key: 'purchase_value', label: `Purchase Value (${CUR})`, type: 'number', required: true },
      { key: 'current_value', label: `Current Value (${CUR})`, type: 'number', required: true },
      { key: 'purchase_date', label: 'Purchase Date', type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['asset_name', 'asset_type', 'purchase_value', 'current_value', 'active'], money: ['purchase_value', 'current_value'],
  },
  liabilities: {
    label: 'Liabilities', order: [{ col: 'name', asc: true }],
    columns: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'liability_type', label: 'Type', type: 'text', required: true },
      { key: 'original_amount', label: `Original Amount (${CUR})`, type: 'number', required: true },
      { key: 'outstanding_amount', label: `Outstanding (${CUR})`, type: 'number', required: true },
      { key: 'interest_rate', label: 'Interest Rate (%)', type: 'number', default: 0 },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['name', 'liability_type', 'outstanding_amount', 'active'], money: ['original_amount', 'outstanding_amount'],
  },

  // ── Planning ─────────────────────────────────────────────
  savings_goals: {
    label: 'Savings Goals', order: [{ col: 'priority', asc: false }],
    columns: [
      { key: 'goal_name', label: 'Goal Name', type: 'text', required: true },
      { key: 'target_amount', label: `Target Amount (${CUR})`, type: 'number', required: true },
      { key: 'current_amount', label: `Current Amount (${CUR})`, type: 'number', default: 0 },
      { key: 'target_date', label: 'Target Date', type: 'date' },
      { key: 'priority', label: 'Priority', type: 'select', default: 'medium', options: [
        { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' } ] },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'status', label: 'Status', type: 'select', default: 'active', options: [
        { value: 'active', label: 'Active' }, { value: 'achieved', label: 'Achieved' }, { value: 'abandoned', label: 'Abandoned' } ] },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['goal_name', 'target_amount', 'current_amount', 'status', 'active'], money: ['target_amount', 'current_amount'],
  },
  budgets: {
    label: 'Budgets', order: [{ col: 'year', asc: false }, { col: 'month', asc: false }],
    columns: [
      { key: 'category_id', label: 'Category', type: 'select', required: true, options: { table: 'financial_categories', valueKey: 'id', labelKey: 'name', filter: { type: 'expense' } } },
      { key: 'month', label: 'Month (1-12)', type: 'number', required: true, default: new Date().getMonth() + 1 },
      { key: 'year', label: 'Year', type: 'number', required: true, default: new Date().getFullYear() },
      { key: 'budget_amount', label: `Budget Amount (${CUR})`, type: 'number', required: true },
      { key: 'alert_percentage', label: 'Alert at (%)', type: 'number', default: 80 },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['category_id', 'month', 'year', 'budget_amount', 'active'],
    lookupDisplay: { category_id: { table: 'financial_categories', labelKey: 'name' } }, money: ['budget_amount'],
  },
  reminders: {
    label: 'Reminders', order: [{ col: 'due_date', asc: true }], dateField: 'due_date',
    columns: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'reminder_type', label: 'Type', type: 'select', required: true, options: [
        { value: 'EMI', label: 'EMI' }, { value: 'Chitti', label: 'Chitti' }, { value: 'Interest collection', label: 'Interest collection' }, { value: 'Insurance', label: 'Insurance' },
        { value: 'SIP', label: 'SIP' }, { value: 'Rent', label: 'Rent' }, { value: 'Salary', label: 'Salary' }, { value: 'Loan repayment', label: 'Loan repayment' }, { value: 'Other', label: 'Other' } ] },
      { key: 'due_date', label: 'Due Date', type: 'date', required: true },
      { key: 'amount', label: `Amount (${CUR})`, type: 'number' },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'priority', label: 'Priority', type: 'select', default: 'medium', options: [
        { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' } ] },
      { key: 'status', label: 'Status', type: 'select', default: 'pending', options: [
        { value: 'pending', label: 'Pending' }, { value: 'done', label: 'Done' }, { value: 'snoozed', label: 'Snoozed' }, { value: 'cancelled', label: 'Cancelled' } ] },
      { key: 'active', label: 'Active', type: 'checkbox', default: true },
    ],
    listColumns: ['due_date', 'title', 'reminder_type', 'amount', 'status', 'active'], money: ['amount'],
  },

  // ── Settings ─────────────────────────────────────────────
  profiles: {
    label: 'Profile Settings', order: [], singleton: true,
    columns: [
      { key: 'full_name', label: 'Full Name', type: 'text', required: true },
      { key: 'email', label: 'Email', type: 'text', required: true },
      { key: 'mobile', label: 'Mobile', type: 'text' },
      { key: 'currency', label: 'Currency', type: 'text', default: 'INR' },
      { key: 'timezone', label: 'Timezone', type: 'text', default: 'Asia/Kolkata' },
    ],
    listColumns: ['full_name', 'email', 'currency'],
  },
};

// Which child tables block deletion of a parent, and via which FK column.
const DEPENDENTS = {
  financial_categories: [['transactions', 'category_id'], ['incomes', 'category_id'], ['expenses', 'category_id'], ['budgets', 'category_id'], ['recurring_transactions', 'category_id']],
  payment_modes: [['transactions', 'payment_mode_id'], ['expenses', 'payment_mode_id']],
  financial_accounts: [['transactions', 'account_id'], ['incomes', 'account_id'], ['expenses', 'account_id'], ['investments', 'account_id'], ['lending_transactions', 'account_id'], ['loan_payments', 'account_id'], ['chitti_transactions', 'account_id'], ['recurring_transactions', 'account_id']],
  income_sources: [['incomes', 'income_source_id']],
  investment_types: [['investments', 'investment_type_id']],
  chittis: [['chitti_members', 'chitti_id'], ['chitti_installments', 'chitti_id'], ['chitti_transactions', 'chitti_id']],
  chitti_members: [['chitti_installments', 'member_id'], ['chitti_transactions', 'member_id']],
  chitti_installments: [['chitti_transactions', 'installment_id']],
  lending_accounts: [['lending_transactions', 'lending_account_id']],
  loans: [['loan_payments', 'loan_id']],
};

// ============================================================
// NAV
// ============================================================
const NAV_GROUPS = [
  { items: [{ key: 'dashboard', label: '📊 Dashboard', view: 'dashboard' }] },
  { label: 'Finance', items: [
    { key: 'transactions', label: 'Transactions', view: 'transactions' },
    { key: 'incomes', label: 'Income', view: 'incomes' },
    { key: 'expenses', label: 'Expenses', view: 'expenses' },
    { key: 'transfers', label: 'Transfers', view: 'transfers' },
    { key: 'recurring_transactions', label: 'Recurring Transactions', view: 'recurring_transactions' },
  ]},
  { label: 'Accounts', items: [
    { key: 'bank_accounts', label: 'Bank Accounts', view: 'financial_accounts', presetFilter: { column: 'account_type', notIn: ['Cash'] } },
    { key: 'cash_accounts', label: 'Cash Accounts', view: 'financial_accounts', presetFilter: { column: 'account_type', in: ['Cash'] } },
    { key: 'payment_modes_1', label: 'Payment Modes', view: 'payment_modes' },
  ]},
  { label: 'Planning', items: [
    { key: 'budgets', label: 'Budgets', view: 'budgets' },
    { key: 'savings_goals', label: 'Savings Goals', view: 'savings_goals' },
    { key: 'reminders', label: 'Reminders', view: 'reminders' },
  ]},
  { label: 'Chitti', items: [
    { key: 'chittis', label: 'Chittis', view: 'chittis' },
    { key: 'chitti_members', label: 'Members', view: 'chitti_members' },
    { key: 'chitti_installments', label: 'Installments', view: 'chitti_installments' },
    { key: 'chitti_transactions', label: 'Transactions', view: 'chitti_transactions' },
  ]},
  { label: 'Lending', items: [
    { key: 'lending_accounts', label: 'People', view: 'lending_accounts' },
    { key: 'lending_transactions', label: 'Lending Transactions', view: 'lending_transactions' },
    { key: 'lending_interest', label: 'Interest', view: 'lending_interest' },
  ]},
  { label: 'Loans', items: [
    { key: 'loans', label: 'Loans', view: 'loans' },
    { key: 'loan_payments', label: 'Payments', view: 'loan_payments' },
  ]},
  { label: 'Investments', items: [
    { key: 'investment_types', label: 'Investment Types', view: 'investment_types' },
    { key: 'investments', label: 'Investments', view: 'investments' },
  ]},
  { label: 'Assets', items: [
    { key: 'assets', label: 'Assets', view: 'assets' },
    { key: 'liabilities', label: 'Liabilities', view: 'liabilities' },
  ]},
  { label: 'Master Data', items: [
    { key: 'financial_categories', label: 'Categories', view: 'financial_categories' },
    { key: 'income_sources', label: 'Income Sources', view: 'income_sources' },
    { key: 'payment_modes_2', label: 'Payment Modes', view: 'payment_modes' },
  ]},
  { items: [
    { key: 'reports', label: '📑 Reports', view: 'reports' },
    { key: 'settings', label: '⚙ Settings', view: 'profiles' },
  ]},
];

let State = { view: 'dashboard', rows: [], optionsCache: {}, tableSearch: '', sortKey: null, sortDir: 'asc',
  activeFilter: 'active', dateFrom: '', dateTo: '', presetFilter: null };

// ============================================================
// AUTH
// ============================================================
async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) showDashboard(); else showLogin();
}
function showLogin() { $('#loginScreen').hidden = false; $('#dashboard').hidden = true; }
function showDashboard() { $('#loginScreen').hidden = true; $('#dashboard').hidden = false; renderNav(); loadView('dashboard'); }

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;
  const errEl = $('#loginError');
  const btn = e.target.querySelector('button[type="submit"]');
  errEl.hidden = true; btn.disabled = true; btn.textContent = 'Signing in…';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Sign In';
  if (error) { errEl.textContent = error.message; errEl.hidden = false; return; }
  showDashboard();
});
$('#logoutBtn').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });

// ── Mobile sidebar ───────────────────────────────────────────
function setSidebarOpen(open) {
  $('.admin-sidebar')?.classList.toggle('open', open);
  $('#sidebarBackdrop')?.classList.toggle('show', open);
}
$('#menuToggle')?.addEventListener('click', () => setSidebarOpen(true));
$('#sidebarClose')?.addEventListener('click', () => setSidebarOpen(false));
$('#sidebarBackdrop')?.addEventListener('click', () => setSidebarOpen(false));

// ============================================================
// NAV RENDER
// ============================================================
function renderNav() {
  const nav = $('#adminNav');
  nav.innerHTML = NAV_GROUPS.map(g => `
    <div class="admin-nav-group">
      ${g.label ? `<div class="admin-nav-group__label">${esc(g.label)}</div>` : ''}
      ${g.items.map(it => `<button class="admin-nav-btn${it.key === State.navKey ? ' active' : ''}" data-nav="${it.key}">${it.label}</button>`).join('')}
    </div>`).join('');
  nav.querySelectorAll('.admin-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = NAV_GROUPS.flatMap(g => g.items).find(i => i.key === btn.dataset.nav);
      State.navKey = item.key; State.presetFilter = item.presetFilter || null;
      State.tableSearch = ''; State.sortKey = null; State.activeFilter = 'active'; State.dateFrom = ''; State.dateTo = '';
      $$('.admin-nav-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active');
      setSidebarOpen(false);
      loadView(item.view);
    });
  });
  if (!State.navKey) { State.navKey = 'dashboard'; nav.querySelector('[data-nav="dashboard"]')?.classList.add('active'); }
}

// ============================================================
// GENERIC TABLE LOAD / RENDER
// ============================================================
async function loadView(view) {
  State.view = view;
  const body = $('#viewBody');

  if (view === 'dashboard') { $('#viewTitle').textContent = 'Dashboard'; $('#addBtn').hidden = true; return renderDashboard(); }
  if (view === 'reports') { $('#viewTitle').textContent = 'Reports'; $('#addBtn').hidden = true; return renderReports(); }
  if (view === 'lending_interest') { $('#viewTitle').textContent = 'Interest — Lending'; $('#addBtn').hidden = true; return renderLendingInterest(); }
  if (view === 'transfers') { $('#viewTitle').textContent = 'Transfers'; $('#addBtn').hidden = false; $('#addBtn').onclick = openTransferModal; return renderTransfers(); }

  const cfg = TABLE_CONFIGS[view];
  $('#viewTitle').textContent = cfg.label;
  $('#addBtn').hidden = !!cfg.readOnly || !!cfg.singleton;
  $('#addBtn').onclick = () => openRecordModal(cfg, null);
  body.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Loading…</div>';

  try {
    let q = sb.from(view).select('*');
    (cfg.order || []).forEach(o => { q = q.order(o.col, { ascending: o.asc }); });
    const { data, error } = await q;
    if (error) throw error;
    State.rows = data || [];
    if (cfg.singleton) { $('#addBtn').hidden = true; return renderSingletonForm(cfg, data && data[0]); }
    await renderTable(cfg, State.rows);
  } catch (err) {
    body.innerHTML = `<div class="admin-empty">⚠️ Could not load ${esc(cfg.label)}: ${esc(err.message)}</div>`;
  }
}

function applyRowFilters(cfg, allRows) {
  let rows = allRows;
  if (State.presetFilter) {
    const { column, in: inList, notIn } = State.presetFilter;
    if (inList) rows = rows.filter(r => inList.includes(r[column]));
    if (notIn) rows = rows.filter(r => !notIn.includes(r[column]));
  }
  if (State.activeFilter === 'active') rows = rows.filter(r => r.active);
  else if (State.activeFilter === 'inactive') rows = rows.filter(r => !r.active);
  if (cfg.dateField && (State.dateFrom || State.dateTo)) {
    rows = rows.filter(r => {
      const d = r[cfg.dateField]; if (!d) return true;
      if (State.dateFrom && d < State.dateFrom) return false;
      if (State.dateTo && d > State.dateTo) return false;
      return true;
    });
  }
  if (State.tableSearch.trim()) {
    const term = State.tableSearch.trim().toLowerCase();
    rows = rows.filter(r => cfg.listColumns.some(c => String(r[c] ?? '').toLowerCase().includes(term)));
  }
  if (State.sortKey) {
    const dir = State.sortDir === 'asc' ? 1 : -1;
    rows = rows.slice().sort((a, b) => {
      let av = a[State.sortKey], bv = b[State.sortKey];
      if (av == null) return 1; if (bv == null) return -1;
      if (typeof av === 'string') av = av.toLowerCase(); if (typeof bv === 'string') bv = bv.toLowerCase();
      return av < bv ? -1 * dir : av > bv ? 1 * dir : 0;
    });
  }
  return rows;
}

async function renderTable(cfg, allRows) {
  const body = $('#viewBody');
  const cols = cfg.listColumns;
  await preloadLookups(cfg);
  const rows = applyRowFilters(cfg, allRows);

  body.innerHTML = `
    <div class="admin-toolbar">
      <div class="admin-toolbar__search">
        <span class="admin-toolbar__search-icon">🔎</span>
        <input type="search" id="tableSearchInput" placeholder="Search ${esc(cfg.label.toLowerCase())}…" value="${esc(State.tableSearch)}">
      </div>
      <div class="admin-toolbar__meta">
        <select id="activeFilterSelect" class="admin-filter-select">
          <option value="active" ${State.activeFilter === 'active' ? 'selected' : ''}>Active only</option>
          <option value="inactive" ${State.activeFilter === 'inactive' ? 'selected' : ''}>Inactive only</option>
          <option value="all" ${State.activeFilter === 'all' ? 'selected' : ''}>All</option>
        </select>
        ${cfg.dateField ? `<span class="admin-date-range"><input type="date" id="dateFromInput" value="${State.dateFrom}"> – <input type="date" id="dateToInput" value="${State.dateTo}"></span>` : ''}
        <span class="admin-toolbar__count">${rows.length} of ${allRows.length}</span>
        ${!cfg.readOnly && !cfg.singleton ? `<button class="admin-btn-sm" id="importBtn">⬆ Import</button>` : ''}
        <button class="admin-btn-sm" id="exportCsvBtn" ${!rows.length ? 'disabled' : ''}>⬇ CSV</button>
        <button class="admin-btn-sm" id="exportXlsxBtn" ${!rows.length ? 'disabled' : ''}>⬇ Excel</button>
        <button class="admin-btn-sm" id="exportJsonBtn" ${!rows.length ? 'disabled' : ''}>⬇ JSON</button>
      </div>
    </div>
    ${!rows.length
      ? `<div class="admin-empty">${allRows.length ? '🔍 No results match your filters.' : `No ${esc(cfg.label.toLowerCase())} yet. Click "+ Add" to create one.`}</div>`
      : `<div class="admin-table-wrap"><table class="admin-table">
        <thead><tr>
          ${cols.map(c => `<th class="sortable ${State.sortKey === c ? 'sorted-' + State.sortDir : ''}" data-sort="${c}">${esc(colLabel(cfg, c))}<span class="sort-arrow"></span></th>`).join('')}
          <th class="actions-col">Actions</th>
        </tr></thead>
        <tbody>
          ${rows.map(r => `<tr data-id="${r.id}">
              ${cols.map(c => `<td data-label="${esc(colLabel(cfg, c))}">${renderCell(cfg, c, r)}</td>`).join('')}
              <td class="actions" data-label="Actions">${renderRowActions(cfg, r)}</td>
            </tr>`).join('')}
        </tbody></table></div>`}`;

  body.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', () => handleRowAction(cfg, el.dataset.act, el.dataset.id)));

  const searchInput = $('#tableSearchInput');
  searchInput?.addEventListener('input', () => {
    State.tableSearch = searchInput.value;
    const pos = searchInput.selectionStart;
    renderTable(cfg, allRows);
    requestAnimationFrame(() => { const el = $('#tableSearchInput'); el?.focus(); el?.setSelectionRange(pos, pos); });
  });
  $('#activeFilterSelect')?.addEventListener('change', (e) => { State.activeFilter = e.target.value; renderTable(cfg, allRows); });
  $('#dateFromInput')?.addEventListener('change', (e) => { State.dateFrom = e.target.value; renderTable(cfg, allRows); });
  $('#dateToInput')?.addEventListener('change', (e) => { State.dateTo = e.target.value; renderTable(cfg, allRows); });
  body.querySelectorAll('th.sortable').forEach(th => th.addEventListener('click', () => {
    const key = th.dataset.sort;
    State.sortDir = (State.sortKey === key && State.sortDir === 'asc') ? 'desc' : 'asc';
    State.sortKey = key; renderTable(cfg, allRows);
  }));
  $('#exportCsvBtn')?.addEventListener('click', () => exportTable(cfg, 'csv', rows));
  $('#exportXlsxBtn')?.addEventListener('click', () => exportTable(cfg, 'xlsx', rows));
  $('#exportJsonBtn')?.addEventListener('click', () => exportTable(cfg, 'json', rows));
  $('#importBtn')?.addEventListener('click', () => openImportModal(cfg));
}

function colLabel(cfg, key) { const c = cfg.columns.find(c => c.key === key); return c ? c.label : key.replace(/_/g, ' '); }

// Resolve foreign-key ids to display labels using preloaded lookups.
async function preloadLookups(cfg) {
  const needs = new Set();
  Object.values(cfg.lookupDisplay || {}).forEach(l => needs.add(l.table));
  for (const t of needs) {
    if (!State.optionsCache[t]) {
      const { data } = await sb.from(t).select('*');
      State.optionsCache[t] = data || [];
    }
  }
}
function lookupLabel(cfg, key, id) {
  const l = cfg.lookupDisplay?.[key]; if (!l || !id) return null;
  const row = (State.optionsCache[l.table] || []).find(r => r.id === id);
  return row ? row[l.labelKey] : null;
}

function renderCell(cfg, key, row) {
  const val = row[key];
  const lbl = lookupLabel(cfg, key, val);
  if (lbl != null) return esc(lbl);
  if (cfg.money && cfg.money.includes(key)) return fmtMoney(val);
  if (cfg.monthYearFields && cfg.monthYearFields.includes(key)) return fmtMonthYear(val);
  if (key.endsWith('_date') || key === 'due_date') return val ? fmtDate(val) : '—';
  if (key === 'active') return `<span class="admin-pill admin-pill--${val ? 'active' : 'inactive'}">${val ? '✓ Active' : '✕ Inactive'}</span>`;
  if (typeof val === 'boolean') return `<span class="admin-pill admin-pill--${val ? 'yes' : 'no'}">${val ? '✓ Yes' : '✕ No'}</span>`;
  if (key === 'status' || key === 'transaction_type' || key === 'type' || key === 'priority') return val ? `<span class="admin-pill admin-pill--neutral">${esc(String(val).replace(/_/g, ' '))}</span>` : '—';
  if (val && typeof val === 'string' && val.length > 60) return `<span title="${esc(val)}">${esc(val.slice(0, 60))}…</span>`;
  return esc(val ?? '—');
}

function renderRowActions(cfg, row) {
  if (cfg.readOnly) return '';
  let html = `<button class="admin-btn-sm" data-act="edit" data-id="${row.id}">✎ Edit</button>`;
  if (row.active) html += `<button class="admin-btn-sm" data-act="deactivate" data-id="${row.id}">Deactivate</button>`;
  else html += `<button class="admin-btn-sm admin-btn-sm--primary" data-act="activate" data-id="${row.id}">Activate</button>`;
  html += `<button class="admin-btn-sm admin-btn-sm--danger" data-act="delete" data-id="${row.id}">🗑</button>`;
  return html;
}

async function handleRowAction(cfg, act, id) {
  const row = State.rows.find(r => String(r.id) === String(id));
  if (act === 'edit') return openRecordModal(cfg, row);
  if (act === 'activate' || act === 'deactivate') {
    const newActive = act === 'activate';
    const { error } = await sb.from(State.view).update({ active: newActive }).eq('id', id);
    if (error) return toast(error.message, 'error');
    // Ledger-linked records: mirror the active flag onto the transaction
    // that was posted for it, so deactivating a record removes its
    // financial impact from account balances (and reactivating restores
    // it) instead of leaving a stale, permanently-counted ledger entry.
    if (cfg.ledger && row?.transaction_id) {
      await sb.from('transactions').update({ active: newActive }).eq('id', row.transaction_id);
      const { data: tx } = await sb.from('transactions').select('account_id').eq('id', row.transaction_id).maybeSingle();
      if (tx?.account_id) await recalcAccountBalance(tx.account_id);
    }
    toast(newActive ? 'Record activated.' : 'Record deactivated.', 'success');
    return loadView(State.view);
  }
  if (act === 'delete') {
    const deps = DEPENDENTS[State.view] || [];
    for (const [childTable, fkCol] of deps) {
      const { count, error } = await sb.from(childTable).select('id', { count: 'exact', head: true }).eq(fkCol, id);
      if (!error && count > 0) {
        toast('This record has dependent records and cannot be deleted. Deactivate instead.', 'error');
        return;
      }
    }
    if (!confirm('Permanently delete this record? This cannot be undone.')) return;
    // Retract any linked ledger transaction first — otherwise the account
    // balance keeps reflecting money from a record that no longer exists.
    if (cfg.ledger && row?.transaction_id) {
      const { data: tx } = await sb.from('transactions').select('account_id').eq('id', row.transaction_id).maybeSingle();
      await sb.from('transactions').update({ active: false }).eq('id', row.transaction_id);
      if (tx?.account_id) await recalcAccountBalance(tx.account_id);
    }
    const { error } = await sb.from(State.view).delete().eq('id', id);
    if (error) return toast(error.message, 'error');
    toast('Record deleted.', 'success');
    return loadView(State.view);
  }
}

// ============================================================
// RECORD MODAL (add / edit)
// ============================================================
async function openRecordModal(cfg, row) {
  $('#modalTitle').textContent = row ? `Edit ${cfg.label}` : `Add ${cfg.label}`;
  const form = $('#recordForm');
  form.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Loading…</div>';
  $('#recordModal').hidden = false;

  const fieldsHtml = await Promise.all(cfg.columns.map(async (c) => await renderField(c, row)));
  form.innerHTML = fieldsHtml.join('');
  form.dataset.rowId = row?.id || '';

  form.onsubmit = async (e) => { e.preventDefault(); await saveRecord(cfg, row); };
  $('#modalClose').onclick = $('#modalCancel').onclick = () => { $('#recordModal').hidden = true; };
}

async function renderField(c, row) {
  const val = row ? row[c.key] : (c.default !== undefined ? c.default : '');
  const req = c.required ? 'required' : '';
  if (c.type === 'checkbox') {
    return `<div class="admin-field admin-field--checkbox"><input type="checkbox" id="f_${c.key}" ${val ? 'checked' : ''}><span>${esc(c.label)}</span></div>`;
  }
  if (c.type === 'select') {
    let opts = [];
    if (Array.isArray(c.options)) opts = c.options;
    else if (c.options?.table) {
      let q = sb.from(c.options.table).select('*').eq('active', true);
      if (c.options.filter) Object.entries(c.options.filter).forEach(([k, v]) => { q = q.eq(k, v); });
      const { data } = await q;
      opts = (data || []).map(r => ({ value: r[c.options.valueKey], label: r[c.options.labelKey] }));
      // Always include the currently-selected value even if it has since been deactivated,
      // so editing an old record never silently drops its reference.
      if (val && !opts.some(o => o.value === val)) {
        const { data: cur } = await sb.from(c.options.table).select('*').eq(c.options.valueKey, val).maybeSingle();
        if (cur) opts.push({ value: val, label: `${cur[c.options.labelKey]} (inactive)` });
      }
    }
    return `<div class="admin-field"><label for="f_${c.key}">${esc(c.label)}${c.required ? ' *' : ''}</label>
      <select id="f_${c.key}" ${req}><option value="">— Select —</option>
      ${opts.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(val) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
      </select></div>`;
  }
  if (c.type === 'textarea') return `<div class="admin-field"><label for="f_${c.key}">${esc(c.label)}</label><textarea id="f_${c.key}" ${req}>${esc(val ?? '')}</textarea></div>`;
  const inputType = c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text';
  const step = c.type === 'number' ? 'step="0.01"' : '';
  const readonly = c.readOnlyField ? 'readonly' : '';
  return `<div class="admin-field"><label for="f_${c.key}">${esc(c.label)}${c.required ? ' *' : ''}</label><input type="${inputType}" id="f_${c.key}" value="${esc(val ?? '')}" ${step} ${req} ${readonly}></div>`;
}

async function saveRecord(cfg, row) {
  const payload = {};
  cfg.columns.forEach(c => {
    const el = $(`#f_${c.key}`);
    if (!el) return;
    if (c.type === 'checkbox') payload[c.key] = el.checked;
    else if (c.type === 'number') payload[c.key] = el.value === '' ? null : Number(el.value);
    else payload[c.key] = el.value === '' ? null : el.value;
  });

  const btn = $('#modalSave'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    let savedRow;
    if (row) {
      const { data, error } = await sb.from(State.view).update(payload).eq('id', row.id).select().single();
      if (error) throw error; savedRow = data;
    } else {
      const { data, error } = await sb.from(State.view).insert(payload).select().single();
      if (error) throw error; savedRow = data;
    }
    if (cfg.ledger) await postLedgerEntry(cfg, savedRow, !row);
    toast('Saved successfully.', 'success');
    $('#recordModal').hidden = true;
    loadView(State.view);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Save';
  }
}

function renderSingletonForm(cfg, row) {
  const body = $('#viewBody');
  Promise.all(cfg.columns.map(c => renderField(c, row))).then(fieldsHtml => {
    body.innerHTML = `<div class="admin-section"><form id="singletonForm">${fieldsHtml.join('')}
      <div style="margin-top:16px"><button type="submit" class="admin-btn admin-btn--primary">Save</button></div></form></div>`;
    $('#singletonForm').onsubmit = async (e) => {
      e.preventDefault();
      const payload = {};
      cfg.columns.forEach(c => { const el = $(`#f_${c.key}`); if (el) payload[c.key] = c.type === 'number' ? Number(el.value) : el.value; });
      const { error } = row ? await sb.from(State.view).update(payload).eq('id', row.id) : await sb.from(State.view).insert(payload);
      if (error) return toast(error.message, 'error');
      toast('Settings saved.', 'success'); loadView(State.view);
    };
  });
}

// ============================================================
// LEDGER POSTING — writes the linked `transactions` row for a
// domain event, then refreshes the affected account's cached
// balance. Implements the "ledger" block in each TABLE_CONFIGS
// entry, per database/calculations.md.
// ============================================================
async function postLedgerEntry(cfg, savedRow, isCreate) {
  const L = cfg.ledger;
  // onlyOnCreate tables (investments) intentionally never touch the ledger
  // on edit in either direction — editing current_value shouldn't retract
  // the original invested_amount posting, so bail out completely here.
  if (L.onlyOnCreate && !isCreate) return;

  const { data: existing } = await sb.from(State.view).select('transaction_id').eq('id', savedRow.id).maybeSingle();
  const existingTxId = existing?.transaction_id || null;

  const accountId = savedRow[L.accountKey];
  let type = L.type;
  if (L.typeMap) type = L.typeMap[savedRow.transaction_type];
  const conditionHolds = (!L.onlyWhen || L.onlyWhen(savedRow)) && !!accountId && !!type;

  if (!conditionHolds) {
    // The record no longer qualifies for a ledger posting (e.g. an EMI's
    // status was changed away from "paid", or a lending transaction was
    // edited to type "adjustment"). If we'd previously posted one, retract
    // it — otherwise the account balance stays wrong forever.
    if (existingTxId) {
      const { data: oldTx } = await sb.from('transactions').select('account_id').eq('id', existingTxId).maybeSingle();
      await sb.from('transactions').update({ active: false }).eq('id', existingTxId);
      await sb.from(State.view).update({ transaction_id: null }).eq('id', savedRow.id);
      if (oldTx?.account_id) await recalcAccountBalance(oldTx.account_id);
    }
    return;
  }

  const txPayload = {
    account_id: accountId, category_id: savedRow[L.categoryKey] || null, transaction_type: type, active: true,
    amount: savedRow[L.amountKey], transaction_date: savedRow[L.dateKey] || todayISO(),
    description: (savedRow[L.descKey] || cfg.label) + ` (${cfg.label} #${savedRow.id.slice(0, 8)})`,
  };
  let txId = existingTxId;
  let previousAccountId = null;
  if (txId) {
    // Fetch the ledger row's CURRENT account before overwriting it — if the
    // person switched which account this record is tied to (e.g. edited an
    // expense from "Cash" to "HDFC Savings"), both the old and new account's
    // cached balances need refreshing, not just the new one.
    const { data: oldTx } = await sb.from('transactions').select('account_id').eq('id', txId).maybeSingle();
    previousAccountId = oldTx?.account_id || null;
    await sb.from('transactions').update(txPayload).eq('id', txId);
  } else {
    const { data: tx, error } = await sb.from('transactions').insert(txPayload).select().single();
    if (error) { toast('Saved, but ledger posting failed: ' + error.message, 'error'); return; }
    txId = tx.id;
    await sb.from(State.view).update({ transaction_id: txId }).eq('id', savedRow.id);
  }
  await recalcAccountBalance(accountId);
  if (previousAccountId && previousAccountId !== accountId) await recalcAccountBalance(previousAccountId);
}

async function recalcAccountBalance(accountId) {
  const { data: acct } = await sb.from('financial_accounts').select('opening_balance').eq('id', accountId).single();
  if (!acct) return;
  const { data: txs } = await sb.from('transactions').select('amount, transaction_type').eq('account_id', accountId).eq('active', true);
  const INFLOW = ['income', 'loan_received', 'interest_received', 'chitti_income'];
  const OUTFLOW = ['expense', 'investment', 'loan_given', 'loan_repayment', 'interest_paid'];
  let balance = Number(acct.opening_balance || 0);
  (txs || []).forEach(t => {
    if (INFLOW.includes(t.transaction_type)) balance += Number(t.amount);
    else if (OUTFLOW.includes(t.transaction_type)) balance -= Number(t.amount);
    else if (t.transaction_type === 'transfer') balance += Number(t.amount); // signed +/- per leg
  });
  await sb.from('financial_accounts').update({ current_balance: balance }).eq('id', accountId);
}

// ============================================================
// TRANSFERS — a transfer is two linked transactions rows (one
// negative leg on the source account, one positive leg on the
// destination), tied together via transfer_pair_id.
// ============================================================
async function renderTransfers() {
  const body = $('#viewBody');
  body.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Loading…</div>';
  const { data: txs } = await sb.from('transactions').select('*').eq('transaction_type', 'transfer').eq('active', true).order('transaction_date', { ascending: false });
  const { data: accounts } = await sb.from('financial_accounts').select('id, account_name');
  State.optionsCache.financial_accounts = accounts || [];
  const acctName = (id) => accounts?.find(a => a.id === id)?.account_name || '—';
  const rows = (txs || []).filter(t => Number(t.amount) < 0); // show the "from" leg only, one row per transfer
  body.innerHTML = !rows.length ? '<div class="admin-empty">No transfers yet. Click "+ Add" to move money between accounts.</div>' : `
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr>
      <th>Date</th><th>From</th><th>To</th><th>Amount</th><th>Note</th><th class="actions-col">Actions</th></tr></thead><tbody>
      ${rows.map(t => {
        const pair = txs.find(p => p.id === t.transfer_pair_id);
        return `<tr><td data-label="Date">${fmtDate(t.transaction_date)}</td><td data-label="From">${esc(acctName(t.account_id))}</td>
          <td data-label="To">${esc(acctName(pair?.account_id))}</td><td data-label="Amount">${fmtMoney(Math.abs(t.amount))}</td>
          <td data-label="Note">${esc(t.description || '—')}</td>
          <td class="actions" data-label="Actions"><button class="admin-btn-sm admin-btn-sm--danger" data-transfer-undo="${t.id}" data-pair="${pair?.id || ''}">Undo</button></td></tr>`;
      }).join('')}
    </tbody></table></div>`;

  body.querySelectorAll('[data-transfer-undo]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('Undo this transfer? Both legs will be reversed and account balances recalculated.')) return;
    const legId = btn.dataset.transferUndo, pairId = btn.dataset.pair;
    const { data: leg1 } = await sb.from('transactions').select('account_id').eq('id', legId).maybeSingle();
    await sb.from('transactions').update({ active: false }).eq('id', legId);
    let leg2AccountId = null;
    if (pairId) {
      const { data: leg2 } = await sb.from('transactions').select('account_id').eq('id', pairId).maybeSingle();
      leg2AccountId = leg2?.account_id || null;
      await sb.from('transactions').update({ active: false }).eq('id', pairId);
    }
    if (leg1?.account_id) await recalcAccountBalance(leg1.account_id);
    if (leg2AccountId) await recalcAccountBalance(leg2AccountId);
    toast('Transfer undone.', 'success');
    renderTransfers();
  }));
}

async function openTransferModal() {
  const { data: accounts } = await sb.from('financial_accounts').select('id, account_name').eq('active', true);
  $('#modalTitle').textContent = 'Add Transfer';
  $('#recordForm').innerHTML = `
    <div class="admin-field"><label>From Account *</label><select id="tfFrom" required>${(accounts || []).map(a => `<option value="${a.id}">${esc(a.account_name)}</option>`).join('')}</select></div>
    <div class="admin-field"><label>To Account *</label><select id="tfTo" required>${(accounts || []).map(a => `<option value="${a.id}">${esc(a.account_name)}</option>`).join('')}</select></div>
    <div class="admin-field"><label>Amount (${CUR}) *</label><input type="number" step="0.01" id="tfAmount" required></div>
    <div class="admin-field"><label>Date *</label><input type="date" id="tfDate" value="${todayISO()}" required></div>
    <div class="admin-field"><label>Note</label><input type="text" id="tfNote"></div>`;
  $('#recordModal').hidden = false;
  $('#recordForm').onsubmit = async (e) => {
    e.preventDefault();
    const from = $('#tfFrom').value, to = $('#tfTo').value, amount = Number($('#tfAmount').value), date = $('#tfDate').value, note = $('#tfNote').value;
    if (from === to) return toast('From and To accounts must differ.', 'error');
    const { data: leg1, error: e1 } = await sb.from('transactions').insert({ account_id: from, transaction_type: 'transfer', amount: -Math.abs(amount), transaction_date: date, description: note || 'Transfer' }).select().single();
    if (e1) return toast(e1.message, 'error');
    const { data: leg2, error: e2 } = await sb.from('transactions').insert({ account_id: to, transaction_type: 'transfer', amount: Math.abs(amount), transaction_date: date, description: note || 'Transfer', transfer_pair_id: leg1.id }).select().single();
    if (e2) return toast(e2.message, 'error');
    await sb.from('transactions').update({ transfer_pair_id: leg2.id }).eq('id', leg1.id);
    await recalcAccountBalance(from); await recalcAccountBalance(to);
    toast('Transfer recorded.', 'success'); $('#recordModal').hidden = true; renderTransfers();
  };
  $('#modalClose').onclick = $('#modalCancel').onclick = () => { $('#recordModal').hidden = true; };
}

// ============================================================
// EXPORT
// ============================================================
function exportTable(cfg, format, rows) {
  const cols = cfg.listColumns;
  const headers = cols.map(c => colLabel(cfg, c));
  const filename = `${State.view}-${todayISO()}`;
  if (format === 'json') {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${filename}.json`);
    return toast(`Exported ${rows.length} record(s) as JSON.`);
  }
  const data = rows.map(r => cols.map(c => {
    const lbl = lookupLabel(cfg, c, r[c]); if (lbl != null) return lbl;
    const v = r[c];
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    return v ?? '';
  }));
  if (format === 'csv') {
    const escCsv = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = [headers, ...data].map(row => row.map(escCsv).join(',')).join('\r\n');
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }), `${filename}.csv`);
  } else {
    if (typeof XLSX === 'undefined') return toast('Excel export library did not load.', 'error');
    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, cfg.label.slice(0, 31));
    XLSX.writeFile(wb, `${filename}.xlsx`);
  }
  toast(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'}.`);
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

// ============================================================
// IMPORT
// ============================================================
let ImportState = { cfg: null, parsed: null };
function openImportModal(cfg) {
  ImportState = { cfg, parsed: null };
  $('#importTextarea').value = ''; $('#importPreview').innerHTML = ''; $('#importConfirm').disabled = true;
  $('#importModal').hidden = false;
  $('#importModalClose').onclick = $('#importCancel').onclick = () => { $('#importModal').hidden = true; };
  $('#importFile').onchange = async (e) => { const f = e.target.files[0]; if (f) $('#importTextarea').value = await f.text(); };
  $('#importValidate').onclick = validateImport;
  $('#importConfirm').onclick = confirmImport;
}
function validateImport() {
  const cfg = ImportState.cfg;
  let arr;
  try { arr = JSON.parse($('#importTextarea').value); if (!Array.isArray(arr)) throw new Error('Root JSON must be an array of records.'); }
  catch (err) { $('#importPreview').innerHTML = `<div class="admin-dependent-warning">Invalid JSON: ${esc(err.message)}</div>`; $('#importConfirm').disabled = true; return; }

  const validKeys = new Set(cfg.columns.map(c => c.key));
  const requiredKeys = cfg.columns.filter(c => c.required).map(c => c.key);
  const existingIds = new Set(State.rows.map(r => r.id));
  let toCreate = 0, toUpdate = 0, invalid = 0, duplicate = 0;
  const seen = new Set();
  arr.forEach(rec => {
    const missing = requiredKeys.filter(k => rec[k] === undefined || rec[k] === null || rec[k] === '');
    const hasUnknown = Object.keys(rec).some(k => k !== 'id' && !validKeys.has(k));
    if (missing.length || hasUnknown) { invalid++; return; }
    const key = rec.id || JSON.stringify(rec);
    if (seen.has(key)) { duplicate++; return; } seen.add(key);
    if (rec.id && existingIds.has(rec.id)) toUpdate++; else toCreate++;
  });
  ImportState.parsed = arr;
  $('#importPreview').innerHTML = `
    <div class="row"><span>Records to create</span><strong>${toCreate}</strong></div>
    <div class="row"><span>Records to update</span><strong>${toUpdate}</strong></div>
    <div class="row"><span>Invalid records (skipped)</span><strong>${invalid}</strong></div>
    <div class="row"><span>Duplicate records (skipped)</span><strong>${duplicate}</strong></div>`;
  $('#importConfirm').disabled = !(toCreate + toUpdate > 0);
}
async function confirmImport() {
  const cfg = ImportState.cfg, arr = ImportState.parsed;
  if (!arr) return;
  const validKeys = new Set(cfg.columns.map(c => c.key));
  const existingIds = new Set(State.rows.map(r => r.id));
  let ok = 0, fail = 0;
  for (const rec of arr) {
    const clean = {}; Object.entries(rec).forEach(([k, v]) => { if (validKeys.has(k)) clean[k] = v; });
    let error;
    if (rec.id && existingIds.has(rec.id)) ({ error } = await sb.from(State.view).update(clean).eq('id', rec.id));
    else ({ error } = await sb.from(State.view).insert(clean));
    if (error) fail++; else ok++;
  }
  toast(`Import complete — ${ok} saved, ${fail} failed.`, fail ? 'error' : 'success');
  $('#importModal').hidden = true;
  loadView(State.view);
}

// ============================================================
// DASHBOARD (admin) — real numbers computed from live tables
// ============================================================
async function fetchAll(table, cols = '*') { const { data } = await sb.from(table).select(cols); return data || []; }

async function computeCoreFigures() {
  const [accounts, transactions, investments, assets, liabilities, lendingAccounts, lendingTx, loans, loanPayments, chittis, chittiInst, budgets, expenses, incomes] = await Promise.all([
    fetchAll('financial_accounts'), fetchAll('transactions'), fetchAll('investments'), fetchAll('assets'),
    fetchAll('liabilities'), fetchAll('lending_accounts'), fetchAll('lending_transactions'), fetchAll('loans'),
    fetchAll('loan_payments'), fetchAll('chittis'), fetchAll('chitti_installments'), fetchAll('budgets'),
    fetchAll('expenses'), fetchAll('incomes'),
  ]);
  const activeAccounts = accounts.filter(a => a.active);
  const totalCash = activeAccounts.filter(a => a.account_type === 'Cash').reduce((s, a) => s + Number(a.current_balance), 0);
  const totalBank = activeAccounts.filter(a => ['Savings Account', 'Current Account', 'Wallet'].includes(a.account_type)).reduce((s, a) => s + Number(a.current_balance), 0);
  const totalCreditCardOwed = activeAccounts.filter(a => a.account_type === 'Credit Card').reduce((s, a) => s + Number(a.current_balance), 0);
  const activeInvestments = investments.filter(i => i.active && ['active', 'partial_redeemed'].includes(i.status));
  const totalInvested = activeInvestments.reduce((s, i) => s + Number(i.invested_amount), 0);
  const totalInvestmentValue = activeInvestments.reduce((s, i) => s + Number(i.current_value), 0);
  const totalAssets = assets.filter(a => a.active).reduce((s, a) => s + Number(a.current_value), 0);
  const totalLiabilities = liabilities.filter(l => l.active).reduce((s, l) => s + Number(l.outstanding_amount), 0);

  const lendingByAccount = lendingAccounts.filter(l => l.active).map(l => {
    const txs = lendingTx.filter(t => t.lending_account_id === l.id && t.active);
    const given = txs.filter(t => t.transaction_type === 'principal_given').reduce((s, t) => s + Number(t.amount), 0);
    const received = txs.filter(t => t.transaction_type === 'principal_received').reduce((s, t) => s + Number(t.amount), 0);
    const interestReceived = txs.filter(t => t.transaction_type === 'interest_received').reduce((s, t) => s + Number(t.amount), 0);
    const outstanding = given - received;
    const days = Math.max(0, Math.floor((new Date() - new Date(l.start_date)) / 86400000));
    let expectedInterest = 0;
    if (l.interest_type === 'monthly_percentage') expectedInterest = outstanding * (l.interest_rate / 100) * (days / 30.44);
    else if (l.interest_type === 'annual_percentage') expectedInterest = outstanding * (l.interest_rate / 100) * (days / 365);
    else if (l.interest_type === 'fixed') expectedInterest = Number(l.interest_rate);
    return { ...l, given, received, interestReceived, outstanding, days, expectedInterest };
  });
  const totalOutstandingLending = lendingByAccount.filter(l => l.status === 'active').reduce((s, l) => s + l.outstanding, 0);
  const totalInterestExpected = lendingByAccount.reduce((s, l) => s + Math.max(0, l.expectedInterest - l.interestReceived), 0);
  const totalInterestReceived = lendingByAccount.reduce((s, l) => s + l.interestReceived, 0);

  const loansByLoan = loans.filter(l => l.active).map(l => {
    const payments = loanPayments.filter(p => p.loan_id === l.id && p.status === 'paid');
    const principalPaid = payments.reduce((s, p) => s + Number(p.principal_component), 0);
    return { ...l, outstanding: Number(l.principal_amount) - principalPaid, paidCount: payments.length };
  });
  const totalLoanOutstanding = loansByLoan.filter(l => l.status === 'active').reduce((s, l) => s + l.outstanding, 0);
  const upcomingEmi = loanPayments.filter(p => p.status === 'pending' && p.active).sort((a, b) => a.payment_date.localeCompare(b.payment_date))[0];

  const upcomingChittiInstallments = chittiInst.filter(i => i.active && ['pending', 'partial', 'overdue'].includes(i.status)).sort((a, b) => a.due_date.localeCompare(b.due_date));

  const now = new Date(); const y = now.getFullYear(), m = now.getMonth() + 1;
  const { start, end } = monthBounds(y, m);
  const monthlyIncome = incomes.filter(i => i.active && i.income_date >= start && i.income_date <= end).reduce((s, i) => s + Number(i.amount), 0);
  const monthlyExpense = expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);

  const netWorth = totalCash + totalBank + totalInvestmentValue + totalAssets + totalOutstandingLending - totalLoanOutstanding - totalLiabilities - totalCreditCardOwed;

  return {
    accounts, transactions, incomes, expenses, budgets, lendingByAccount, loansByLoan, chittis, upcomingChittiInstallments,
    totalCash, totalBank, totalCreditCardOwed, totalInvested, totalInvestmentValue, totalAssets, totalLiabilities,
    totalOutstandingLending, totalInterestExpected, totalInterestReceived, totalLoanOutstanding, upcomingEmi,
    monthlyIncome, monthlyExpense, monthlySavings: monthlyIncome - monthlyExpense, netWorth,
  };
}

async function renderDashboard() {
  const body = $('#viewBody');
  body.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Crunching the numbers…</div>';
  const f = await computeCoreFigures();

  body.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-card__label">💵 Total Cash</div><div class="kpi-card__value">${fmtMoney(f.totalCash)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">🏦 Total Bank Balance</div><div class="kpi-card__value">${fmtMoney(f.totalBank)}</div></div>
      <div class="kpi-card kpi-card--investment"><div class="kpi-card__label">📈 Total Investments</div><div class="kpi-card__value">${fmtMoney(f.totalInvestmentValue)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">🏠 Total Assets</div><div class="kpi-card__value">${fmtMoney(f.totalAssets)}</div></div>
      <div class="kpi-card kpi-card--expense"><div class="kpi-card__label">💳 Total Liabilities</div><div class="kpi-card__value">${fmtMoney(f.totalLiabilities + f.totalCreditCardOwed)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">🏆 Net Worth</div><div class="kpi-card__value">${fmtMoney(f.netWorth)}</div></div>
      <div class="kpi-card kpi-card--income"><div class="kpi-card__label">💰 Monthly Income</div><div class="kpi-card__value">${fmtMoney(f.monthlyIncome)}</div></div>
      <div class="kpi-card kpi-card--expense"><div class="kpi-card__label">💸 Monthly Expenses</div><div class="kpi-card__value">${fmtMoney(f.monthlyExpense)}</div></div>
      <div class="kpi-card kpi-card--income"><div class="kpi-card__label">🎯 Monthly Savings</div><div class="kpi-card__value">${fmtMoney(f.monthlySavings)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">🤝 Money Given (Outstanding)</div><div class="kpi-card__value">${fmtMoney(f.totalOutstandingLending)}</div></div>
      <div class="kpi-card kpi-card--warning"><div class="kpi-card__label">💹 Interest Expected</div><div class="kpi-card__value">${fmtMoney(f.totalInterestExpected)}</div></div>
      <div class="kpi-card kpi-card--income"><div class="kpi-card__label">💹 Interest Received</div><div class="kpi-card__value">${fmtMoney(f.totalInterestReceived)}</div></div>
      <div class="kpi-card kpi-card--warning"><div class="kpi-card__label">🏦 Loan Outstanding</div><div class="kpi-card__value">${fmtMoney(f.totalLoanOutstanding)}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">📅 Upcoming EMI</div><div class="kpi-card__value">${f.upcomingEmi ? fmtMoney(f.upcomingEmi.total_amount) : '—'}</div><div class="kpi-card__sub">${f.upcomingEmi ? fmtDate(f.upcomingEmi.payment_date) : 'None scheduled'}</div></div>
      <div class="kpi-card"><div class="kpi-card__label">🧶 Chitti Upcoming</div><div class="kpi-card__value">${f.upcomingChittiInstallments.length}</div><div class="kpi-card__sub">${f.upcomingChittiInstallments[0] ? 'Next: ' + fmtDate(f.upcomingChittiInstallments[0].due_date) : 'None due'}</div></div>
    </div>

    <div class="admin-grid-2">
      <div class="admin-section"><h3>Income vs Expense (this month)</h3><div class="chart-wrap"><canvas id="chartIncomeExpense"></canvas></div></div>
      <div class="admin-section"><h3>Expense by Category (this month)</h3><div class="chart-wrap"><canvas id="chartExpenseCategory"></canvas></div></div>
    </div>
    <div class="admin-grid-2">
      <div class="admin-section"><h3>Net Worth Breakdown</h3><div class="chart-wrap"><canvas id="chartNetWorth"></canvas></div></div>
      <div class="admin-section"><h3>6-Month Income vs Expense Trend</h3><div class="chart-wrap"><canvas id="chartTrend"></canvas></div></div>
    </div>

    <div class="admin-section" id="healthScoreSection"><h3>Financial Health Score</h3><div class="admin-loading"><div class="admin-spinner"></div></div></div>
  `;

  new Chart($('#chartIncomeExpense'), { type: 'bar', data: { labels: ['This Month'], datasets: [
    { label: 'Income', data: [f.monthlyIncome], backgroundColor: getVar('--c-income') },
    { label: 'Expense', data: [f.monthlyExpense], backgroundColor: getVar('--c-expense') },
  ]}, options: { responsive: true, maintainAspectRatio: false } });

  const now = new Date(); const { start, end } = monthBounds(now.getFullYear(), now.getMonth() + 1);
  const catMap = {};
  f.expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).forEach(x => {
    const cat = lookupCategoryName(x.category_id) || 'Uncategorized';
    catMap[cat] = (catMap[cat] || 0) + Number(x.amount);
  });
  new Chart($('#chartExpenseCategory'), { type: 'doughnut', data: { labels: Object.keys(catMap), datasets: [{ data: Object.values(catMap), backgroundColor: chartPalette(Object.keys(catMap).length) }] }, options: { responsive: true, maintainAspectRatio: false } });

  const nwMap = {
    'Cash': f.totalCash, 'Bank': f.totalBank, 'Investments': f.totalInvestmentValue,
    'Receivables': f.totalOutstandingLending, 'Loans Outstanding': -f.totalLoanOutstanding, 'Liabilities': -(f.totalLiabilities + f.totalCreditCardOwed),
  };
  new Chart($('#chartNetWorth'), { type: 'pie', data: { labels: Object.keys(nwMap), datasets: [{ data: Object.values(nwMap).map(v => Math.abs(v)), backgroundColor: chartPalette(6) }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } } } });

  const trendMonths = []; for (let i = 5; i >= 0; i--) { const dd = new Date(); dd.setMonth(dd.getMonth() - i); trendMonths.push(dd); }
  const trend = trendMonths.map(mo => {
    const { start: s2, end: e2 } = monthBounds(mo.getFullYear(), mo.getMonth() + 1);
    const inc = f.incomes.filter(x => x.active && x.income_date >= s2 && x.income_date <= e2).reduce((s, x) => s + Number(x.amount), 0);
    const exp = f.expenses.filter(x => x.active && x.expense_date >= s2 && x.expense_date <= e2).reduce((s, x) => s + Number(x.amount), 0);
    return { label: mo.toLocaleDateString(LOCALE, { month: 'short' }), inc, exp };
  });
  new Chart($('#chartTrend'), { type: 'line', data: { labels: trend.map(t => t.label), datasets: [
    { label: 'Income', data: trend.map(t => t.inc), borderColor: getVar('--c-income'), backgroundColor: 'transparent', tension: .3 },
    { label: 'Expense', data: trend.map(t => t.exp), borderColor: getVar('--c-expense'), backgroundColor: 'transparent', tension: .3 } ] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } } });

  renderHealthScore(f);
}

function getVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }
function chartPalette(n) { const base = ['#4F46E5', '#0EA5E9', '#16A34A', '#D97706', '#DC2626', '#8B5CF6', '#EC4899', '#14B8A6']; return Array.from({ length: n }, (_, i) => base[i % base.length]); }
let categoryCache = null;
function lookupCategoryName(id) { return categoryCache?.find(c => c.id === id)?.name; }

async function renderHealthScore(f) {
  if (!categoryCache) categoryCache = await fetchAll('financial_categories');
  const section = $('#healthScoreSection');
  const savingsRatePct = f.monthlyIncome > 0 ? ((f.monthlyIncome - f.monthlyExpense) / f.monthlyIncome) * 100 : 0;
  const savingsScore = clamp(savingsRatePct * 2.5, 0, 100);

  const avgMonthlyExpense = f.monthlyExpense || (f.expenses.reduce((s, x) => s + Number(x.amount), 0) / 6) || 1;
  const liquid = f.totalCash + f.totalBank;
  const emergencyScore = clamp((liquid / (avgMonthlyExpense * 6)) * 100, 0, 100);

  const grossAssets = f.totalCash + f.totalBank + f.totalInvestmentValue + f.totalAssets + f.totalOutstandingLending;
  const debtScore = clamp(100 - ((f.totalLoanOutstanding + f.totalLiabilities) / (grossAssets || 1)) * 100, 0, 100);

  let positiveMonths = 0;
  for (let i = 0; i < 6; i++) {
    const d = new Date(); d.setMonth(d.getMonth() - i);
    const { start, end } = monthBounds(d.getFullYear(), d.getMonth() + 1);
    const inc = f.incomes.filter(x => x.active && x.income_date >= start && x.income_date <= end).reduce((s, x) => s + Number(x.amount), 0);
    const exp = f.expenses.filter(x => x.active && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);
    if (inc - exp > 0) positiveMonths++;
  }
  const cashFlowScore = clamp((positiveMonths / 6) * 100, 0, 100);

  const investmentRatioPct = grossAssets > 0 ? (f.totalInvestmentValue / grossAssets) * 100 : 0;
  const investmentScore = clamp(investmentRatioPct * 2, 0, 100);

  let budgetScore = 100, budgetNote = 'No budgets configured yet — nothing to fail.';
  const activeBudgets = f.budgets.filter(b => b.active);
  if (activeBudgets.length) {
    let within = 0, total = 0;
    for (let i = 0; i < 3; i++) {
      const d = new Date(); d.setMonth(d.getMonth() - i);
      const monthBudgets = activeBudgets.filter(b => b.month === d.getMonth() + 1 && b.year === d.getFullYear());
      monthBudgets.forEach(b => {
        total++;
        const { start, end } = monthBounds(b.year, b.month);
        const spent = f.expenses.filter(x => x.active && x.category_id === b.category_id && x.expense_date >= start && x.expense_date <= end).reduce((s, x) => s + Number(x.amount), 0);
        if (spent <= b.budget_amount) within++;
      });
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

  section.innerHTML = `
    <h3>Financial Health Score — <span style="color:var(--c-primary)">${overall}/100</span></h3>
    <div class="health-score-grid">
      ${items.map(i => `<div class="health-score-item">
        <div class="health-score-item__label">${esc(i.label)}</div>
        <div class="health-score-item__bar"><div class="health-score-item__bar-fill" style="width:${i.score}%"></div></div>
        <div class="health-score-item__val">${Math.round(i.score)}/100</div>
        <div class="kpi-card__sub">${esc(i.note)}</div>
      </div>`).join('')}
    </div>
    <div class="admin-disclaimer">This is a personal planning indicator, not financial advice.</div>`;
}
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// ============================================================
// LENDING → INTEREST view (read-only calculated summary)
// ============================================================
async function renderLendingInterest() {
  const body = $('#viewBody');
  body.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Loading…</div>';
  const f = await computeCoreFigures();
  const rows = f.lendingByAccount;
  body.innerHTML = !rows.length ? '<div class="admin-empty">No lending records yet.</div>' : `
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr>
      <th>Person</th><th>Principal</th><th>Rate</th><th>Days Outstanding</th><th>Outstanding Principal</th><th>Interest Received</th><th>Expected Interest</th><th>Total Receivable</th>
    </tr></thead><tbody>
      ${rows.map(l => `<tr>
        <td data-label="Person">${esc(l.person_name)}</td>
        <td data-label="Principal">${fmtMoney(l.principal_amount)}</td>
        <td data-label="Rate">${l.interest_rate}% (${l.interest_type.replace('_', ' ')})</td>
        <td data-label="Days">${l.days}</td>
        <td data-label="Outstanding">${fmtMoney(l.outstanding)}</td>
        <td data-label="Interest Received">${fmtMoney(l.interestReceived)}</td>
        <td data-label="Expected Interest">${fmtMoney(l.expectedInterest)}</td>
        <td data-label="Total Receivable">${fmtMoney(l.outstanding + Math.max(0, l.expectedInterest - l.interestReceived))}</td>
      </tr>`).join('')}
    </tbody></table></div>`;
}

// ============================================================
// REPORTS — cash flow statement + net worth breakdown
// ============================================================
async function renderReports() {
  const body = $('#viewBody');
  body.innerHTML = '<div class="admin-loading"><div class="admin-spinner"></div>Loading…</div>';
  const f = await computeCoreFigures();
  const now = new Date(); const { start, end } = monthBounds(now.getFullYear(), now.getMonth() + 1);
  const tx = f.transactions.filter(t => t.active && t.transaction_date >= start && t.transaction_date <= end);
  const sum = (type) => tx.filter(t => t.transaction_type === type).reduce((s, t) => s + Number(t.amount), 0);
  const lendingGiven = f.lendingByAccount.reduce((s, l) => s + l.given, 0);
  const openingBalance = f.accounts.reduce((s, a) => s + Number(a.current_balance), 0) - (sum('income') + sum('loan_received') + sum('interest_received') + sum('chitti_income') - sum('expense') - sum('investment') - sum('loan_repayment') - lendingGiven);
  const closing = openingBalance + sum('income') + sum('loan_received') + sum('interest_received') + sum('chitti_income') - sum('expense') - sum('investment') - sum('loan_repayment') - lendingGiven;

  body.innerHTML = `
    <div class="admin-grid-2">
      <div class="admin-section">
        <h3>Cash Flow — ${now.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })}</h3>
        <table class="admin-table"><tbody>
          <tr><td>Opening Balance</td><td style="text-align:right">${fmtMoney(openingBalance)}</td></tr>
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
      <div class="admin-section">
        <h3>Net Worth Breakdown</h3>
        <table class="admin-table"><tbody>
          <tr><td>Cash</td><td style="text-align:right">${fmtMoney(f.totalCash)}</td></tr>
          <tr><td>Bank Accounts</td><td style="text-align:right">${fmtMoney(f.totalBank)}</td></tr>
          <tr><td>Investments</td><td style="text-align:right">${fmtMoney(f.totalInvestmentValue)}</td></tr>
          <tr><td>Assets</td><td style="text-align:right">${fmtMoney(f.totalAssets)}</td></tr>
          <tr><td>Receivables (Lending)</td><td style="text-align:right">${fmtMoney(f.totalOutstandingLending)}</td></tr>
          <tr><td>− Loans Outstanding</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(f.totalLoanOutstanding)}</td></tr>
          <tr><td>− Other Liabilities</td><td style="text-align:right;color:var(--c-expense)">${fmtMoney(f.totalLiabilities + f.totalCreditCardOwed)}</td></tr>
          <tr style="font-weight:700;border-top:2px solid var(--c-border)"><td>= Net Worth</td><td style="text-align:right">${fmtMoney(f.netWorth)}</td></tr>
        </tbody></table>
      </div>
    </div>
    <div class="admin-section">
      <h3>Export</h3>
      <p class="admin-hint">Full database backup as JSON — every table, current as of now.</p>
      <button class="admin-btn admin-btn--primary" id="fullBackupBtn">⬇ Full JSON Backup</button>
    </div>`;
  $('#fullBackupBtn').onclick = fullBackup;
}

async function fullBackup() {
  const tables = Object.keys(TABLE_CONFIGS);
  const out = {};
  for (const t of tables) out[t] = await fetchAll(t);
  downloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `wealth-ledger-backup-${todayISO()}.json`);
  toast('Full backup downloaded.', 'success');
}

// ============================================================
// INIT
// ============================================================
checkSession();
