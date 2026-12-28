import { api } from '../api.js';
import { showToast, customPrompt, customConfirm, openExpenseModal, escapeHtml } from '../components/ui.js';
import { triggerAutomationEvent } from './automations.js';
import { triggerHaptic } from '../capacitor-bridge.js';

let expenseChart = null;
let allExpenses = [];
let expenseSearch = '';
let expenseTypeFilter = 'All';

export async function initExpenses() {
  const container = document.getElementById('module-expenses');
  container.innerHTML = `
    <div class="flex justify-between items-center module-header-row" style="margin-bottom: 2rem;">
      <h2>Expense Tracker</h2>
      <div class="flex gap-2 expense-toolbar">
        <select id="expense-filter" class="form-control" style="width: 150px; padding: 0.5rem;" aria-label="Filter transactions by timeframe">
          <option value="all">All Time</option>
          <option value="month">This Month</option>
        </select>
        <button class="btn btn-success" id="btn-add-income"><i class="fa-solid fa-plus"></i> Add Income</button>
        <button class="btn btn-danger" id="btn-add-expense"><i class="fa-solid fa-minus"></i> Add Expense</button>
      </div>
    </div>
    
    <div class="grid grid-cols-3 gap-4" style="margin-bottom: 2rem;">
      <div class="card glass text-center">
        <h3 style="color: var(--success-color)">Total Income</h3>
        <h2 id="total-income" class="tabular-num">₹0.00</h2>
      </div>
      <div class="card glass text-center">
        <h3 style="color: var(--danger-color)">Total Expense</h3>
        <h2 id="total-expense" class="tabular-num">₹0.00</h2>
      </div>
      <div class="card glass text-center">
        <h3 style="color: var(--primary-color)">Balance</h3>
        <h2 id="net-balance" class="tabular-num">₹0.00</h2>
      </div>
    </div>

    <div class="card glass expense-budget-card" id="expense-budget-card">
      <div class="flex justify-between items-center" style="gap: 0.5rem; flex-wrap: wrap;">
        <span style="font-size: 0.88rem; font-weight: 600; color: var(--text-main);">
          <i class="fa-solid fa-piggy-bank" style="color: var(--primary-color); margin-right: 6px;"></i>
          Monthly Budget: <span id="expense-budget-text" class="tabular-num">₹0 / Not set</span>
        </span>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-set-budget">Set Limit</button>
      </div>
      <div class="expense-budget-track">
        <div class="expense-budget-fill" id="expense-budget-fill" style="width: 0%;"></div>
      </div>
    </div>

    <div class="px-toolbar-strip">
      <div class="px-search-box">
        <i class="fa-solid fa-magnifying-glass"></i>
        <input type="search" id="expense-search-input" placeholder="Search categories..." autocomplete="off">
      </div>
      <div class="px-chip-row" id="expense-type-chips">
        <button type="button" class="px-filter-chip active" data-type="All">All</button>
        <button type="button" class="px-filter-chip" data-type="Expense">Expenses</button>
        <button type="button" class="px-filter-chip" data-type="Income">Income</button>
      </div>
    </div>

    <div class="grid grid-cols-3 gap-4 expense-main-grid">
      <div class="card glass col-span-2 expense-table-card">
        <div class="table-responsive">
          <table style="width: 100%; text-align: left; border-collapse: collapse;">
            <thead>
              <tr style="border-bottom: 1px solid var(--card-border);">
                <th style="padding: 1rem;">Date</th>
                <th style="padding: 1rem;">Category</th>
                <th style="padding: 1rem;">Amount</th>
                <th style="padding: 1rem; text-align: right;">Action</th>
              </tr>
            </thead>
            <tbody id="expense-list"></tbody>
          </table>
        </div>
      </div>
      <div class="card glass flex-col">
        <h3 style="margin-bottom: 1rem; text-align: center;">Expenses by Category</h3>
        <div style="position: relative; height: 300px; width: 100%; display: flex; justify-content: center; align-items: center;">
          <canvas id="miniExpenseChart"></canvas>
        </div>
      </div>
    </div>
  `;

  await loadExpenses();

  document.getElementById('btn-add-income').onclick = () => showAddModal('Income');
  document.getElementById('btn-add-expense').onclick = () => showAddModal('Expense');
  document.getElementById('expense-filter').onchange = renderExpenses;
  document.getElementById('expense-search-input').oninput = (e) => {
    expenseSearch = e.target.value.trim().toLowerCase();
    renderExpenses();
  };
  document.querySelectorAll('#expense-type-chips .px-filter-chip').forEach(chip => {
    chip.onclick = () => {
      triggerHaptic('selection');
      expenseTypeFilter = chip.getAttribute('data-type');
      document.querySelectorAll('#expense-type-chips .px-filter-chip').forEach(c => c.classList.toggle('active', c === chip));
      renderExpenses();
    };
  });
  document.getElementById('btn-set-budget').onclick = async () => {
    const current = localStorage.getItem('px_monthly_budget') || '';
    const valStr = await customPrompt('Enter monthly spending limit (₹):', current || '15000');
    if (valStr === null) return;
    const val = parseFloat(valStr);
    if (isNaN(val) || val < 0) {
      showToast('Enter a valid amount (0 to clear)', 'error');
      return;
    }
    if (val === 0) localStorage.removeItem('px_monthly_budget');
    else localStorage.setItem('px_monthly_budget', String(val));
    showToast(val === 0 ? 'Budget limit cleared' : `Monthly budget set to ₹${val.toLocaleString('en-IN')}`);
    renderExpenses();
  };

  if (!window._expensesAiListenerAdded) {
    window.addEventListener('ai_refresh_expenses', loadExpenses);
    window._expensesAiListenerAdded = true;
  }
}

