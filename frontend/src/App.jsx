import { useEffect, useState } from 'react';
import './App.css';
import Auth from './Auth.jsx';

const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const categoryColors = {
  Housing: '#7c5cff',
  Food: '#0ea5e9',
  Shopping: '#f59e0b',
  Transport: '#10b981',
  Entertainment: '#ef4444',
  Salary: '#10b981',
  Loan: '#75baff',
  Insurance: '#b69cff',
};

const transactionCategories = [
  'Food',
  'Housing',
  'Shopping',
  'Transport',
  'Education',
  'Salary',
  'Loan',
  'Insurance',
  'Entertainment',
  'Bills',
  'Transfer',
  'Other',
];

const paymentMethods = [
  'Cash',
  'Card',
  'Bank Transfer',
  'UPI',
];

function getCurrentMonthKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

function createEmptyLoanForm() {
  const date = new Date();
  const dueDate = new Date(date);
  dueDate.setDate(dueDate.getDate() + 30);

  return {
    direction: 'borrowed',
    counterpartyName: '',
    amount: '',
    date: formatDateKey(date),
    dueDate: formatDateKey(dueDate),
    interestRate: '',
    note: '',
  };
}

function createEmptyTransactionForm() {
  return {
    title: '',
    category: 'Food',
    amount: '',
    type: 'expense',
    date: new Date().toLocaleDateString('en-CA'),
    paymentMethod: 'Cash',
    note: '',
    accountId: '',
    transferAccountId: '',
  };
}

function createEmptyAccountForm() {
  return {
    name: '',
    type: 'bank',
    balance: '',
    creditLimit: '',
    targetBalance: '',
    usageLimit: '',
  };
}

function parseDate(value) {
  if (!value) return new Date(NaN);

  const dateText = String(value).slice(0, 10);

  if (/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    return new Date(`${dateText}T00:00:00`);
  }

  return new Date(value);
}

async function readApiResponse(response) {
  const responseText = await response.text();
  let data;

  try {
    data = responseText ? JSON.parse(responseText) : null;
  } catch {
    throw new Error(
      `The API returned a non-JSON response (HTTP ${response.status}). Check that the frontend is connected to the Express API server.`
    );
  }

  if (!response.ok) {
    throw new Error(
      data?.message || `The API request failed (HTTP ${response.status}).`
    );
  }

  if (data === null) {
    throw new Error(
      `The API returned an empty response (HTTP ${response.status}).`
    );
  }

  return data;
}

function formatMoney(amount) {
  return Number(amount || 0).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  });
}

function toCents(amount) {
  return Math.round((Number(amount || 0) + Number.EPSILON) * 100);
}

function sumMoney(items) {
  return (
    items.reduce((total, item) => total + toCents(item.amount), 0) / 100
  );
}

function calculateAccountOverview(transactions, loans, accounts) {
  const accountTotals = accounts.reduce(
    (totals, account) => {
      const balance = toCents(account.balance);
      if (account.type === 'bank') totals.bank += balance;
      if (account.type === 'cash' || account.type === 'wallet') {
        totals.cash += balance;
      }
      if (account.type === 'savings') totals.savings += balance;
      if (account.type === 'other') totals.other += balance;
      if (account.type === 'credit_card') {
        totals.creditCardOutstanding += balance;
        totals.availableCredit += Math.max(
          0,
          toCents(account.creditLimit) - balance
        );
      }
      return totals;
    },
    {
      bank: 0,
      cash: 0,
      savings: 0,
      other: 0,
      creditCardOutstanding: 0,
      availableCredit: 0,
    }
  );
  const unassignedTransactionNet = transactions.reduce((total, transaction) => {
    if (transaction.accountId || transaction.type === 'transfer') return total;
    const amount = toCents(transaction.amount);
    return total + (transaction.type === 'income' ? amount : -amount);
  }, 0);
  const unlinkedTransactionCount = transactions.filter(
    (transaction) =>
      !transaction.accountId && transaction.type !== 'transfer'
  ).length;

  const loanCashFlow = loans.reduce((total, loan) => {
    const principal = toCents(loan.amount);
    const repaid = Math.min(
      principal,
      (loan.repayments || []).reduce(
        (sum, repayment) => sum + toCents(repayment.amount),
        0
      )
    );

    return (
      total +
      (loan.direction === 'borrowed'
        ? principal - repaid
        : -principal + repaid)
    );
  }, 0);

  const totalAccountBalances =
    accountTotals.bank +
    accountTotals.cash +
    accountTotals.savings +
    accountTotals.other;
  const totalOwnedBalance = totalAccountBalances + unassignedTransactionNet;
  const totalOwedByUser = loans
    .map(getLoanSummary)
    .filter((loan) => loan.direction === 'borrowed')
    .reduce((total, loan) => total + toCents(loan.outstanding), 0);
  const totalOwedToUser = loans
    .map(getLoanSummary)
    .filter((loan) => loan.direction === 'lent')
    .reduce((total, loan) => total + toCents(loan.outstanding), 0);

  return {
    totalBankBalance: accountTotals.bank / 100,
    totalCashAvailable: accountTotals.cash / 100,
    totalSavings: accountTotals.savings / 100,
    totalCreditCardOutstanding:
      accountTotals.creditCardOutstanding / 100,
    totalAvailableCredit: accountTotals.availableCredit / 100,
    totalAccountBalances: totalAccountBalances / 100,
    unlinkedTransactionNet: unassignedTransactionNet / 100,
    unlinkedTransactionCount,
    totalOwnedBalance: totalOwnedBalance / 100,
    availableBalance: (totalOwnedBalance + loanCashFlow) / 100,
    netWorth:
      (totalOwnedBalance +
        loanCashFlow -
        accountTotals.creditCardOutstanding -
        totalOwedByUser +
        totalOwedToUser) /
      100,
  };
}

function getLoanSummary(loan) {
  const totalRepaidCents = (loan.repayments || []).reduce(
    (total, repayment) => total + toCents(repayment.amount),
    0
  );
  const principalCents = toCents(loan.amount);
  const outstandingCents = Math.max(0, principalCents - totalRepaidCents);

  return {
    ...loan,
    totalRepaid: totalRepaidCents / 100,
    outstanding: outstandingCents / 100,
    status:
      outstandingCents === 0
        ? 'paid'
        : totalRepaidCents > 0
          ? 'partial'
          : 'pending',
  };
}

function getBudgetStatus(budget) {
  if (budget.spent > budget.limit) {
    return {
      tone: 'exceeded',
      message: `Exceeded by ₹${formatMoney(
        budget.spent - budget.limit
      )}`,
    };
  }

  if (budget.percentage >= 100) {
    return { tone: 'reached', message: 'Monthly limit reached' };
  }

  if (budget.percentage >= 90) {
    return {
      tone: 'alert',
      message: `${Math.round(budget.percentage)}% used — near your limit`,
    };
  }

  if (budget.percentage >= 70) {
    return {
      tone: 'info',
      message: `${Math.round(budget.percentage)}% used — keep an eye on spending`,
    };
  }

  return {
    tone: 'normal',
    message: `${Math.round(budget.percentage)}% used — within budget`,
  };
}

function getAccountTypeLabel(type) {
  const labels = {
    bank: 'Bank account',
    cash: 'Cash',
    wallet: 'Wallet',
    credit_card: 'Credit card',
    savings: 'Savings',
    other: 'Other',
  };
  return labels[type] || 'Account';
}

function getBalanceTone(percentage) {
  if (percentage >= 100) return 'red';
  if (percentage >= 80) return 'yellow';
  return 'green';
}

function getTargetTone(percentage) {
  if (percentage >= 100) return 'green';
  if (percentage >= 80) return 'yellow';
  return 'green';
}

function getDueDateLabel(value) {
  const dueDate = parseDate(value);
  if (Number.isNaN(dueDate.getTime())) return 'Due date unavailable';

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  dueDate.setHours(0, 0, 0, 0);
  const dayDifference = Math.round(
    (dueDate.getTime() - today.getTime()) / 86400000
  );

  if (dayDifference < 0) {
    const days = Math.abs(dayDifference);
    return `Overdue by ${days} day${days === 1 ? '' : 's'}`;
  }
  if (dayDifference === 0) return 'Due today';
  if (dayDifference === 1) return 'Due tomorrow';
  return `Due in ${dayDifference} days`;
}

