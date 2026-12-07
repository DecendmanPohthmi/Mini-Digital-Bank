"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./dashboard.module.css";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

async function apiRequest(path, token, options = {}) {
  if (!API_URL) {
    throw new Error("Backend API URL is not configured.");
  }

  const response = await fetch(`${API_URL.replace(/\/$/, "")}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.message || "Request failed. Please try again.");
  }

  return result;
}

export default function Dashboard() {
  const router = useRouter();

  const [account, setAccount] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [nextPageToken, setNextPageToken] = useState(null);
  const [amount, setAmount] = useState("");
  const [transactionType, setTransactionType] = useState("DEPOSIT");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");

  const logout = useCallback(() => {
    sessionStorage.removeItem("minibank_token");
    sessionStorage.removeItem("minibank_account");
    router.replace("/");
  }, [router]);

  const loadDashboard = useCallback(async () => {
    const token = sessionStorage.getItem("minibank_token");

    if (!token) {
      router.replace("/");
      return;
    }

    try {
      const [accountResult, transactionResult] = await Promise.all([
        apiRequest("/account", token),
        apiRequest("/transactions", token),
      ]);

      setAccount(accountResult.account);
      setTransactions(transactionResult.transactions || []);
      setNextPageToken(transactionResult.nextPageToken || null);

      sessionStorage.setItem(
        "minibank_account",
        JSON.stringify(accountResult.account)
      );
    } catch (error) {
      if (
        error.message.toLowerCase().includes("token") ||
        error.message.toLowerCase().includes("authentication")
      ) {
        logout();
        return;
      }

      setMessage(error.message);
      setMessageType("error");
    } finally {
      setLoading(false);
    }
  }, [logout, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadDashboard();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  async function handleTransaction(event) {
    event.preventDefault();
    setMessage("");

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setMessage("Enter a valid amount greater than zero.");
      setMessageType("error");
      return;
    }

    if (Math.round(numericAmount * 100) !== numericAmount * 100) {
      setMessage("Amount can have a maximum of two decimal places.");
      setMessageType("error");
      return;
    }

    setSubmitting(true);

    try {
      const token = sessionStorage.getItem("minibank_token");

      if (!token) {
        logout();
        return;
      }

      const endpoint =
        transactionType === "DEPOSIT" ? "/deposit" : "/withdraw";

      const result = await apiRequest(endpoint, token, {
        method: "POST",
        body: JSON.stringify({ amount: numericAmount }),
      });

      setAccount((previous) => ({
        ...previous,
        balance: result.account.balance,
      }));

      setAmount("");
      setMessage(result.message || "Transaction completed successfully.");
      setMessageType("success");

      await loadDashboard();
    } catch (error) {
      setMessage(error.message);
      setMessageType("error");
    } finally {
      setSubmitting(false);
    }
  }

  async function loadMoreTransactions() {
    if (!nextPageToken || loadingMore) return;

    setLoadingMore(true);
    setMessage("");

    try {
      const token = sessionStorage.getItem("minibank_token");

      if (!token) {
        logout();
        return;
      }

      const result = await apiRequest(
        `/transactions?pageToken=${encodeURIComponent(nextPageToken)}`,
        token
      );

      setTransactions((previous) => [
        ...previous,
        ...(result.transactions || []),
      ]);

      setNextPageToken(result.nextPageToken || null);
    } catch (error) {
      setMessage(error.message);
      setMessageType("error");
    } finally {
      setLoadingMore(false);
    }
  }

  if (loading) {
    return (
      <main className={styles.loadingPage}>
        <div className={styles.loader} />
        <p>Loading your MiniBank account...</p>
      </main>
    );
  }

  if (!account) {
    return (
      <main className={styles.loadingPage}>
        <p>Unable to load your account.</p>
        <button className={styles.primaryButton} onClick={loadDashboard}>
          Try again
        </button>
        <button className={styles.textButton} onClick={logout}>
          Back to login
        </button>
      </main>
    );
  }

  const accountIsActive = account.status === "ACTIVE";

  return (
    <main className={styles.dashboard}>
      <aside className={styles.sidebar}>
        <Link href="/dashboard" className={styles.brand}>
          <span className={styles.brandIcon}>M</span>
          <span>MiniBank</span>
        </Link>

        <div className={styles.navLabel}>MENU</div>
        <nav className={styles.navigation}>
          <a href="#overview" className={styles.navItemActive}>
            <span>▦</span> Overview
          </a>
          <a href="#transactions" className={styles.navItem}>
            <span>⇄</span> Transactions
          </a>
        </nav>

        <div className={styles.sidebarBottom}>
          <div className={styles.demoNote}>
            <span>◇</span>
            <div>
              <strong>MiniBank Demo</strong>
              <small>Simulated banking application</small>
            </div>
          </div>
          <button className={styles.logoutButton} onClick={logout}>
            <span>↪</span> Sign out
          </button>
        </div>
      </aside>

      <section className={styles.mainContent}>
        <header className={styles.header}>
          <div>
            <span className={styles.headerEyebrow}>CUSTOMER DASHBOARD</span>
            <h1>Overview</h1>
          </div>
          <div className={styles.profile}>
            <div className={styles.avatar}>
              {account.name?.charAt(0)?.toUpperCase() || "U"}
            </div>
            <div className={styles.profileDetails}>
              <strong>{account.name}</strong>
              <span>{account.mobile}</span>
            </div>
          </div>
        </header>

        <div className={styles.welcome}>
          <div>
            <span>YOUR ACCOUNT AT A GLANCE</span>
            <h2>Welcome back, {account.name?.split(" ")[0]}.</h2>
            <p>Here is an overview of your MiniBank account.</p>
          </div>
          <div
            className={`${styles.status} ${
              accountIsActive ? styles.activeStatus : styles.inactiveStatus
            }`}
          >
            <span />
            {account.status}
          </div>
        </div>

        {message && (
          <div
            className={`${styles.message} ${
              messageType === "error" ? styles.errorMessage : styles.successMessage
            }`}
            role="status"
          >
            {message}
          </div>
        )}

        <section id="overview" className={styles.balanceCard}>
          <div className={styles.balanceTop}>
            <span>AVAILABLE BALANCE</span>
            <span className={styles.balanceIcon}>₹</span>
          </div>
          <div className={styles.balanceAmount}>
            {formatCurrency(account.balance)}
          </div>
          <div className={styles.accountNumber}>
            Account ID: <span>{account.accountId}</span>
          </div>
          <div className={styles.balanceFooter}>
            <span>MiniBank Savings Account</span>
            <span>INR · Indian Rupee</span>
          </div>
        </section>

        <section className={styles.detailsGrid}>
          <article className={styles.detailCard}>
            <span className={styles.detailIcon}>▣</span>
            <div>
              <small>Account holder</small>
              <strong>{account.name}</strong>
            </div>
          </article>
          <article className={styles.detailCard}>
            <span className={styles.detailIcon}>☎</span>
            <div>
              <small>Registered mobile</small>
              <strong>{account.mobile}</strong>
            </div>
          </article>
          <article className={styles.detailCard}>
            <span className={styles.detailIcon}>◷</span>
            <div>
              <small>Account created</small>
              <strong>
                {account.createdAt
                  ? new Date(account.createdAt).toLocaleDateString("en-IN")
                  : "Unavailable"}
              </strong>
            </div>
          </article>
        </section>

        <section className={styles.transactionSection}>
          <div className={styles.sectionHeading}>
            <div>
              <span className={styles.sectionEyebrow}>MOVE YOUR MONEY</span>
              <h2>Quick transactions</h2>
            </div>
          </div>

          {!accountIsActive && (
            <div className={styles.readOnlyNotice}>
              Your account is {account.status.toLowerCase()}. Transactions are
              currently disabled. You can still view your balance and history.
            </div>
          )}

          <div className={styles.transactionCard}>
            <div className={styles.transactionTabs}>
              <button
                type="button"
                className={
                  transactionType === "DEPOSIT"
                    ? styles.selectedTab
                    : styles.transactionTab
                }
                onClick={() => {
                  setTransactionType("DEPOSIT");
                  setMessage("");
                }}
                disabled={!accountIsActive}
              >
                + Deposit
              </button>
              <button
                type="button"
                className={
                  transactionType === "WITHDRAWAL"
                    ? styles.selectedTab
                    : styles.transactionTab
                }
                onClick={() => {
                  setTransactionType("WITHDRAWAL");
                  setMessage("");
                }}
                disabled={!accountIsActive}
              >
                − Withdraw
              </button>
            </div>

            <form onSubmit={handleTransaction} className={styles.transactionForm}>
              <label htmlFor="amount">Amount (INR)</label>
              <div className={styles.amountInput}>
                <span>₹</span>
                <input
                  id="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="Enter amount"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  disabled={!accountIsActive || submitting}
                  required
                />
              </div>
              <button
                type="submit"
                className={styles.primaryButton}
                disabled={!accountIsActive || submitting}
              >
                {submitting
                  ? "Processing..."
                  : transactionType === "DEPOSIT"
                    ? "Confirm deposit →"
                    : "Confirm withdrawal →"}
              </button>
            </form>
            <p className={styles.transactionHint}>
              This is a simulated banking application. No real money is
              transferred.
            </p>
          </div>
        </section>

        <section id="transactions" className={styles.historySection}>
          <div className={styles.sectionHeading}>
            <div>
              <span className={styles.sectionEyebrow}>ACCOUNT ACTIVITY</span>
              <h2>Recent transactions</h2>
            </div>
            <span className={styles.transactionCount}>
              {transactions.length} shown
            </span>
          </div>

          <div className={styles.historyCard}>
            {transactions.length === 0 ? (
              <div className={styles.emptyState}>
                <span>▤</span>
                <strong>No transactions yet</strong>
                <p>Your deposits and withdrawals will appear here.</p>
              </div>
            ) : (
              <>
                <div className={styles.tableHeader}>
                  <span>TRANSACTION</span>
                  <span>DATE</span>
                  <span>STATUS</span>
                  <span>AMOUNT</span>
                </div>

                {transactions.map((transaction) => {
                  const isDeposit = transaction.type === "DEPOSIT";

                  return (
                    <div
                      className={styles.transactionRow}
                      key={transaction.transactionId}
                    >
                      <div className={styles.transactionName}>
                        <span
                          className={`${styles.transactionIcon} ${
                            isDeposit ? styles.depositIcon : styles.withdrawIcon
                          }`}
                        >
                          {isDeposit ? "↓" : "↑"}
                        </span>
                        <div>
                          <strong>
                            {isDeposit ? "Deposit" : "Withdrawal"}
                          </strong>
                          <small>
                            ID: {transaction.transactionId?.slice(0, 12)}...
                          </small>
                        </div>
                      </div>

                      <span className={styles.dateCell}>
                        {formatDate(transaction.timestamp)}
                      </span>

                      <span className={styles.successBadge}>
                        {transaction.status}
                      </span>

                      <strong
                        className={
                          isDeposit ? styles.depositAmount : styles.withdrawAmount
                        }
                      >
                        {isDeposit ? "+" : "−"}
                        {formatCurrency(transaction.amount)}
                      </strong>
                    </div>
                  );
                })}
              </>
            )}

            {nextPageToken && (
              <div className={styles.loadMore}>
                <button
                  type="button"
                  className={styles.loadMoreButton}
                  onClick={loadMoreTransactions}
                  disabled={loadingMore}
                >
                  {loadingMore ? "Loading..." : "Load more transactions"}
                </button>
              </div>
            )}
          </div>
        </section>

        <footer className={styles.footer}>
          <span>© 2026 MiniBank</span>
          <span>Simulated banking · Built with Next.js and AWS</span>
        </footer>
      </section>
    </main>
  );
}