async function showAddModal(type) {
  const entry = await openExpenseModal(type);
  if (!entry) return;

  const tempId = 'temp_' + Date.now();
  const tempExpense = { _id: tempId, type: entry.type, category: entry.category, amount: entry.amount, date: new Date().toISOString(), _pending: true };
  allExpenses.unshift(tempExpense);
  renderExpenses();

  try {
    await api.createExpense({ type: entry.type, category: entry.category, description: entry.category, amount: entry.amount });
    showToast('Transaction added');
    if (entry.type === 'Expense') {
      triggerAutomationEvent('expense_added', { amount: entry.amount, category: entry.category });
    }
    await loadExpenses();
  } catch (err) {
    showToast(err.message, 'error');
    await loadExpenses();
  }
}

async function loadExpenses() {
  try {
    const res = await api.getExpenses();
    if (res.success) {
      allExpenses = res.data;
      renderExpenses();
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function renderExpenses() {
  const list = document.getElementById('expense-list');
  const filter = document.getElementById('expense-filter').value;
  list.innerHTML = '';

  let income = 0;
  let expense = 0;
  let monthlyExpenseTotal = 0;
  let renderedRows = 0;
  const categoryTotals = {};

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  allExpenses.forEach(exp => {
    const expDate = new Date(exp.date);
    const amt = Number(exp.amount) || 0;
    if (exp.type !== 'Income' && expDate.getMonth() === currentMonth && expDate.getFullYear() === currentYear) {
      monthlyExpenseTotal += amt;
    }

    if (filter === 'month' && (expDate.getMonth() !== currentMonth || expDate.getFullYear() !== currentYear)) {
      return;
    }
    if (expenseTypeFilter !== 'All' && exp.type !== expenseTypeFilter) {
      return;
    }
    if (expenseSearch && !(exp.category || '').toLowerCase().includes(expenseSearch)) {
      return;
    }

    renderedRows++;
    if (exp.type === 'Income') income += amt;
    else {
      expense += amt;
      categoryTotals[exp.category] = (categoryTotals[exp.category] || 0) + amt;
    }

    const tr = document.createElement('tr');
    tr.style.borderBottom = '1px solid var(--card-border)';
    const color = exp.type === 'Income' ? 'var(--success-color)' : 'var(--danger-color)';
    const sign = exp.type === 'Income' ? '+' : '-';

    tr.innerHTML = `
      <td style="padding: 1rem; font-size: 0.9rem; color: var(--text-muted);" class="tabular-num">${expDate.toLocaleDateString()}</td>
      <td style="padding: 1rem; font-weight: 500;">
        <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${color}; margin-right:8px;"></span>
        ${escapeHtml(exp.category)}
      </td>
      <td style="padding: 1rem; font-weight: 600; color: ${color};" class="tabular-num">${sign}₹${amt.toFixed(2)}</td>
      <td style="padding: 1rem; text-align: right;">
        <button class="btn btn-secondary btn-delete" aria-label="Delete transaction" style="padding: 0.35rem 0.6rem; border-radius: 6px;" ${exp._pending ? 'disabled' : ''}><i class="fa-solid fa-trash"></i></button>
      </td>
    `;

    tr.querySelector('.btn-delete').onclick = async () => {
      if (exp._pending) return;
      if (await customConfirm('Are you sure you want to delete this transaction?')) {
        allExpenses = allExpenses.filter(e => e._id !== exp._id);
        renderExpenses();

        api.deleteExpense(exp._id).then(() => {
          showToast('Transaction deleted');
        }).catch(() => {
          showToast('Failed to delete', 'error');
          loadExpenses();
        });
      }
    };

    list.appendChild(tr);
  });

  if (renderedRows === 0) {
    list.innerHTML = `
      <tr>
        <td colspan="4" class="empty-state-cell">
          <div class="dash-empty-state" style="padding: 2rem 1rem;">
            <i class="fa-solid fa-receipt"></i>
            <p>No transactions for this period yet.</p>
          </div>
        </td>
      </tr>
    `;
  }

  document.getElementById('total-income').textContent = `₹${income.toFixed(2)}`;
  document.getElementById('total-expense').textContent = `₹${expense.toFixed(2)}`;
  document.getElementById('net-balance').textContent = `₹${(income - expense).toFixed(2)}`;

  const budgetVal = parseFloat(localStorage.getItem('px_monthly_budget') || '0');
  const budgetText = document.getElementById('expense-budget-text');
  const budgetFill = document.getElementById('expense-budget-fill');
  if (budgetText && budgetFill) {
    if (budgetVal > 0) {
      const pct = Math.min(100, Math.round((monthlyExpenseTotal / budgetVal) * 100));
      budgetText.textContent = `₹${monthlyExpenseTotal.toLocaleString('en-IN')} / ₹${budgetVal.toLocaleString('en-IN')} (${pct}%)`;
      budgetFill.style.width = `${pct}%`;
      budgetFill.className = `expense-budget-fill ${monthlyExpenseTotal > budgetVal ? 'over' : (pct >= 80 ? 'warn' : '')}`;
    } else {
      budgetText.textContent = `₹${monthlyExpenseTotal.toLocaleString('en-IN')} this month • No limit set`;
      budgetFill.style.width = '0%';
      budgetFill.className = 'expense-budget-fill';
    }
  }

  updateChart(categoryTotals);
}

function updateChart(categories) {
  const ctx = document.getElementById('miniExpenseChart');
  if (!ctx || typeof window.Chart === 'undefined') return;

  if (expenseChart) expenseChart.destroy();

  const labels = Object.keys(categories);
  const data = Object.values(categories);

  if (labels.length === 0) {
    labels.push('No Expenses');
    data.push(1);
  }

  expenseChart = new window.Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: ['#EF4444', '#F59E0B', '#3B82F6', '#8B5CF6', '#EC4899', '#10B981'],
        borderWidth: 0,
        borderRadius: 12,
        spacing: 5,
        hoverOffset: 15
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: 'bottom',
          labels: {
            color: getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim(),
            padding: 20,
            font: { family: "'Poppins', sans-serif" }
          }
        },
        tooltip: {
          backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--chart-tooltip-bg').trim(),
          titleColor: getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim(),
          bodyColor: getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim(),
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--card-border').trim(),
          borderWidth: 1,
          padding: 12,
          cornerRadius: 8
        }
      },
      cutout: '80%',
      layout: {
        padding: 10
      }
    }
  });
}

window.addEventListener('themeChanged', () => {
  if (document.getElementById('module-expenses')?.classList.contains('active')) {
    renderExpenses();
  }
});