function App() {
  const [token, setToken] = useState(
    () => sessionStorage.getItem('finoraToken')
  );

  const [user, setUser] = useState(() => {
    try {
      const savedUser = sessionStorage.getItem('finoraUser');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [authChecking, setAuthChecking] = useState(true);

  const [month, setMonth] = useState(getCurrentMonthKey);
  const [activePage, setActivePage] = useState('Dashboard');
  const [transactions, setTransactions] = useState([]);
  const [transactionsLoaded, setTransactionsLoaded] = useState(false);
  const [loans, setLoans] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [overallBalanceTarget, setOverallBalanceTarget] = useState(0);
  const [budgetRecords, setBudgetRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingLoans, setLoadingLoans] = useState(false);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [loansLoaded, setLoansLoaded] = useState(false);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loanLoadError, setLoanLoadError] = useState('');
  const [accountLoadError, setAccountLoadError] = useState('');
  const [budgetLoadError, setBudgetLoadError] = useState('');
  const [loadingBudgets, setLoadingBudgets] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transactionFeedback, setTransactionFeedback] = useState({
    type: '',
    message: '',
  });
  const [editingTransactionId, setEditingTransactionId] = useState(null);
  const [transactionForm, setTransactionForm] = useState(
    createEmptyTransactionForm
  );
  const [budgetCategory, setBudgetCategory] = useState('Food');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetFeedback, setBudgetFeedback] = useState('');
  const [budgetFeedbackType, setBudgetFeedbackType] = useState('success');
  const [loanFeedback, setLoanFeedback] = useState({
    type: '',
    message: '',
  });
  const [loanForm, setLoanForm] = useState(createEmptyLoanForm);
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [savingLoan, setSavingLoan] = useState(false);
  const [repaymentLoanId, setRepaymentLoanId] = useState(null);
  const [repaymentForm, setRepaymentForm] = useState({
    amount: '',
    date: formatDateKey(new Date()),
    note: '',
  });
  const [savingRepayment, setSavingRepayment] = useState(false);
  const [deletingBudgetId, setDeletingBudgetId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState('newest');

  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [accountForm, setAccountForm] = useState(createEmptyAccountForm);
  const [editingAccountId, setEditingAccountId] = useState(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState({
    type: '',
    message: '',
  });
  const [savingOverallTarget, setSavingOverallTarget] = useState(false);
  const [overallTargetFeedback, setOverallTargetFeedback] = useState('');
  const [selectedAccountActivityId, setSelectedAccountActivityId] =
    useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Profile states
  const [profileData, setProfileData] = useState({
    name: '',
    email: '',
    currency: 'INR',
    monthlyIncome: 0,
  });

  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState(false);

  // Verify saved login session
  useEffect(() => {
    let cancelled = false;

    async function verifySession() {
      if (!token) {
        setUser(null);
        setAuthChecking(false);
        return;
      }

      setAuthChecking(true);

      try {
        const response = await fetch(`${API_URL}/profile`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const data = await readApiResponse(response);

        if (!cancelled) {
          if (!data.user) {
            throw new Error('The profile API did not return a user.');
          }

          setUser(data.user);

          sessionStorage.setItem(
            'finoraUser',
            JSON.stringify(data.user)
          );
        }
      } catch {
        if (!cancelled) {
          sessionStorage.removeItem('finoraToken');
          sessionStorage.removeItem('finoraUser');

          setToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setAuthChecking(false);
        }
      }
    }

    verifySession();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Handle successful login or registration
  function handleAuthSuccess(userData, authToken) {
    sessionStorage.setItem('finoraToken', authToken);
    sessionStorage.setItem(
      'finoraUser',
      JSON.stringify(userData)
    );

    setUser(userData);
    setToken(authToken);
  }

  // Logout
  function handleLogout() {
    sessionStorage.removeItem('finoraToken');
    sessionStorage.removeItem('finoraUser');

    setToken(null);
    setUser(null);
    setTransactions([]);
    setTransactionsLoaded(false);
    setLoans([]);
    setAccounts([]);
    setOverallBalanceTarget(0);
    setLoansLoaded(false);
    setAccountsLoaded(false);
    setBudgetRecords([]);
    setActivePage('Dashboard');
    setLoadError('');
    setLoanLoadError('');
    setAccountLoadError('');
    setBudgetLoadError('');
  }

  // Open profile
  function openProfile() {
    setProfileData({
      name: user.name || '',
      email: user.email || '',
      currency: user.currency || 'INR',
      monthlyIncome: user.monthlyIncome ?? 0,
    });

    setProfileMessage('');
    setProfileError(false);
    setActivePage('Profile');
  }

  // Update profile
  async function handleProfileUpdate(event) {
    event.preventDefault();

    setProfileSaving(true);
    setProfileMessage('');
    setProfileError(false);

    try {
      const response = await fetch(`${API_URL}/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: profileData.name,
          currency: profileData.currency,
          monthlyIncome: Number(profileData.monthlyIncome),
        }),
      });

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);

      setUser(data.user);

      sessionStorage.setItem(
        'finoraUser',
        JSON.stringify(data.user)
      );

      setProfileData({
        name: data.user.name,
        email: data.user.email,
        currency: data.user.currency,
        monthlyIncome: data.user.monthlyIncome,
      });

      setProfileMessage('Profile updated successfully! 💚');
    } catch (error) {
      setProfileError(true);
      setProfileMessage(error.message);
    } finally {
      setProfileSaving(false);
    }
  }

  // Load transactions
  useEffect(() => {
    let cancelled = false;

    async function loadTransactions() {
      if (authChecking || !token || !user) {
        return;
      }

      setLoading(true);
      setLoadError('');

      try {
        const response = await fetch(`${API_URL}/transactions`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.status === 401) {
          handleLogout();
          throw new Error('Session expired. Please log in again.');
        }

        const data = await readApiResponse(response);
        const transactionList = Array.isArray(data)
          ? data
          : data?.transactions;

        if (!Array.isArray(transactionList)) {
          throw new Error(
            'The transactions API response must be an array or contain a transactions array.'
          );
        }

        if (!cancelled) {
          setTransactions(transactionList);
          setTransactionsLoaded(true);
        }
      } catch (error) {
        if (!cancelled) {
          setTransactionsLoaded(false);
          setLoadError(
            error.message ||
              'Could not connect to the backend server.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadTransactions();

    return () => {
      cancelled = true;
    };
  }, [refreshKey, token, user, authChecking]);

  useEffect(() => {
    let cancelled = false;

    async function loadLoans() {
      if (authChecking || !token || !user) return;

      setLoadingLoans(true);
      setLoanLoadError('');

      try {
        const response = await fetch(`${API_URL}/loans`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.status === 401) {
          handleLogout();
          throw new Error('Session expired. Please log in again.');
        }

        const data = await readApiResponse(response);
        if (!Array.isArray(data.loans)) {
          throw new Error(
            'The loans API response did not contain a loans array.'
          );
        }

        if (!cancelled) {
          setLoans(data.loans);
          setLoansLoaded(true);
        }
      } catch (error) {
        if (!cancelled) {
          setLoansLoaded(false);
          setLoanLoadError(
            error.message || 'Could not load loans from the server.'
          );
        }
      } finally {
        if (!cancelled) setLoadingLoans(false);
      }
    }

    loadLoans();

    return () => {
      cancelled = true;
    };
  }, [refreshKey, token, user, authChecking]);

  useEffect(() => {
    let cancelled = false;

    async function loadAccounts() {
      if (authChecking || !token || !user) return;

      setLoadingAccounts(true);
      setAccountLoadError('');

      try {
        const response = await fetch(`${API_URL}/accounts`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (response.status === 401) {
          handleLogout();
          throw new Error('Session expired. Please log in again.');
        }

        const data = await readApiResponse(response);
        if (!Array.isArray(data.accounts)) {
          throw new Error(
            'The accounts API response did not contain an accounts array.'
          );
        }

        if (!cancelled) {
          setAccounts(data.accounts);
          setOverallBalanceTarget(Number(data.overallBalanceTarget || 0));
          setAccountsLoaded(true);
        }
      } catch (error) {
        if (!cancelled) {
          setAccountsLoaded(false);
          setAccountLoadError(
            error.message || 'Could not load accounts from the server.'
          );
        }
      } finally {
        if (!cancelled) setLoadingAccounts(false);
      }
    }

    loadAccounts();

    return () => {
      cancelled = true;
    };
  }, [refreshKey, token, user, authChecking]);

  useEffect(() => {
    let cancelled = false;

    async function loadBudgets() {
      if (authChecking || !token || !user) return;

      setLoadingBudgets(true);
      setBudgetLoadError('');

      try {
        const response = await fetch(
          `${API_URL}/budgets?month=${encodeURIComponent(month)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (response.status === 401) {
          handleLogout();
          throw new Error('Session expired. Please log in again.');
        }

        const data = await readApiResponse(response);

        if (!Array.isArray(data.budgets)) {
          throw new Error(
            'The budgets API response did not contain a budgets array.'
          );
        }

        if (!cancelled) {
          setBudgetRecords(data.budgets);
        }
      } catch (error) {
        if (!cancelled) {
          setBudgetLoadError(
            error.message || 'Could not load budgets from the server.'
          );
        }
      } finally {
        if (!cancelled) setLoadingBudgets(false);
      }
    }

    loadBudgets();

    return () => {
      cancelled = true;
    };
  }, [month, refreshKey, token, user, authChecking]);

  const [selectedYearText, selectedMonthText] = month.split('-');
  const selectedMonthIndex = Number(selectedMonthText) - 1;
  const selectedYearNumber = Number(selectedYearText);
  const monthLabel = new Date(
    selectedYearNumber,
    selectedMonthIndex,
    1
  ).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const recentMonthOptions = Array.from({ length: 12 }, (_, index) => {
    const optionDate = new Date();
    optionDate.setDate(1);
    optionDate.setMonth(optionDate.getMonth() - index);

    return `${optionDate.getFullYear()}-${String(
      optionDate.getMonth() + 1
    ).padStart(2, '0')}`;
  });

  const monthOptions = [
    ...new Set([
      ...recentMonthOptions,
      ...transactions
        .map((transaction) => String(transaction.date || '').slice(0, 7))
        .filter((value) => /^\d{4}-\d{2}$/.test(value)),
    ]),
  ].sort((first, second) => second.localeCompare(first));

  const filteredTransactions = transactions.filter((transaction) => {
    return String(transaction.date || '').slice(0, 7) === month;
  });

  const transactionHistory = transactions
    .filter((transaction) => {
      const query = searchTerm.trim().toLowerCase();
      const searchableText = `${transaction.title || ''} ${
        transaction.note || ''
      }`.toLowerCase();
      const date = String(transaction.date || '').slice(0, 10);

      return (
        (!query || searchableText.includes(query)) &&
        (typeFilter === 'all' || transaction.type === typeFilter) &&
        (categoryFilter === 'all' ||
          transaction.category === categoryFilter) &&
        (!dateFrom || date >= dateFrom) &&
        (!dateTo || date <= dateTo)
      );
    })
    .sort((first, second) => {
      if (sortOrder === 'highest') {
        return Number(second.amount) - Number(first.amount);
      }
      if (sortOrder === 'lowest') {
        return Number(first.amount) - Number(second.amount);
      }

      const difference =
        new Date(first.date).getTime() - new Date(second.date).getTime();

      return sortOrder === 'oldest' ? difference : -difference;
    });

  const income = filteredTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

  const expenses = filteredTransactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

  const totalIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

  const totalExpenses = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

  const totalBalance = totalIncome - totalExpenses;
  const accountOverview = calculateAccountOverview(
    transactions,
    loans,
    accounts
  );
  const availableBalance = accountOverview.availableBalance;

  const categoryTotals = Object.values(
    filteredTransactions
      .filter((t) => t.type === 'expense')
      .reduce((totals, transaction) => {
        const name = transaction.category || 'Other';

        if (!totals[name]) {
          totals[name] = {
            name,
            amountCents: 0,
            color: categoryColors[name] || '#f472b6',
          };
        }

        totals[name].amountCents += toCents(transaction.amount);

        return totals;
      }, {})
  ).map(({ amountCents, ...category }) => ({
    ...category,
    amount: amountCents / 100,
  }));

  const totalCategorySpending = categoryTotals.reduce(
    (sum, category) => sum + toCents(category.amount),
    0
  ) / 100;

  let currentPercentage = 0;

  const donutStops = categoryTotals.map((category) => {
    const start = currentPercentage;

    currentPercentage +=
      totalCategorySpending > 0
        ? (category.amount / totalCategorySpending) * 100
        : 0;

    return `${category.color} ${start}% ${currentPercentage}%`;
  });

  const donutBackground =
    totalCategorySpending > 0
      ? `conic-gradient(${donutStops.join(', ')})`
      : '#e5e7eb';

  const budgets = budgetRecords.map((budget) => {
    const limit = Number(budget.amount ?? budget.limit ?? 0);
    const spent = filteredTransactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          (t.category || '').toLowerCase() ===
            budget.category.toLowerCase()
      )
      .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

    const percentage =
      limit > 0 ? (spent / limit) * 100 : 0;

    return {
      ...budget,
      limit,
      spent,
      percentage,
      exceeded: spent > limit,
      color: categoryColors[budget.category] || '#f472b6',
    };
  });

  const remainingMonthlyBudget = budgets.reduce(
    (sum, budget) => sum + toCents(budget.limit) - toCents(budget.spent),
    0
  ) / 100;
  const loanSummaries = loans.map(getLoanSummary);
  const owedByUser = loanSummaries
    .filter((loan) => loan.direction === 'borrowed')
    .reduce((sum, loan) => sum + toCents(loan.outstanding), 0) / 100;
  const owedToUser = loanSummaries
    .filter((loan) => loan.direction === 'lent')
    .reduce((sum, loan) => sum + toCents(loan.outstanding), 0) / 100;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcomingLimit = new Date(today);
  upcomingLimit.setDate(upcomingLimit.getDate() + 30);
  const upcomingRepayments = loanSummaries
    .filter((loan) => {
      if (loan.outstanding <= 0) return false;
      const dueDate = parseDate(loan.dueDate);
      return (
        !Number.isNaN(dueDate.getTime()) &&
        dueDate <= upcomingLimit
      );
    })
    .sort(
      (first, second) =>
        parseDate(first.dueDate).getTime() -
        parseDate(second.dueDate).getTime()
    )
    .slice(0, 5);
  const transactionDataReady =
    transactionsLoaded && !loading && !loadError;
  const loansDataReady =
    !loadingLoans && loansLoaded && !loanLoadError;
  const accountsDataReady =
    !loadingAccounts && accountsLoaded && !accountLoadError;
  const availableBalanceReady =
    transactionDataReady && loansDataReady && accountsDataReady;
  const budgetSummaryReady =
    transactionDataReady && !loadingBudgets && !budgetLoadError;
  const liveDataError = Boolean(
    loadError || loanLoadError || accountLoadError || budgetLoadError
  );
  const liveDataSyncing =
    loading || loadingLoans || loadingAccounts || loadingBudgets;
  const liveDataReady =
    transactionsLoaded && loansLoaded && accountsLoaded && !liveDataError;
  const liveDataStatus = liveDataError
    ? 'DATA ISSUE'
    : liveDataReady && !liveDataSyncing
      ? 'LIVE DATA'
      : 'SYNCING';

  // Six-month income and expense report
  const monthlyReport = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(
      selectedYearNumber,
      selectedMonthIndex - (5 - index),
      1
    );

    const monthlyTransactions = transactions.filter((transaction) => {
      const transactionDate = parseDate(transaction.date);

      return (
        !Number.isNaN(transactionDate.getTime()) &&
        transactionDate.getMonth() === date.getMonth() &&
        transactionDate.getFullYear() === date.getFullYear()
      );
    });

    const monthlyIncome = monthlyTransactions
      .filter((t) => t.type === 'income')
      .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

    const monthlyExpenses = monthlyTransactions
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + toCents(t.amount), 0) / 100;

    return {
      label: date.toLocaleString('en-IN', {
        month: 'short',
      }),
      year: date.getFullYear(),
      income: monthlyIncome,
      expenses: monthlyExpenses,
    };
  });

  const chartMaximum = Math.max(
    1,
    ...monthlyReport.flatMap((item) => [
      item.income,
      item.expenses,
    ])
  );

  const chartHeight = 150;

  function openTransactionForm() {
    setEditingTransactionId(null);
    setTransactionForm(createEmptyTransactionForm());
    setTransactionFeedback({ type: '', message: '' });
    setShowTransactionForm(true);
  }

  function handleEditTransaction(transaction) {
    setEditingTransactionId(transaction._id);
    setTransactionForm({
      title: transaction.title || '',
      category: transaction.category || 'Other',
      amount: String(transaction.amount ?? ''),
      type: transaction.type || 'expense',
      date: String(transaction.date || '').slice(0, 10),
      paymentMethod: paymentMethods.includes(transaction.paymentMethod)
        ? transaction.paymentMethod
        : 'Cash',
      note: transaction.note || '',
      accountId: transaction.accountId || '',
      transferAccountId: transaction.transferAccountId || '',
    });
    setTransactionFeedback({ type: '', message: '' });
    setShowTransactionForm(true);
    setActivePage('Transactions');
  }

  function cancelTransactionForm() {
    setEditingTransactionId(null);
    setTransactionForm(createEmptyTransactionForm());
    setTransactionFeedback({ type: '', message: '' });
    setShowTransactionForm(false);
  }

  function applyAccountUpdates(updates) {
    if (!Array.isArray(updates) || updates.length === 0) return;
    const updatedById = new Map(
      updates.map((account) => [String(account._id), account])
    );
    setAccounts((previous) =>
      previous.map(
        (account) => updatedById.get(String(account._id)) || account
      )
    );
  }

  function openAccountForm(account) {
    setEditingAccountId(account?._id || null);
    setAccountForm(
      account
        ? {
            name: account.name || '',
            type: account.type,
            balance: String(account.balance ?? ''),
            creditLimit: String(account.creditLimit ?? ''),
            targetBalance: String(account.targetBalance ?? ''),
            usageLimit: String(account.usageLimit ?? ''),
          }
        : createEmptyAccountForm()
    );
    setAccountFeedback({ type: '', message: '' });
    setShowAccountForm(true);
  }

  function closeAccountForm() {
    setEditingAccountId(null);
    setAccountForm(createEmptyAccountForm());
    setAccountFeedback({ type: '', message: '' });
    setShowAccountForm(false);
  }

  async function handleSaveAccount(event) {
    event.preventDefault();
    setAccountFeedback({ type: '', message: '' });

    const balance = Number(accountForm.balance || 0);
    const creditLimit = Number(accountForm.creditLimit || 0);
    const targetBalance =
      accountForm.targetBalance === ''
        ? null
        : Number(accountForm.targetBalance);
    const usageLimit =
      accountForm.usageLimit === ''
        ? null
        : Number(accountForm.usageLimit);

    if (
      !accountForm.name.trim() ||
      accountForm.name.trim().length > 80 ||
      !Number.isFinite(balance) ||
      balance < 0 ||
      !['bank', 'cash', 'wallet', 'credit_card', 'savings', 'other'].includes(
        accountForm.type
      ) ||
      (accountForm.type === 'credit_card' &&
        (!Number.isFinite(creditLimit) ||
          creditLimit <= 0 ||
          balance > creditLimit)) ||
      (targetBalance !== null &&
        (!Number.isFinite(targetBalance) || targetBalance <= 0)) ||
      (usageLimit !== null &&
        (!Number.isFinite(usageLimit) || usageLimit <= 0))
    ) {
      setAccountFeedback({
        type: 'error',
        message:
          'Check the account name, balance, and any target or limit values. Credit-card balance cannot exceed its limit.',
      });
      return;
    }

    setSavingAccount(true);
    try {
      const isEditing = Boolean(editingAccountId);
      const response = await fetch(
        isEditing
          ? `${API_URL}/accounts/${editingAccountId}`
          : `${API_URL}/accounts`,
        {
          method: isEditing ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: accountForm.name.trim(),
            type: accountForm.type,
            balance,
            ...(accountForm.type === 'credit_card'
              ? { creditLimit }
              : {}),
            targetBalance,
            usageLimit,
          }),
        }
      );

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      if (!data.account?._id) {
        throw new Error('The accounts API did not return a saved account.');
      }

      setAccounts((previous) =>
        isEditing
          ? previous.map((account) =>
              account._id === editingAccountId ? data.account : account
            )
          : [...previous, data.account]
      );
      setRefreshKey((key) => key + 1);
      closeAccountForm();
      setAccountFeedback({
        type: 'success',
        message: data.message || 'Account saved successfully.',
      });
    } catch (error) {
      setAccountFeedback({
        type: 'error',
        message: error.message || 'Could not save this account.',
      });
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleArchiveAccount(account) {
    if (
      !window.confirm(
        `Hide "${account.name}" from active accounts? Its current balance and transaction history will remain in your totals.`
      )
    ) {
      return;
    }

    setAccountFeedback({ type: '', message: '' });
    try {
      const response = await fetch(`${API_URL}/accounts/${account._id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      setAccounts((previous) =>
        previous.map((item) =>
          item._id === account._id ? { ...item, isArchived: true } : item
        )
      );
      if (selectedAccountActivityId === account._id) {
        setSelectedAccountActivityId(null);
      }
      setRefreshKey((key) => key + 1);
      setAccountFeedback({
        type: 'success',
        message: data.message || 'Account archived.',
      });
    } catch (error) {
      setAccountFeedback({
        type: 'error',
        message: error.message || 'Could not archive this account.',
      });
    }
  }

  async function handleOverallTargetSubmit(event) {
    event.preventDefault();
    setOverallTargetFeedback('');
    const target = Number(overallBalanceTarget);
    if (!Number.isFinite(target) || target < 0) {
      setOverallTargetFeedback('Enter a non-negative target amount.');
      return;
    }

    setSavingOverallTarget(true);
    try {
      const response = await fetch(`${API_URL}/accounts/overview-target`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target }),
      });
      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      setOverallBalanceTarget(Number(data.overallBalanceTarget || 0));
      setOverallTargetFeedback(data.message || 'Target updated.');
    } catch (error) {
      setOverallTargetFeedback(
        error.message || 'Could not update your overall target.'
      );
    } finally {
      setSavingOverallTarget(false);
    }
  }

  async function handleAddTransaction(event) {
    event.preventDefault();
    setTransactionFeedback({ type: '', message: '' });

    const payload = {
      title: transactionForm.title.trim(),
      category: transactionForm.category.trim(),
      amount: Number(transactionForm.amount),
      type: transactionForm.type,
      date: transactionForm.date,
      paymentMethod: transactionForm.paymentMethod,
      note: transactionForm.note.trim(),
      ...(transactionForm.accountId
        ? { accountId: transactionForm.accountId }
        : {}),
      ...(transactionForm.type === 'transfer'
        ? { transferAccountId: transactionForm.transferAccountId }
        : {}),
    };

    if (
      !payload.title ||
      payload.title.length > 120 ||
      !payload.category ||
      payload.category.length > 50 ||
      !Number.isFinite(payload.amount) ||
      payload.amount <= 0 ||
      !['income', 'expense', 'transfer'].includes(payload.type) ||
      !payload.date ||
      !paymentMethods.includes(payload.paymentMethod) ||
      payload.note.length > 1000 ||
      (payload.type === 'transfer' &&
        (!payload.accountId ||
          !payload.transferAccountId ||
          payload.accountId === payload.transferAccountId))
    ) {
      setTransactionFeedback({
        type: 'error',
        message:
          'Enter a title, valid positive amount, category, type, date, and payment method. Notes may be up to 1000 characters.',
      });
      return;
    }

    if (
      !editingTransactionId &&
      ['income', 'expense'].includes(payload.type) &&
      accounts.some((account) => !account.isArchived) &&
      !payload.accountId
    ) {
      setTransactionFeedback({
        type: 'error',
        message:
          'Select the account whose balance should update before saving this transaction.',
      });
      return;
    }

    if (
      payload.type === 'expense' &&
      !editingTransactionId &&
      payload.accountId
    ) {
      const selectedAccount = accounts.find(
        (account) => account._id === payload.accountId && !account.isArchived
      );
      if (!selectedAccount) {
        setTransactionFeedback({
          type: 'error',
          message: 'Select an active account or choose no linked account.',
        });
        return;
      }

      const accountAvailable =
        selectedAccount.type === 'credit_card'
          ? Number(selectedAccount.creditLimit || 0) -
            Number(selectedAccount.balance || 0)
          : Number(selectedAccount.balance || 0);
      if (payload.amount > accountAvailable) {
        setTransactionFeedback({
          type: 'error',
          message:
            selectedAccount.type === 'credit_card'
              ? `Insufficient available credit. ${selectedAccount.name} has ₹${formatMoney(
                  Math.max(0, accountAvailable)
                )} available.`
              : `Insufficient balance in ${selectedAccount.name}. Available: ₹${formatMoney(
                  Math.max(0, accountAvailable)
                )}.`,
        });
        return;
      }
    }

    if (
      payload.type === 'transfer' &&
      !editingTransactionId &&
      payload.accountId
    ) {
      const sourceAccount = accounts.find(
        (account) => account._id === payload.accountId && !account.isArchived
      );
      if (
        sourceAccount &&
        (sourceAccount.type === 'credit_card' ||
          payload.amount > Number(sourceAccount.balance || 0))
      ) {
        setTransactionFeedback({
          type: 'error',
          message:
            sourceAccount.type === 'credit_card'
              ? 'A credit card cannot be used as the source of a transfer.'
              : `Insufficient balance in ${sourceAccount.name}. Available: ₹${formatMoney(
                  Number(sourceAccount.balance || 0)
                )}.`,
        });
        return;
      }
    }

    if (payload.type === 'expense' && !payload.accountId) {
      if (!availableBalanceReady) {
        setTransactionFeedback({
          type: 'error',
          message:
            'Unable to verify your available balance. Retry loading your financial data before recording an expense.',
        });
        return;
      }

      const transactionsWithoutEdited = editingTransactionId
        ? transactions.filter(
            (transaction) => transaction._id !== editingTransactionId
          )
        : transactions;
      const balanceBeforeExpense = calculateAccountOverview(
        transactionsWithoutEdited,
        loans,
        accounts
      ).availableBalance;

      if (toCents(payload.amount) > toCents(balanceBeforeExpense)) {
        setTransactionFeedback({
          type: 'error',
          message: `Insufficient balance. You only have ₹${formatMoney(
            Math.max(0, balanceBeforeExpense)
          )} available.`,
        });
        return;
      }
    }

    setSaving(true);

    try {
      const isEditing = Boolean(editingTransactionId);
      const response = await fetch(
        isEditing
          ? `${API_URL}/transactions/${editingTransactionId}`
          : `${API_URL}/transactions`,
        {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        }
      );

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      const savedTransaction = data.transaction || data;

      if (!savedTransaction?._id) {
        throw new Error(
          'The transaction API did not return a saved transaction.'
        );
      }

      const expectedAccountIds =
        payload.type === 'transfer'
          ? [payload.accountId, payload.transferAccountId]
          : payload.accountId
            ? [payload.accountId]
            : [];
      const returnedAccountIds = new Set(
        (Array.isArray(data.accountUpdates) ? data.accountUpdates : []).map(
          (account) => String(account._id)
        )
      );
      const transactionAccountIds = new Set(
        [savedTransaction.accountId, savedTransaction.transferAccountId]
          .filter(Boolean)
          .map(String)
      );
      const accountSyncConfirmed = expectedAccountIds.every(
        (accountId) =>
          returnedAccountIds.has(String(accountId)) &&
          transactionAccountIds.has(String(accountId))
      );

      setTransactions((previous) =>
        isEditing
          ? previous.map((transaction) =>
              transaction._id === editingTransactionId
                ? savedTransaction
                : transaction
            )
          : [savedTransaction, ...previous]
      );
      applyAccountUpdates(data.accountUpdates);
      setRefreshKey((key) => key + 1);
      setEditingTransactionId(null);
      setTransactionForm(createEmptyTransactionForm());
      setShowTransactionForm(false);
      setTransactionFeedback({
        type: accountSyncConfirmed ? 'success' : 'error',
        message: accountSyncConfirmed
          ? isEditing
            ? 'Transaction and account balance updated successfully.'
            : 'Transaction saved and account balance updated.'
          : expectedAccountIds.length
            ? 'Transaction was saved, but the server did not confirm its account balance update. Refresh the page; if this persists, restart the backend before retrying.'
            : isEditing
              ? 'Transaction updated successfully.'
              : 'Transaction saved successfully.',
      });
    } catch (error) {
      setTransactionFeedback({
        type: 'error',
        message: error.message || 'Could not save the transaction.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTransaction(transaction) {
    if (
      !window.confirm(
        `Delete "${transaction.title}"? This cannot be undone.`
      )
    ) {
      return;
    }

    setTransactionFeedback({ type: '', message: '' });

    try {
      const response = await fetch(
        `${API_URL}/transactions/${transaction._id}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      applyAccountUpdates(data.accountUpdates);
      setTransactions((previous) =>
        previous.filter((item) => item._id !== transaction._id)
      );
      setRefreshKey((key) => key + 1);
      setTransactionFeedback({
        type: 'success',
        message: data.message || 'Transaction deleted successfully.',
      });
    } catch (error) {
      setTransactionFeedback({
        type: 'error',
        message: error.message || 'Could not delete the transaction.',
      });
    }
  }

  async function handleBudgetSubmit(event) {
    event.preventDefault();
    setBudgetFeedback('');
    setBudgetFeedbackType('success');

    const amount = Number(budgetAmount);
    if (!Number.isFinite(amount) || amount < 1) {
      setBudgetFeedback('Enter a budget amount of at least ₹1.');
      return;
    }

    setSavingBudget(true);
    try {
      const response = await fetch(`${API_URL}/budgets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: budgetCategory,
          amount,
          month,
        }),
      });

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      setBudgetAmount('');
      setBudgetFeedback(
        data.message || 'Budget saved successfully.'
      );
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setBudgetFeedbackType('error');
      setBudgetFeedback(error.message || 'Could not save the budget.');
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleDeleteBudget(budget) {
    if (!window.confirm(`Delete the ${budget.category} budget for ${monthLabel}?`)) {
      return;
    }

    setDeletingBudgetId(budget._id);
    setBudgetFeedback('');
    setBudgetFeedbackType('success');

    try {
      const response = await fetch(
        `${API_URL}/budgets/${budget._id}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      setBudgetRecords((previous) =>
        previous.filter((item) => item._id !== budget._id)
      );
      setBudgetFeedback(data.message || 'Budget deleted successfully.');
    } catch (error) {
      setBudgetFeedbackType('error');
      setBudgetFeedback(error.message || 'Could not delete the budget.');
    } finally {
      setDeletingBudgetId(null);
    }
  }

  async function handleCreateLoan(event) {
    event.preventDefault();
    setLoanFeedback({ type: '', message: '' });

    const amount = Number(loanForm.amount);
    const interestRate =
      loanForm.interestRate === ''
        ? undefined
        : Number(loanForm.interestRate);

    if (
      !loanForm.counterpartyName.trim() ||
      loanForm.counterpartyName.trim().length > 100 ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !loanForm.date ||
      !loanForm.dueDate ||
      (interestRate !== undefined &&
        (!Number.isFinite(interestRate) ||
          interestRate < 0 ||
          interestRate > 100)) ||
      loanForm.note.length > 1000
    ) {
      setLoanFeedback({
        type: 'error',
        message:
          'Enter a name, positive amount, valid dates, and an interest rate from 0 to 100 if provided.',
      });
      return;
    }

    if (loanForm.direction === 'lent') {
      if (!availableBalanceReady) {
        setLoanFeedback({
          type: 'error',
          message:
            'Unable to verify your available balance. Retry loading your financial data before recording a loan.',
        });
        return;
      }

      if (toCents(amount) > toCents(availableBalance)) {
        setLoanFeedback({
          type: 'error',
          message: `Insufficient balance. You only have ₹${formatMoney(
            Math.max(0, availableBalance)
          )} available.`,
        });
        return;
      }
    }

    setSavingLoan(true);
    try {
      const response = await fetch(`${API_URL}/loans`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...loanForm,
          amount,
          ...(interestRate === undefined ? {} : { interestRate }),
        }),
      });

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      if (!data.loan?._id) {
        throw new Error('The loans API did not return a saved loan.');
      }

      setLoans((previous) => [data.loan, ...previous]);
      setRefreshKey((key) => key + 1);
      setLoanForm(createEmptyLoanForm());
      setShowLoanForm(false);
      setLoanFeedback({
        type: 'success',
        message: 'Loan saved successfully.',
      });
    } catch (error) {
      setLoanFeedback({
        type: 'error',
        message: error.message || 'Could not save the loan.',
      });
    } finally {
      setSavingLoan(false);
    }
  }

  async function handleRepaymentSubmit(event) {
    event.preventDefault();
    setLoanFeedback({ type: '', message: '' });

    const loan = loanSummaries.find(
      (item) => item._id === repaymentLoanId
    );
    const amount = Number(repaymentForm.amount);

    if (
      !loan ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !repaymentForm.date ||
      repaymentForm.note.length > 1000
    ) {
      setLoanFeedback({
        type: 'error',
        message: 'Enter a valid repayment amount and date.',
      });
      return;
    }

    if (toCents(amount) > toCents(loan.outstanding)) {
      setLoanFeedback({
        type: 'error',
        message: `Repayment cannot exceed the outstanding principal of ₹${formatMoney(
          loan.outstanding
        )}.`,
      });
      return;
    }

    if (loan.direction === 'borrowed') {
      if (!availableBalanceReady) {
        setLoanFeedback({
          type: 'error',
          message:
            'Unable to verify your available balance. Retry loading your financial data before recording a repayment.',
        });
        return;
      }

      if (toCents(amount) > toCents(availableBalance)) {
        setLoanFeedback({
          type: 'error',
          message: `Insufficient balance. You only have ₹${formatMoney(
            Math.max(0, availableBalance)
          )} available.`,
        });
        return;
      }
    }

    setSavingRepayment(true);
    try {
      const response = await fetch(
        `${API_URL}/loans/${loan._id}/repayments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(repaymentForm),
        }
      );

      if (response.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }

      const data = await readApiResponse(response);
      if (!data.loan?._id) {
        throw new Error(
          'The repayment API did not return the updated loan.'
        );
      }

      setLoans((previous) =>
        previous.map((item) =>
          item._id === data.loan._id ? data.loan : item
        )
      );
      setRefreshKey((key) => key + 1);
      setRepaymentLoanId(null);
      setRepaymentForm({
        amount: '',
        date: formatDateKey(new Date()),
        note: '',
      });
      setLoanFeedback({
        type: 'success',
        message: 'Repayment recorded successfully.',
      });
    } catch (error) {
      setLoanFeedback({
        type: 'error',
        message: error.message || 'Could not record the repayment.',
      });
    } finally {
      setSavingRepayment(false);
    }
  }

  function openReports() {
    setActivePage('Dashboard');
    window.setTimeout(() => {
      document.getElementById('reports')?.scrollIntoView({
        behavior: 'smooth',
      });
    }, 0);
  }

  function getTransactionAccountLabel(transaction) {
    if (transaction.type === 'transfer') {
      const source = accounts.find(
        (account) => account._id === transaction.accountId
      );
      const destination = accounts.find(
        (account) => account._id === transaction.transferAccountId
      );
      if (source && destination) {
        return `${source.name} → ${destination.name}`;
      }
      return 'Account transfer';
    }

    return accounts.find((account) => account._id === transaction.accountId)
      ?.name;
  }

  function renderTransactionForm() {
    const accountSelectionRequired =
      !editingTransactionId &&
      accounts.some((account) => !account.isArchived);

    return (
      <div className="transaction-form-wrapper">
        <form
          id="transaction-form"
          onSubmit={handleAddTransaction}
          className="transaction-form add-transaction-form"
        >
          <h3>
            <span className="add-icon">＋</span>
            {editingTransactionId ? 'Edit Transaction' : 'Add Transaction'}
          </h3>

          <label className="add-field">
            Title
            <input
              name="title"
              value={transactionForm.title}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  title: event.target.value,
                })
              }
              placeholder="Transaction name"
              maxLength={120}
              required
            />
          </label>

          <label className="add-field">
            Category
            <select
              name="category"
              value={transactionForm.category}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  category: event.target.value,
                })
              }
              required
            >
              {transactionCategories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </label>

          <label className="add-field">
            Amount (₹)
            <input
              name="amount"
              type="number"
              value={transactionForm.amount}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  amount: event.target.value,
                })
              }
              placeholder="0.00"
              min="0.01"
              step="0.01"
              required
            />
          </label>

          <label className="add-field">
            Type
            <select
              name="type"
              value={transactionForm.type}
              onChange={(event) => {
                const type = event.target.value;
                setTransactionForm({
                  ...transactionForm,
                  type,
                  category:
                    type === 'transfer'
                      ? 'Transfer'
                      : transactionForm.category === 'Transfer'
                        ? 'Other'
                        : transactionForm.category,
                  accountId:
                    type === 'transfer' ? '' : transactionForm.accountId,
                  transferAccountId: '',
                });
              }}
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
            </select>
          </label>

          {transactionForm.type === 'transfer' ? (
            <>
              <label className="add-field">
                From account
                <select
                  value={transactionForm.accountId}
                  onChange={(event) =>
                    setTransactionForm({
                      ...transactionForm,
                      accountId: event.target.value,
                      transferAccountId:
                        transactionForm.transferAccountId ===
                        event.target.value
                          ? ''
                          : transactionForm.transferAccountId,
                    })
                  }
                  required
                >
                  <option value="">Select source account</option>
                  {accounts
                    .filter(
                      (account) =>
                        (!account.isArchived ||
                          account._id === transactionForm.accountId) &&
                        account.type !== 'credit_card'
                    )
                    .map((account) => (
                      <option key={account._id} value={account._id}>
                        {account.name}
                        {account.isArchived ? ' · Archived' : ''}
                        {' · ₹'}
                        {formatMoney(account.balance)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="add-field">
                To account
                <select
                  value={transactionForm.transferAccountId}
                  onChange={(event) =>
                    setTransactionForm({
                      ...transactionForm,
                      transferAccountId: event.target.value,
                    })
                  }
                  required
                >
                  <option value="">Select destination account</option>
                  {accounts
                    .filter(
                      (account) =>
                        (!account.isArchived ||
                          account._id ===
                            transactionForm.transferAccountId) &&
                        account._id !== transactionForm.accountId
                    )
                    .map((account) => (
                      <option key={account._id} value={account._id}>
                        {account.name}
                        {account.isArchived ? ' · Archived' : ''}
                        {account.type === 'credit_card'
                          ? ' · Pay card balance'
                          : ''}
                      </option>
                    ))}
                </select>
              </label>
            </>
          ) : (
            <label className="add-field">
              Balance affected · account
              <select
                value={transactionForm.accountId}
                onChange={(event) =>
                  setTransactionForm({
                    ...transactionForm,
                    accountId: event.target.value,
                  })
                }
                required={accountSelectionRequired}
              >
                <option value="" disabled={accountSelectionRequired}>
                  {accountSelectionRequired
                    ? 'Select an account'
                    : 'No linked account'}
                </option>
                {accounts
                  .filter(
                    (account) =>
                      (!account.isArchived ||
                        account._id === transactionForm.accountId) &&
                      (transactionForm.type !== 'income' ||
                        account.type !== 'credit_card')
                  )
                  .map((account) => (
                    <option key={account._id} value={account._id}>
                      {account.name}
                      {account.isArchived ? ' · Archived' : ''}
                      {account.type === 'credit_card'
                        ? ` · Available ₹${formatMoney(
                            Math.max(
                              0,
                              Number(account.creditLimit || 0) -
                                Number(account.balance || 0)
                            )
                          )}`
                        : ` · Balance ₹${formatMoney(account.balance)}`}
                    </option>
                  ))}
              </select>
              <small className="account-routing-help">
                {accountSelectionRequired
                  ? 'This account balance updates with the transaction. For UPI, select the linked bank or wallet; for a credit-card purchase, select that card.'
                  : 'Choose the account whose balance changes. For UPI, select the linked bank or wallet; for a credit-card purchase, select that card. Create an account first to sync balances.'}
              </small>
            </label>
          )}

          <label className="add-field">
            Date
            <input
              name="date"
              type="date"
              value={transactionForm.date}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  date: event.target.value,
                })
              }
              required
            />
          </label>

          <label className="add-field">
            Payment method
            <select
              name="paymentMethod"
              value={transactionForm.paymentMethod}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  paymentMethod: event.target.value,
                })
              }
            >
              {paymentMethods.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>

          <label className="add-field transaction-note-field">
            Description or notes
            <textarea
              name="note"
              value={transactionForm.note}
              onChange={(event) =>
                setTransactionForm({
                  ...transactionForm,
                  note: event.target.value,
                })
              }
              maxLength={1000}
              rows={2}
              placeholder="Optional details"
            />
          </label>

          <div className="transaction-form-actions">
            {editingTransactionId && (
              <button
                type="button"
                className="cancel-transaction-btn"
                onClick={cancelTransactionForm}
                disabled={saving}
              >
                Cancel edit
              </button>
            )}
            <button type="submit" disabled={saving}>
              {saving
                ? 'Saving...'
                : editingTransactionId
                  ? 'Save Changes'
                  : 'Save Transaction →'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  function renderTransactionRows(items, emptyMessage) {
    if (loading) {
      return <p className="card-note">Loading transactions...</p>;
    }

    if (items.length === 0) {
      return <p className="card-note">{emptyMessage}</p>;
    }

    return (
      <div className="transaction-table transaction-table-scroll">
        <div className="transaction-header">
          <span>TRANSACTION</span>
          <span>CATEGORY</span>
          <span>DATE</span>
          <span>PAYMENT</span>
          <span>TYPE</span>
          <span>AMOUNT</span>
          <span>ACTIONS</span>
        </div>
        {items.map((transaction) => {
          const date = parseDate(transaction.date);

          return (
            <div className="transaction-row" key={transaction._id}>
              <div className="transaction-title">
                <span
                  className={`transaction-icon ${
                    transaction.type === 'income'
                      ? 'income-icon'
                      : transaction.type === 'transfer'
                        ? 'transfer-icon'
                        : 'expense-icon'
                  }`}
                  aria-hidden="true"
                >
                  {transaction.type === 'income'
                    ? '↓'
                    : transaction.type === 'transfer'
                      ? '↔'
                      : '↑'}
                </span>
                <div className="transaction-copy">
                  <strong>{transaction.title}</strong>
                  {transaction.note && <small>{transaction.note}</small>}
                  {getTransactionAccountLabel(transaction) && (
                    <small className="transaction-account-detail">
                      {transaction.type === 'transfer'
                        ? 'Accounts: '
                        : 'Account: '}
                      {getTransactionAccountLabel(transaction)}
                    </small>
                  )}
                </div>
              </div>
              <span className="transaction-category">
                {transaction.category}
              </span>
              <span className="transaction-date">
                {Number.isNaN(date.getTime())
                  ? '—'
                  : date.toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
              </span>
              <span>{transaction.paymentMethod || 'Other'}</span>
              <span
                className={`transaction-type-badge ${transaction.type}`}
              >
                {transaction.type === 'income'
                  ? 'Income'
                  : transaction.type === 'transfer'
                    ? 'Transfer'
                    : 'Expense'}
              </span>
              <strong
                className={
                  transaction.type === 'income'
                    ? 'amount-income'
                    : transaction.type === 'transfer'
                      ? 'amount-transfer'
                      : 'amount-expense'
                }
              >
                {transaction.type === 'income'
                  ? '+'
                  : transaction.type === 'transfer'
                    ? '↔ '
                    : '−'}₹
                {formatMoney(transaction.amount)}
              </strong>
              <div className="transaction-actions">
                <button
                  type="button"
                  className="transaction-action-edit"
                  onClick={() => handleEditTransaction(transaction)}
                  aria-label={`Edit ${transaction.title}`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="transaction-action-delete"
                  onClick={() => handleDeleteTransaction(transaction)}
                  aria-label={`Delete ${transaction.title}`}
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Authentication check
  if (authChecking) {
    return (
      <div className="auth-page">
        <p>Checking your session...</p>
      </div>
    );
  }

  if (!token || !user) {
    return <Auth onAuthSuccess={handleAuthSuccess} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">₹</div>

          <div>
            <h2>Finora</h2>
            <span>PERSONAL FINANCE</span>
          </div>
        </div>

        <p className="nav-label">WORKSPACE</p>

        <button
          className={`nav-item ${
            activePage === 'Dashboard' ? 'active' : ''
          }`}
          onClick={() => setActivePage('Dashboard')}
        >
          <span>▦</span> Overview
        </button>

        <button
          className={`nav-item ${
            activePage === 'Budgets' ? 'active' : ''
          }`}
          onClick={() => setActivePage('Budgets')}
        >
          <span>◷</span> Budgets
        </button>

        <button
          className={`nav-item ${
            activePage === 'Reports' ? 'active' : ''
          }`}
          onClick={openReports}
        >
          <span>▥</span> Reports
        </button>

        <button
          className={`nav-item ${
            activePage === 'Transactions' ? 'active' : ''
          }`}
          onClick={() => setActivePage('Transactions')}
        >
          <span>↕</span> Transactions
        </button>

        <button
          className={`nav-item ${
            activePage === 'Accounts' ? 'active' : ''
          }`}
          onClick={() => setActivePage('Accounts')}
        >
          <span>▣</span> Accounts &amp; Balances
        </button>

        <button
          className={`nav-item ${
            activePage === 'Loans' ? 'active' : ''
          }`}
          onClick={() => setActivePage('Loans')}
        >
          <span>↔</span> Loans &amp; Debts
        </button>

        <div className="sidebar-bottom">
          <div className="help-card">
            <span>✦</span>
            <strong>Smart money habits</strong>
            <p>
              Small savings today create a better tomorrow.
            </p>
          </div>

          <div className="profile">
            <div className="avatar">
              {(user.name || 'U').charAt(0).toUpperCase()}
            </div>

            <div>
              <strong>{user.name || 'My Account'}</strong>
              <small>{user.email}</small>
            </div>
          </div>

          <button
            type="button"
            onClick={openProfile}
            className="nav-item"
          >
            My Profile
          </button>

          <button
            className="nav-item"
            onClick={handleLogout}
          >
            <span>↪</span> Logout
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> {activePage}
          </div>

          <div className="topbar-right">
            <span
              className={`status-dot ${
                liveDataStatus === 'DATA ISSUE'
                  ? 'error'
                  : liveDataStatus === 'SYNCING'
                    ? 'syncing'
                    : ''
              }`}
            ></span>
            <span className="demo-label">{liveDataStatus}</span>

            <div className="avatar small">
              {(user.name || 'U').charAt(0).toUpperCase()}
            </div>
          </div>
        </header>

        {activePage === 'Dashboard' && (
          <>
            {/* Dashboard welcome section */}
            <section className="welcome-row">
              <div>
                <p className="eyebrow">
                  YOUR FINANCES AT A GLANCE
                </p>

                <h1>Dashboard</h1>

                <p className="subtitle">
                  Welcome back, {user.name || 'there'}! <span className="welcome-heart">♥</span>
                </p>
              </div>

              <select
                className="month-select"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                aria-label="Select dashboard month"
              >
                {monthOptions.map((monthOption) => (
                  <option key={monthOption} value={monthOption}>
                    {new Date(
                      Number(monthOption.slice(0, 4)),
                      Number(monthOption.slice(5, 7)) - 1,
                      1
                    ).toLocaleString('en-IN', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </option>
                ))}
              </select>
            </section>

            {/* Add Transaction - moved to the top */}
            <div className="add-transaction-top">
              <button
                type="button"
                onClick={() => {
                  if (showTransactionForm) {
                    cancelTransactionForm();
                  } else {
                    openTransactionForm();
                  }
                }}
                className="text-button"
              >
                {showTransactionForm
                  ? '− Close Form'
                  : '+ Add Transaction'}
              </button>

              {showTransactionForm && renderTransactionForm()}
            </div>

            {transactionFeedback.message && (
              <div
                role={transactionFeedback.type === 'error' ? 'alert' : 'status'}
                className={`transaction-feedback ${transactionFeedback.type}`}
              >
                {transactionFeedback.message}
              </div>
            )}

            {loadError && (
              <div role="alert" className="panel">
                <p>{loadError}</p>

                <button
                  className="text-button"
                  onClick={() =>
                    setRefreshKey((key) => key + 1)
                  }
                >
                  Try again
                </button>
              </div>
            )}

            {accountLoadError && (
              <div role="alert" className="error-panel">
                <p>{accountLoadError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                >
                  Retry loading accounts
                </button>
              </div>
            )}

            {loading && (
              <p className="card-note">
                Loading your transactions...
              </p>
            )}

            <section className="summary-grid">
              <article className="summary-card balance-card">
                <div className="card-heading">
                  <span>Available balance</span>
                  <span className="card-icon purple" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H20v14H5.5A2.5 2.5 0 0 1 3 16.5v-9Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                      <path d="M3 8h17M16 12h4M17 12a1 1 0 1 0 0 .01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {availableBalanceReady
                    ? `₹${formatMoney(availableBalance)}`
                    : '—'}
                </h2>

                <p className="card-note">
                  Account balances + unlinked activity + loan cash movements;
                  excludes credit limits
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Total balance</span>
                  <span className="card-icon purple" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M4 17.5 9.5 12l3.5 3.5L20 8.5M15.5 8.5H20V13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {transactionDataReady
                    ? `₹${formatMoney(totalBalance)}`
                    : '—'}
                </h2>

                <p className="card-note">
                  All-time income minus expenses; transfers and loan principal
                  are excluded
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Total income</span>
                  <span className="card-icon green" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M12 3v15m-6-6 6 6 6-6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {transactionDataReady
                    ? `₹${formatMoney(totalIncome)}`
                    : '—'}
                </h2>

                <p className="card-note positive">
                  Across all recorded transactions
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Total expenses</span>
                  <span className="card-icon orange" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M12 21V6m-6 6 6-6 6 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {transactionDataReady
                    ? `₹${formatMoney(totalExpenses)}`
                    : '—'}
                </h2>

                <p className="card-note">
                  Across all recorded transactions
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Income this month</span>
                  <span className="card-icon blue" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M3 19V5m0 14h18M6 15l5-5 3 3 6-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M16 6h4v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {transactionDataReady
                    ? `₹${formatMoney(income)}`
                    : '—'}
                </h2>

                <p className="card-note positive">
                  Money received in {monthLabel}
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Expenses this month</span>
                  <span className="card-icon orange" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M12 21V6m-6 6 6-6 6 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {transactionDataReady
                    ? `₹${formatMoney(expenses)}`
                    : '—'}
                </h2>

                <p className="card-note">
                  Money spent in {monthLabel}
                </p>
              </article>

              <article className="summary-card">
                <div className="card-heading">
                  <span>Remaining monthly budget</span>
                  <span className="card-icon purple" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M4 6h16M4 12h10M4 18h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </span>
                </div>

                <h2>
                  {budgetSummaryReady
                    ? `₹${formatMoney(remainingMonthlyBudget)}`
                    : '—'}
                </h2>

                <p className="card-note">
                  Across configured budgets in {monthLabel}
                </p>
              </article>
            </section>

            <section className="analytics-grid" id="reports">
              <article className="panel spending-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Spending by category</h3>
                    <p>Where your money goes in {monthLabel}</p>
                  </div>

                  <span className="pill">{monthLabel}</span>
                </div>

                <div className="category-layout">
                  <div className="donut-wrap">
                    <div
                      className="donut"
                      style={{
                        background: donutBackground,
                      }}
                    >
                      <div className="donut-center">
                        <strong>
                          ₹{formatMoney(totalCategorySpending)}
                        </strong>

                        <span>Total spent</span>
                      </div>
                    </div>
                  </div>

                  <div className="legend">
                    {categoryTotals.length > 0 ? (
                      categoryTotals.map((category) => (
                        <div
                          className="legend-row"
                          key={category.name}
                        >
                          <span
                            className="legend-dot"
                            style={{
                              background: category.color,
                            }}
                          ></span>

                          <span className="legend-name">
                            {category.name}
                          </span>

                          <strong>
                            ₹{formatMoney(category.amount)}
                          </strong>
                        </div>
                      ))
                    ) : (
                      <p className="card-note">
                        No expenses recorded for {monthLabel}.
                      </p>
                    )}
                  </div>
                </div>
              </article>

              <article className="panel budget-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Budget overview</h3>
                    <p>Spending limits for {monthLabel}</p>
                  </div>

                  <button
                    className="text-button"
                    onClick={() => setActivePage('Budgets')}
                  >
                    Manage budgets ↗
                  </button>
                </div>

                <div className="budget-list">
                  {loadingBudgets ? (
                    <p className="card-note">Loading budgets...</p>
                  ) : budgetLoadError ? (
                    <p className="error-text" role="alert">
                      {budgetLoadError}
                    </p>
                  ) : budgets.length === 0 ? (
                    <p className="card-note">
                      No budgets set for {monthLabel}.
                    </p>
                  ) : budgets.map((budget) => {
                    const warning = getBudgetStatus(budget);
                    const percentage = Math.round(budget.percentage);

                    return (
                      <div
                        className="budget-row"
                        key={budget.category}
                      >
                        <div className="budget-meta">
                          <strong>{budget.category}</strong>

                          <span>
                            ₹{formatMoney(budget.spent)} / ₹
                            {formatMoney(budget.limit)}
                          </span>
                        </div>

                        <div className="budget-track">
                          <span
                            style={{
                              width: `${Math.min(
                                percentage,
                                100
                              )}%`,
                              background: budget.color,
                            }}
                          ></span>
                        </div>

                        <div
                          className={`budget-status ${warning.tone}`}
                          role={
                            ['alert', 'reached', 'exceeded'].includes(
                              warning.tone
                            )
                              ? 'alert'
                              : 'status'
                          }
                        >
                          {warning.message}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            </section>

            <section className="loan-dashboard-grid">
              <article className="panel loan-overview-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Loans &amp; debts</h3>
                    <p>Outstanding principal, separate from income and expenses</p>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setActivePage('Loans')}
                  >
                    Manage loans ↗
                  </button>
                </div>

                {loadingLoans ? (
                  <p className="card-note">Loading loans...</p>
                ) : loanLoadError ? (
                  <p className="error-text" role="alert">
                    {loanLoadError}
                  </p>
                ) : (
                  <div className="loan-overview-totals">
                    <div>
                      <span>You owe</span>
                      <strong>₹{formatMoney(owedByUser)}</strong>
                    </div>
                    <div>
                      <span>Owed to you</span>
                      <strong>₹{formatMoney(owedToUser)}</strong>
                    </div>
                  </div>
                )}
              </article>

              <article className="panel repayment-reminders-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Upcoming repayments</h3>
                    <p>Overdue and due within the next 30 days</p>
                  </div>
                </div>

                {loadingLoans ? (
                  <p className="card-note">Loading reminders...</p>
                ) : loanLoadError ? (
                  <p className="error-text" role="alert">
                    {loanLoadError}
                  </p>
                ) : upcomingRepayments.length === 0 ? (
                  <p className="card-note">
                    No upcoming or overdue repayments.
                  </p>
                ) : (
                  <div className="repayment-reminder-list">
                    {upcomingRepayments.map((loan) => {
                      const overdue = getDueDateLabel(loan.dueDate).startsWith(
                        'Overdue'
                      );
                      return (
                        <div
                          className="repayment-reminder"
                          key={loan._id}
                        >
                          <div>
                            <strong>{loan.counterpartyName}</strong>
                            <span>
                              {loan.direction === 'borrowed'
                                ? 'You repay'
                                : 'You collect'}
                              {' · '}
                              ₹{formatMoney(loan.outstanding)}
                            </span>
                          </div>
                          <span className={overdue ? 'due-overdue' : 'due-soon'}>
                            {getDueDateLabel(loan.dueDate)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            </section>

            <section className="panel monthly-panel">
              <div className="panel-heading">
                <div>
                  <h3>Income vs expenses</h3>
                  <p>Six-month trend ending in {monthLabel}</p>
                </div>

                <div className="chart-legend">
                  <span>
                    <i className="legend-income"></i> Income
                  </span>

                  <span>
                    <i className="legend-expense"></i> Expenses
                  </span>
                </div>
              </div>

              <div className="bar-chart">
                {monthlyReport.map((item) => (
                  <div
                    className="bar-group"
                    key={`${item.label}-${item.year}`}
                  >
                    <div className="bar-pair">
                      <div
                        className="bar income-bar"
                        title={`Income ₹${formatMoney(item.income)}`}
                        style={{
                          height:
                            item.income > 0
                              ? `${Math.max(
                                  4,
                                  (item.income / chartMaximum) *
                                    chartHeight
                                )}px`
                              : '0px',
                        }}
                      ></div>

                      <div
                        className="bar expense-bar"
                        title={`Expenses ₹${formatMoney(item.expenses)}`}
                        style={{
                          height:
                            item.expenses > 0
                              ? `${Math.max(
                                  4,
                                  (item.expenses / chartMaximum) *
                                    chartHeight
                                )}px`
                              : '0px',
                        }}
                      ></div>
                    </div>

                    <span>{item.label}</span>
                    <small>{item.year}</small>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel transactions-panel">
              <div className="panel-heading">
                <div>
                  <h3>Recent transactions</h3>
                  <p>Transactions recorded in {monthLabel}</p>
                </div>

                <span className="pill">
                  {filteredTransactions.length} transactions
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setActivePage('Transactions')}
                >
                  View all
                </button>
              </div>

              {renderTransactionRows(
                filteredTransactions.slice(0, 5),
                `No transactions found for ${monthLabel}.`
              )}
            </section>

            <footer className="footer">
              <span>FinTrack</span> · Personal Finance Tracker{' '}
              <span>•</span> Built to make money clearer.
            </footer>
          </>
        )}

        {activePage === 'Transactions' && (
          <section className="panel transactions-panel transaction-manager">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">TRANSACTION MANAGEMENT</p>
                <h1>Transactions</h1>
                <p>Search, filter, edit, or remove your records.</p>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (showTransactionForm && !editingTransactionId) {
                    cancelTransactionForm();
                  } else {
                    openTransactionForm();
                  }
                }}
              >
                {showTransactionForm && !editingTransactionId
                  ? 'Close form'
                  : '+ Add Transaction'}
              </button>
            </div>

            {showTransactionForm && renderTransactionForm()}

            {transactionFeedback.message && (
              <div
                role={transactionFeedback.type === 'error' ? 'alert' : 'status'}
                className={`transaction-feedback ${transactionFeedback.type}`}
              >
                {transactionFeedback.message}
              </div>
            )}

            {loadError && (
              <div className="error-panel" role="alert">
                <p>{loadError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                >
                  Retry loading
                </button>
              </div>
            )}

            <div className="transaction-filters">
              <label>
                Search title or description
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search transactions"
                />
              </label>

              <label>
                Type
                <select
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value)}
                >
                  <option value="all">All types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                  <option value="transfer">Transfer</option>
                </select>
              </label>

              <label>
                Category
                <select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                >
                  <option value="all">All categories</option>
                  {[...new Set(transactions.map((item) => item.category))]
                    .filter(Boolean)
                    .sort((first, second) => first.localeCompare(second))
                    .map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                From
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => setDateFrom(event.target.value)}
                />
              </label>

              <label>
                To
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => setDateTo(event.target.value)}
                />
              </label>

              <label>
                Sort by
                <select
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value)}
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="highest">Highest amount</option>
                  <option value="lowest">Lowest amount</option>
                </select>
              </label>
            </div>

            {dateFrom && dateTo && dateFrom > dateTo && (
              <p className="error-text" role="alert">
                The start date must be on or before the end date.
              </p>
            )}

            <div className="transaction-history-heading">
              <span>{transactionHistory.length} matching transactions</span>
              <button
                type="button"
                className="text-button secondary"
                onClick={() => {
                  setSearchTerm('');
                  setTypeFilter('all');
                  setCategoryFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setSortOrder('newest');
                }}
              >
                Clear filters
              </button>
            </div>

            {renderTransactionRows(
              transactionHistory,
              'No transactions match the current search or filters.'
            )}
          </section>
        )}

        {activePage === 'Accounts' && (
          <section className="account-page">
            <div className="panel account-page-heading">
              <div>
                <p className="eyebrow">MONEY ORGANIZED</p>
                <h1>Accounts &amp; balances</h1>
                <p>
                  Track your own money and credit separately. Account balances
                  update when linked transactions are recorded.
                </p>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (showAccountForm) {
                    closeAccountForm();
                  } else {
                    openAccountForm();
                  }
                }}
              >
                {showAccountForm ? 'Close form' : '+ Add account'}
              </button>
            </div>

            {accountFeedback.message && (
              <div
                className={`transaction-feedback ${accountFeedback.type}`}
                role={
                  accountFeedback.type === 'error' ? 'alert' : 'status'
                }
              >
                {accountFeedback.message}
              </div>
            )}

            <div className="account-summary-grid">
              <article className="account-metric-card">
                <span>Bank balances</span>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(accountOverview.totalBankBalance)}`
                    : '—'}
                </strong>
                <small>Across your bank accounts</small>
              </article>
              <article className="account-metric-card">
                <span>Cash &amp; wallets</span>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(accountOverview.totalCashAvailable)}`
                    : '—'}
                </strong>
                <small>Across your cash and wallet accounts</small>
              </article>
              <article className="account-metric-card">
                <span>Savings</span>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(accountOverview.totalSavings)}`
                    : '—'}
                </strong>
                <small>Tracked savings account balances</small>
              </article>
              <article className="account-metric-card account-metric-debt">
                <span>Credit card outstanding</span>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(
                        accountOverview.totalCreditCardOutstanding
                      )}`
                    : '—'}
                </strong>
                <small>Debt owed; not added to available money</small>
              </article>
              <article className="account-metric-card">
                <span>Available credit</span>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(accountOverview.totalAvailableCredit)}`
                    : '—'}
                </strong>
                <small>Unused portion of your credit limits</small>
              </article>
              <article className="account-metric-card account-metric-highlight">
                <span>Available balance</span>
                <strong>
                  {availableBalanceReady
                    ? `₹${formatMoney(accountOverview.availableBalance)}`
                    : '—'}
                </strong>
                <small>
                  Account balances + unlinked activity + loan cash movements;
                  excludes credit limits
                </small>
              </article>
            </div>

            {transactionDataReady &&
              Math.abs(accountOverview.unlinkedTransactionNet) >= 0.01 && (
                <div className="unlinked-activity-notice" role="status">
                  <div>
                    <strong>
                      ₹{formatMoney(accountOverview.unlinkedTransactionNet)} in
                      unlinked transaction activity (
                      {accountOverview.unlinkedTransactionCount} records)
                    </strong>
                    <p>
                      These transactions still contribute to available money,
                      but have no bank, cash, or card account assigned. We
                      haven’t guessed or changed their account history.
                    </p>
                  </div>
                  {!accounts.some((account) => !account.isArchived) && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => openAccountForm()}
                    >
                      Create an account
                    </button>
                  )}
                </div>
              )}

            <div className="panel overall-balance-panel">
              <div className="overall-balance-copy">
                <div>
                  <h2>Overall balance target</h2>
                  <p>
                    Tracks actual account balances, not unlinked transactions,
                    credit limits, or borrowed money.
                  </p>
                </div>
                <strong>
                  {accountsDataReady
                    ? `₹${formatMoney(accountOverview.totalAccountBalances)}`
                    : '—'}
                  {Number(overallBalanceTarget) > 0
                    ? ` / ₹${formatMoney(overallBalanceTarget)}`
                    : ''}
                </strong>
              </div>
              {accountsDataReady && Number(overallBalanceTarget) > 0 && (
                <>
                  <div className={`account-progress-track ${getTargetTone(
                    (accountOverview.totalAccountBalances /
                      Number(overallBalanceTarget)) *
                      100
                  )}`}>
                    <span
                      style={{
                        width: `${Math.min(
                          100,
                          (accountOverview.totalAccountBalances /
                            Number(overallBalanceTarget)) *
                            100
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="account-progress-caption">
                    {accountOverview.totalAccountBalances >
                    Number(overallBalanceTarget)
                      ? `Target exceeded by ₹${formatMoney(
                          accountOverview.totalAccountBalances -
                            Number(overallBalanceTarget)
                        )}`
                      : accountOverview.totalAccountBalances >=
                        Number(overallBalanceTarget)
                        ? 'Target reached'
                        : `₹${formatMoney(
                            Number(overallBalanceTarget) -
                              accountOverview.totalAccountBalances
                          )} remaining to target`}
                  </p>
                </>
              )}
              <form
                className="overall-target-form"
                onSubmit={handleOverallTargetSubmit}
              >
                <label>
                  Set owned-balance target (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={overallBalanceTarget}
                    onChange={(event) =>
                      setOverallBalanceTarget(event.target.value)
                    }
                    aria-label="Overall owned-balance target in rupees"
                  />
                </label>
                <button
                  type="submit"
                  className="text-button"
                  disabled={savingOverallTarget}
                >
                  {savingOverallTarget ? 'Saving...' : 'Save target'}
                </button>
              </form>
              {overallTargetFeedback && (
                <p className="account-progress-caption" role="status">
                  {overallTargetFeedback}
                </p>
              )}
            </div>

            {showAccountForm && (
              <form className="account-form" onSubmit={handleSaveAccount}>
                <h2>{editingAccountId ? 'Edit account' : 'Add an account'}</h2>
                {!editingAccountId && (
                  <p className="account-form-help">
                    Unlinked transaction activity is already counted separately
                    in net available money. Enter only an opening balance that
                    is not represented by those records.
                  </p>
                )}
                <label>
                  Account name
                  <input
                    value={accountForm.name}
                    onChange={(event) =>
                      setAccountForm({
                        ...accountForm,
                        name: event.target.value,
                      })
                    }
                    maxLength={80}
                    placeholder="e.g. HDFC Salary Account"
                    required
                  />
                </label>
                <label>
                  Account type
                  <select
                    value={accountForm.type}
                    disabled={Boolean(editingAccountId)}
                    onChange={(event) =>
                      setAccountForm({
                        ...accountForm,
                        type: event.target.value,
                      })
                    }
                  >
                    <option value="bank">Bank account</option>
                    <option value="cash">Cash</option>
                    <option value="wallet">Wallet</option>
                    <option value="credit_card">Credit card</option>
                    <option value="savings">Savings account</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  {accountForm.type === 'credit_card'
                    ? editingAccountId
                      ? 'Current amount owed (₹)'
                      : 'Opening amount owed (₹)'
                    : editingAccountId
                      ? 'Current balance (₹)'
                      : 'Opening balance (₹)'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={accountForm.balance}
                    onChange={(event) =>
                      setAccountForm({
                        ...accountForm,
                        balance: event.target.value,
                      })
                    }
                    required
                  />
                </label>
                {accountForm.type === 'credit_card' && (
                  <label>
                    Credit limit (₹)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={accountForm.creditLimit}
                      onChange={(event) =>
                        setAccountForm({
                          ...accountForm,
                          creditLimit: event.target.value,
                        })
                      }
                      required
                    />
                  </label>
                )}
                {accountForm.type !== 'credit_card' && (
                  <label>
                    Target balance (₹) · optional
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={accountForm.targetBalance}
                      onChange={(event) =>
                        setAccountForm({
                          ...accountForm,
                          targetBalance: event.target.value,
                        })
                      }
                      placeholder="No target"
                    />
                  </label>
                )}
                {accountForm.type !== 'credit_card' && (
                  <label>
                    Monthly spending limit (₹) · optional
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={accountForm.usageLimit}
                      onChange={(event) =>
                        setAccountForm({
                          ...accountForm,
                          usageLimit: event.target.value,
                        })
                      }
                      placeholder="No limit"
                    />
                  </label>
                )}
                <div className="account-form-actions">
                  <button
                    type="button"
                    className="text-button secondary"
                    onClick={closeAccountForm}
                    disabled={savingAccount}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="text-button"
                    disabled={savingAccount}
                  >
                    {savingAccount
                      ? 'Saving...'
                      : editingAccountId
                        ? 'Save changes'
                        : 'Create account'}
                  </button>
                </div>
              </form>
            )}

            {accountLoadError && (
              <div className="error-panel" role="alert">
                <p>{accountLoadError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                >
                  Retry loading accounts
                </button>
              </div>
            )}
            {loadingAccounts && (
              <p className="card-note">Loading your accounts...</p>
            )}
            {!loadingAccounts && !accountLoadError && (
              <div className="account-card-grid">
                {accounts
                  .filter((account) => !account.isArchived)
                  .map((account) => {
                    const isCreditCard = account.type === 'credit_card';
                    const limit = Number(
                      isCreditCard
                        ? account.creditLimit || 0
                        : account.targetBalance || account.usageLimit || 0
                    );
                    const monthlySpend = sumMoney(
                      transactions.filter(
                        (transaction) =>
                          transaction.type === 'expense' &&
                          transaction.accountId === account._id &&
                          String(transaction.date || '').slice(0, 7) ===
                            getCurrentMonthKey()
                      )
                    );
                    const used = isCreditCard
                      ? Number(account.balance || 0)
                      : account.targetBalance
                        ? Number(account.balance || 0)
                        : monthlySpend;
                    const percentage =
                      limit > 0 ? (used / limit) * 100 : 0;
                    const tone =
                      isCreditCard || !account.targetBalance
                        ? getBalanceTone(percentage)
                        : getTargetTone(percentage);
                    const remaining = Math.max(0, limit - used);
                    return (
                      <article
                        className="account-card"
                        key={account._id}
                      >
                        <div className="account-card-heading">
                          <div>
                            <span className="account-type-label">
                              {getAccountTypeLabel(account.type)}
                            </span>
                            <h2>{account.name}</h2>
                          </div>
                          <span className="account-card-symbol">
                            {isCreditCard ? '▤' : '▣'}
                          </span>
                        </div>
                        <p className="account-current-label">
                          {isCreditCard
                            ? 'Amount currently owed'
                            : 'Current balance'}
                        </p>
                        <strong className="account-current-balance">
                          ₹{formatMoney(account.balance)}
                        </strong>

                        {isCreditCard ? (
                          <div className="account-usage">
                            <div className="account-progress-heading">
                              <span>Credit utilization</span>
                              <strong>{Math.round(percentage)}%</strong>
                            </div>
                            <div className={`account-progress-track ${tone}`}>
                              <span
                                style={{
                                  width: `${Math.min(percentage, 100)}%`,
                                }}
                              />
                            </div>
                            <div className="account-limit-values">
                              <span>
                                Limit <strong>₹{formatMoney(limit)}</strong>
                              </span>
                              <span>
                                Available{' '}
                                <strong>₹{formatMoney(remaining)}</strong>
                              </span>
                            </div>
                            {percentage >= 100 && (
                              <p className="account-limit-warning" role="alert">
                                Credit limit reached.
                              </p>
                            )}
                          </div>
                        ) : (
                          <>
                            {Number(account.targetBalance) > 0 && (
                              <div className="account-usage">
                                <div className="account-progress-heading">
                                  <span>Balance target</span>
                                  <strong>{Math.round(percentage)}%</strong>
                                </div>
                                <div
                                  className={`account-progress-track ${tone}`}
                                >
                                  <span
                                    style={{
                                      width: `${Math.min(percentage, 100)}%`,
                                    }}
                                  />
                                </div>
                                <div className="account-limit-values">
                                  <span>
                                    Target{' '}
                                    <strong>
                                      ₹{formatMoney(account.targetBalance)}
                                    </strong>
                                  </span>
                                  <span>
                                    Remaining{' '}
                                    <strong>
                                      ₹
                                      {formatMoney(
                                        Math.max(
                                          0,
                                          Number(account.targetBalance) -
                                            Number(account.balance || 0)
                                        )
                                      )}
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            )}
                            {Number(account.usageLimit) > 0 && (
                              <div className="account-usage">
                                <div className="account-progress-heading">
                                  <span>Monthly account spending</span>
                                  <strong>
                                    {Math.round(
                                      (monthlySpend /
                                        Number(account.usageLimit)) *
                                        100
                                    )}
                                    %
                                  </strong>
                                </div>
                                <div
                                  className={`account-progress-track ${getBalanceTone(
                                    (monthlySpend /
                                      Number(account.usageLimit)) *
                                      100
                                  )}`}
                                >
                                  <span
                                    style={{
                                      width: `${Math.min(
                                        100,
                                        (monthlySpend /
                                          Number(account.usageLimit)) *
                                          100
                                      )}%`,
                                    }}
                                  />
                                </div>
                                <div className="account-limit-values">
                                  <span>
                                    Spent{' '}
                                    <strong>
                                      ₹{formatMoney(monthlySpend)}
                                    </strong>
                                  </span>
                                  <span>
                                    Limit{' '}
                                    <strong>
                                      ₹{formatMoney(account.usageLimit)}
                                    </strong>
                                  </span>
                                </div>
                                <p className="account-progress-caption">
                                  ₹
                                  {formatMoney(
                                    Math.max(
                                      0,
                                      Number(account.usageLimit) - monthlySpend
                                    )
                                  )}{' '}
                                  remaining this month
                                </p>
                                {monthlySpend >=
                                  Number(account.usageLimit) && (
                                  <p
                                    className="account-limit-warning"
                                    role="alert"
                                  >
                                    Monthly account spending limit reached or
                                    exceeded.
                                  </p>
                                )}
                              </div>
                            )}
                            {!account.targetBalance &&
                              !account.usageLimit && (
                                <p className="account-progress-caption">
                                  Set a target balance or monthly spending limit
                                  to track progress.
                                </p>
                              )}
                          </>
                        )}

                        <div className="account-card-actions">
                          <button
                            type="button"
                            onClick={() => openAccountForm(account)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAccountActivityId(
                                selectedAccountActivityId === account._id
                                  ? null
                                  : account._id
                              )
                            }
                          >
                            {selectedAccountActivityId === account._id
                              ? 'Hide activity'
                              : 'Activity'}
                          </button>
                          <button
                            type="button"
                            className="account-remove-button"
                            onClick={() => handleArchiveAccount(account)}
                          >
                            Remove
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
            )}

            {!loadingAccounts &&
              !accountLoadError &&
              accounts.every((account) => account.isArchived) && (
                <p className="empty-state">
                  No active accounts yet. Add a bank, cash, savings, or credit
                  card account to start tracking balances.
                </p>
              )}

            {accounts.some((account) => account.isArchived) && (
              <details className="archived-account-list">
                <summary>Archived accounts (included in totals)</summary>
                <div>
                  {accounts
                    .filter((account) => account.isArchived)
                    .map((account) => (
                      <span key={account._id}>
                        {account.name} · ₹{formatMoney(account.balance)}
                      </span>
                    ))}
                </div>
              </details>
            )}

            {selectedAccountActivityId && (
              <section className="panel account-activity-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      {accounts.find(
                        (account) =>
                          account._id === selectedAccountActivityId
                      )?.name || 'Account'}{' '}
                      activity
                    </h2>
                    <p>
                      Transactions and transfers linked to this account.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-button secondary"
                    onClick={() => setSelectedAccountActivityId(null)}
                  >
                    Close
                  </button>
                </div>
                {renderTransactionRows(
                  transactions.filter(
                    (transaction) =>
                      transaction.accountId === selectedAccountActivityId ||
                      transaction.transferAccountId ===
                        selectedAccountActivityId
                  ),
                  'No transactions are linked to this account yet.'
                )}
              </section>
            )}
          </section>
        )}

        {activePage === 'Loans' && (
          <section className="panel loan-management-panel">
            <div className="panel-heading loan-page-heading">
              <div>
                <p className="eyebrow">LOAN MANAGEMENT</p>
                <h1>Loans &amp; debts</h1>
                <p>
                  Track principal and repayments. Interest rates are stored for reference and do not accrue automatically.
                </p>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setShowLoanForm((previous) => !previous);
                  setLoanFeedback({ type: '', message: '' });
                }}
              >
                {showLoanForm ? 'Close form' : '+ Add loan'}
              </button>
            </div>

            {loanFeedback.message && (
              <div
                className={`transaction-feedback ${loanFeedback.type}`}
                role={loanFeedback.type === 'error' ? 'alert' : 'status'}
              >
                {loanFeedback.message}
              </div>
            )}

            {showLoanForm && (
              <form className="loan-form" onSubmit={handleCreateLoan}>
                <h3>Record a loan</h3>
                <label>
                  Loan type
                  <select
                    value={loanForm.direction}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        direction: event.target.value,
                      })
                    }
                  >
                    <option value="borrowed">I borrowed money</option>
                    <option value="lent">I lent money</option>
                  </select>
                </label>
                <label>
                  {loanForm.direction === 'borrowed'
                    ? 'Lender name'
                    : 'Borrower name'}
                  <input
                    type="text"
                    value={loanForm.counterpartyName}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        counterpartyName: event.target.value,
                      })
                    }
                    maxLength={100}
                    required
                  />
                </label>
                <label>
                  Principal amount (₹)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={loanForm.amount}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        amount: event.target.value,
                      })
                    }
                    required
                  />
                </label>
                <label>
                  Loan date
                  <input
                    type="date"
                    value={loanForm.date}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        date: event.target.value,
                      })
                    }
                    required
                  />
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    value={loanForm.dueDate}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        dueDate: event.target.value,
                      })
                    }
                    required
                  />
                </label>
                <label>
                  Interest rate (%) · informational
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={loanForm.interestRate}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        interestRate: event.target.value,
                      })
                    }
                    placeholder="Optional"
                  />
                </label>
                <label className="loan-note-field">
                  Notes
                  <textarea
                    value={loanForm.note}
                    onChange={(event) =>
                      setLoanForm({
                        ...loanForm,
                        note: event.target.value,
                      })
                    }
                    maxLength={1000}
                    rows={2}
                    placeholder="Optional details"
                  />
                </label>
                <div className="loan-form-actions">
                  <button
                    type="button"
                    className="text-button secondary"
                    onClick={() => setShowLoanForm(false)}
                    disabled={savingLoan}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="text-button"
                    disabled={savingLoan}
                  >
                    {savingLoan ? 'Saving...' : 'Save loan'}
                  </button>
                </div>
              </form>
            )}

            <div className="loan-summary-grid">
              <article className="summary-card">
                <span>Available balance</span>
                <strong>
                  {availableBalanceReady
                    ? `₹${formatMoney(availableBalance)}`
                    : '—'}
                </strong>
                <small>Cash after recorded loan movements</small>
              </article>
              <article className="summary-card">
                <span>You owe</span>
                <strong>
                  {loansDataReady ? `₹${formatMoney(owedByUser)}` : '—'}
                </strong>
                <small>Outstanding borrowed principal</small>
              </article>
              <article className="summary-card">
                <span>Owed to you</span>
                <strong>
                  {loansDataReady ? `₹${formatMoney(owedToUser)}` : '—'}
                </strong>
                <small>Outstanding lent principal</small>
              </article>
            </div>

            <div className="loan-list-heading">
              <div>
                <h2>Your loans</h2>
                <p>Repayments update outstanding principal and available balance.</p>
              </div>
            </div>

            {loadingLoans && (
              <p className="card-note">Loading loans...</p>
            )}
            {loanLoadError && (
              <div className="error-panel" role="alert">
                <p>{loanLoadError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                >
                  Retry loading
                </button>
              </div>
            )}
            {!loadingLoans && !loanLoadError && loanSummaries.length === 0 && (
              <p className="empty-state">
                No loans recorded yet. Add a loan to track repayments and due dates.
              </p>
            )}

            <div className="loan-list">
              {loanSummaries.map((loan) => {
                const dueLabel = getDueDateLabel(loan.dueDate);
                const repaidPercentage =
                  loan.amount > 0
                    ? (loan.totalRepaid / loan.amount) * 100
                    : 0;

                return (
                  <article className="loan-card" key={loan._id}>
                    <div className="loan-card-heading">
                      <div>
                        <span
                          className={`loan-direction ${loan.direction}`}
                        >
                          {loan.direction === 'borrowed'
                            ? 'Borrowed'
                            : 'Lent'}
                        </span>
                        <h3>{loan.counterpartyName}</h3>
                        <p>
                          {loan.direction === 'borrowed'
                            ? 'Lender'
                            : 'Borrower'}
                          {' · '}Started {parseDate(loan.date).toLocaleDateString('en-IN')}
                        </p>
                      </div>
                      <span className={`loan-status ${loan.status}`}>
                        {loan.status === 'partial'
                          ? 'Partially paid'
                          : loan.status === 'paid'
                            ? 'Paid'
                            : 'Pending'}
                      </span>
                    </div>

                    <div className="loan-card-values">
                      <div>
                        <span>Principal</span>
                        <strong>₹{formatMoney(loan.amount)}</strong>
                      </div>
                      <div>
                        <span>Repaid</span>
                        <strong>₹{formatMoney(loan.totalRepaid)}</strong>
                      </div>
                      <div>
                        <span>Outstanding</span>
                        <strong>₹{formatMoney(loan.outstanding)}</strong>
                      </div>
                    </div>

                    <div className="loan-progress-track">
                      <span
                        style={{
                          width: `${Math.min(repaidPercentage, 100)}%`,
                        }}
                      />
                    </div>

                    <div className="loan-card-footer">
                      <span className={dueLabel.startsWith('Overdue') ? 'due-overdue' : 'due-soon'}>
                        {dueLabel}
                        {' · '}
                        {parseDate(loan.dueDate).toLocaleDateString('en-IN')}
                      </span>
                      {loan.interestRate !== undefined && (
                        <span>{loan.interestRate}% interest · not accrued</span>
                      )}
                    </div>

                    {loan.note && <p className="loan-note">{loan.note}</p>}

                    {loan.outstanding > 0 && repaymentLoanId !== loan._id && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setRepaymentLoanId(loan._id);
                          setRepaymentForm({
                            amount: '',
                            date: formatDateKey(new Date()),
                            note: '',
                          });
                          setLoanFeedback({ type: '', message: '' });
                        }}
                      >
                        Record repayment
                      </button>
                    )}

                    {repaymentLoanId === loan._id && (
                      <form
                        className="repayment-form"
                        onSubmit={handleRepaymentSubmit}
                      >
                        <label>
                          Repayment amount (₹)
                          <input
                            type="number"
                            min="0.01"
                            max={loan.outstanding}
                            step="0.01"
                            value={repaymentForm.amount}
                            onChange={(event) =>
                              setRepaymentForm({
                                ...repaymentForm,
                                amount: event.target.value,
                              })
                            }
                            required
                          />
                        </label>
                        <label>
                          Date
                          <input
                            type="date"
                            value={repaymentForm.date}
                            onChange={(event) =>
                              setRepaymentForm({
                                ...repaymentForm,
                                date: event.target.value,
                              })
                            }
                            required
                          />
                        </label>
                        <label className="repayment-note-field">
                          Note
                          <input
                            type="text"
                            value={repaymentForm.note}
                            onChange={(event) =>
                              setRepaymentForm({
                                ...repaymentForm,
                                note: event.target.value,
                              })
                            }
                            maxLength={1000}
                          />
                        </label>
                        <div className="repayment-form-actions">
                          <button
                            type="button"
                            className="text-button secondary"
                            onClick={() => setRepaymentLoanId(null)}
                            disabled={savingRepayment}
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="text-button"
                            disabled={savingRepayment}
                          >
                            {savingRepayment
                              ? 'Saving...'
                              : 'Save repayment'}
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {activePage === 'Budgets' && (
          <section className="panel budget-panel">
            <div className="panel-heading">
              <div>
                <h3>Budgets</h3>
                <p>Spending limits for {monthLabel}</p>
              </div>

              <div className="budget-page-actions">
                <select
                  className="month-select"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  aria-label="Select budget month"
                >
                  {monthOptions.map((monthOption) => (
                    <option key={monthOption} value={monthOption}>
                      {new Date(
                        Number(monthOption.slice(0, 4)),
                        Number(monthOption.slice(5, 7)) - 1,
                        1
                      ).toLocaleString('en-IN', {
                        month: 'long',
                        year: 'numeric',
                      })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setActivePage('Dashboard')}
                >
                  ← Dashboard
                </button>
              </div>
            </div>

            <form className="budget-form" onSubmit={handleBudgetSubmit}>
              <label>
                Category
                <select
                  value={budgetCategory}
                  onChange={(event) =>
                    setBudgetCategory(event.target.value)
                  }
                >
                  {transactionCategories
                    .filter((category) => category !== 'Salary')
                    .map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Monthly limit (₹)
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={budgetAmount}
                  onChange={(event) => setBudgetAmount(event.target.value)}
                  required
                />
              </label>
              <button type="submit" className="text-button" disabled={savingBudget}>
                {savingBudget ? 'Saving...' : 'Save budget'}
              </button>
            </form>

            {budgetFeedback && (
              <p
                className={`transaction-feedback ${budgetFeedbackType}`}
                role={budgetFeedbackType === 'error' ? 'alert' : 'status'}
              >
                {budgetFeedback}
              </p>
            )}
            {budgetLoadError && (
              <div className="error-panel" role="alert">
                <p>{budgetLoadError}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                >
                  Retry loading
                </button>
              </div>
            )}
            {loadingBudgets && (
              <p className="card-note">Loading budgets...</p>
            )}

            <div className="budget-list">
              {!loadingBudgets && !budgetLoadError && budgets.length === 0 ? (
                <p className="card-note">
                  No budgets are set for {monthLabel} yet.
                </p>
              ) : budgets.map((budget) => {
                const warning = getBudgetStatus(budget);
                const percentage = Math.round(budget.percentage);

                return (
                  <div
                    className="budget-row"
                    key={budget.category}
                  >
                    <div className="budget-meta">
                      <strong>{budget.category}</strong>

                      <span>
                        ₹{formatMoney(budget.spent)} / ₹
                        {formatMoney(budget.limit)}
                      </span>
                      <button
                        type="button"
                        className="budget-delete-button"
                        onClick={() => handleDeleteBudget(budget)}
                        disabled={deletingBudgetId === budget._id}
                      >
                        {deletingBudgetId === budget._id
                          ? 'Deleting...'
                          : 'Delete'}
                      </button>
                    </div>

                    <div className="budget-track">
                      <span
                        style={{
                          width: `${Math.min(
                            percentage,
                            100
                          )}%`,
                          background: budget.color,
                        }}
                      />
                    </div>

                    <p
                      className={`budget-status ${warning.tone}`}
                      role={
                        ['alert', 'reached', 'exceeded'].includes(
                          warning.tone
                        )
                          ? 'alert'
                          : 'status'
                      }
                    >
                      {warning.message}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Profile Page - unchanged */}
        {activePage === 'Profile' && (
          <section className="panel profile-panel">
            <div className="panel-heading">
              <div>
                <h3>My Profile</h3>
                <p>
                  Manage your personal and financial details.
                </p>
              </div>

              <button
                className="text-button"
                onClick={() => setActivePage('Dashboard')}
              >
                ← Back to Dashboard
              </button>
            </div>

            <form
              onSubmit={handleProfileUpdate}
              className="transaction-form"
            >
              <h3>Personal Information</h3>

              <label htmlFor="profile-name">Full Name</label>

              <input
                id="profile-name"
                type="text"
                value={profileData.name}
                onChange={(event) =>
                  setProfileData({
                    ...profileData,
                    name: event.target.value,
                  })
                }
                maxLength="60"
                required
              />

              <label htmlFor="profile-email">
                Email Address
              </label>

              <input
                id="profile-email"
                type="email"
                value={profileData.email}
                disabled
              />

              <h3>Financial Preferences</h3>

              <label htmlFor="profile-currency">
                Preferred Currency
              </label>

              <select
                id="profile-currency"
                value={profileData.currency}
                onChange={(event) =>
                  setProfileData({
                    ...profileData,
                    currency: event.target.value,
                  })
                }
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>

              <label htmlFor="profile-income">
                Monthly Income
              </label>

              <input
                id="profile-income"
                type="number"
                min="0"
                step="0.01"
                value={profileData.monthlyIncome}
                onChange={(event) =>
                  setProfileData({
                    ...profileData,
                    monthlyIncome: event.target.value,
                  })
                }
                required
              />

              {profileMessage && (
                <p
                  role="status"
                  style={{
                    color: profileError ? '#dc2626' : '#16a34a',
                    marginTop: '10px',
                  }}
                >
                  {profileMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={profileSaving}
              >
                {profileSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
