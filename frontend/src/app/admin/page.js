"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./admin.module.css";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:3000";

export default function AdminDashboardPage() {
  const router = useRouter();

  const [token, setToken] = useState("");
  const [adminUser, setAdminUser] = useState(null);
  const [verifying, setVerifying] = useState(true);

  // Account Status Control State
  const [targetMobile, setTargetMobile] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState(null);

  // Transaction Ledger State
  const [filterMobile, setFilterMobile] = useState("");
  const [filterType, setFilterType] = useState("ALL");
  const [transactions, setTransactions] = useState([]);
  const [nextPageToken, setNextPageToken] = useState(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState("");

  // Fetch filtered transactions from GET /admin/transactions
  const fetchTransactions = useCallback(
    async (authToken, { mobile = "", type = "ALL", pageToken = null, append = false } = {}) => {
      setTxLoading(true);
      setTxError("");

      try {
        const params = new URLSearchParams();
        if (mobile.trim()) {
          params.set("mobile", mobile.trim());
        }
        if (type && type !== "ALL") {
          params.set("type", type);
        }
        if (pageToken) {
          params.set("pageToken", pageToken);
        }

        const queryString = params.toString();
        const url = `${API_BASE_URL}/admin/transactions${
          queryString ? `?${queryString}` : ""
        }`;

        const res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });

        const data = await res.json();

        if (res.status === 401 || res.status === 403) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          router.replace("/");
          return;
        }

        if (!res.ok) {
          throw new Error(data.message || "Failed to load transactions");
        }

        setTransactions((prev) =>
          append ? [...prev, ...(data.transactions || [])] : data.transactions || []
        );
        setNextPageToken(data.nextPageToken || null);
      } catch (err) {
        setTxError(err.message || "Error retrieving transactions");
      } finally {
        setTxLoading(false);
      }
    },
    [router]
  );

  // Verify active admin privileges on mount via GET /admin
  useEffect(() => {
    const storedToken = localStorage.getItem("token");
    const storedUserRaw = localStorage.getItem("user");

    if (!storedToken) {
      router.replace("/");
      return;
    }

    let parsedUser = null;
    try {
      parsedUser = storedUserRaw ? JSON.parse(storedUserRaw) : null;
    } catch {
      parsedUser = null;
    }

    if (parsedUser && parsedUser.role !== "admin") {
      router.replace("/dashboard");
      return;
    }

    async function verifyAdmin() {
      try {
        const res = await fetch(`${API_BASE_URL}/admin`, {
          headers: {
            Authorization: `Bearer ${storedToken}`,
          },
        });

        if (!res.ok) {
          router.replace(res.status === 403 ? "/dashboard" : "/");
          return;
        }

        setToken(storedToken);
        setAdminUser(parsedUser);
        setVerifying(false);
        fetchTransactions(storedToken);
      } catch {
        router.replace("/");
      }
    }

    verifyAdmin();
  }, [router, fetchTransactions]);

  // Freeze or unfreeze customer account
  async function handleAccountStatusAction(action) {
    setStatusFeedback(null);

    if (!/^\d{10}$/.test(targetMobile.trim())) {
      setStatusFeedback({
        type: "error",
        text: "Enter a valid 10-digit mobile number.",
      });
      return;
    }

    setStatusLoading(true);

    try {
      const endpoint = action === "FREEZE" ? "/admin/freeze" : "/admin/unfreeze";
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mobile: targetMobile.trim() }),
      });

      const data = await res.json();

      if (!res.ok) {
        setStatusFeedback({
          type: "error",
          text: data.message || "Operation failed.",
        });
        return;
      }

      setStatusFeedback({
        type: "success",
        text: `${data.message} (${data.account.name} — Status: ${data.account.status})`,
      });
    } catch {
      setStatusFeedback({
        type: "error",
        text: "Network error while updating account status.",
      });
    } finally {
      setStatusLoading(false);
    }
  }

  function handleFilterSubmit(e) {
    e.preventDefault();
    if (filterMobile.trim() && !/^\d{10}$/.test(filterMobile.trim())) {
      setTxError("Search mobile number must be exactly 10 digits.");
      return;
    }
    fetchTransactions(token, {
      mobile: filterMobile,
      type: filterType,
      pageToken: null,
      append: false,
    });
  }

  function handleResetFilters() {
    setFilterMobile("");
    setFilterType("ALL");
    fetchTransactions(token, {
      mobile: "",
      type: "ALL",
      pageToken: null,
      append: false,
    });
  }

  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    router.replace("/");
  }

  if (verifying) {
    return (
      <main className={styles.loadingScreen}>
        <p>Verifying administrator session...</p>
      </main>
    );
  }

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>MiniBank Admin Console</h1>
          <p className={styles.subtitle}>
            Signed in as {adminUser?.name || "Administrator"} ({adminUser?.mobile})
          </p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            onClick={() => router.push("/dashboard")}
            className={styles.secondaryBtn}
          >
            Customer View
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className={styles.logoutBtn}
          >
            Logout
          </button>
        </div>
      </header>

      <main className={styles.main}>
        {/* Account Freeze / Unfreeze Panel */}
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Account Status Control</h2>
          <p className={styles.cardDescription}>
            Freeze a compromised account to block deposits and withdrawals, or unfreeze an active customer.
          </p>

          <div className={styles.controlRow}>
            <input
              type="text"
              maxLength={10}
              placeholder="Customer 10-digit mobile"
              value={targetMobile}
              onChange={(e) => setTargetMobile(e.target.value)}
              className={styles.input}
            />
            <button
              type="button"
              disabled={statusLoading}
              onClick={() => handleAccountStatusAction("FREEZE")}
              className={styles.freezeBtn}
            >
              {statusLoading ? "Processing..." : "Freeze Account"}
            </button>
            <button
              type="button"
              disabled={statusLoading}
              onClick={() => handleAccountStatusAction("UNFREEZE")}
              className={styles.unfreezeBtn}
            >
              {statusLoading ? "Processing..." : "Unfreeze Account"}
            </button>
          </div>

          {statusFeedback && (
            <p
              className={
                statusFeedback.type === "error"
                  ? styles.errorBanner
                  : styles.successBanner
              }
            >
              {statusFeedback.text}
            </p>
          )}
        </section>

        {/* Platform-Wide Transactions Ledger */}
        <section className={styles.card}>
          <div className={styles.ledgerHeader}>
            <div>
              <h2 className={styles.cardTitle}>All Platform Transactions</h2>
              <p className={styles.cardDescription}>
                Newest-first ledger across all customer accounts.
              </p>
            </div>
          </div>

          <form onSubmit={handleFilterSubmit} className={styles.filterForm}>
            <input
              type="text"
              maxLength={10}
              placeholder="Filter by 10-digit mobile"
              value={filterMobile}
              onChange={(e) => setFilterMobile(e.target.value)}
              className={styles.input}
            />

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className={styles.select}
            >
              <option value="ALL">All Types</option>
              <option value="DEPOSIT">Deposits Only</option>
              <option value="WITHDRAWAL">Withdrawals Only</option>
            </select>

            <button
              type="submit"
              disabled={txLoading}
              className={styles.primaryBtn}
            >
              Apply Filters
            </button>

            <button
              type="button"
              disabled={txLoading}
              onClick={handleResetFilters}
              className={styles.secondaryBtn}
            >
              Reset
            </button>
          </form>

          {txError && <p className={styles.errorBanner}>{txError}</p>}

          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Mobile</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>New Balance</th>
                  <th>Transaction ID</th>
                </tr>
              </thead>
              <tbody>
                {transactions.length === 0 && !txLoading ? (
                  <tr>
                    <td colSpan={6} className={styles.emptyCell}>
                      No transactions match the current filters.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.transactionId}>
                      <td>{new Date(tx.timestamp).toLocaleString()}</td>
                      <td>{tx.mobile}</td>
                      <td>
                        <span
                          className={
                            tx.type === "DEPOSIT"
                              ? styles.badgeDeposit
                              : styles.badgeWithdrawal
                          }
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td className={styles.amountCell}>
                        ₹{Number(tx.amount).toFixed(2)}
                      </td>
                      <td>₹{Number(tx.newBalance).toFixed(2)}</td>
                      <td className={styles.monoCell}>{tx.transactionId}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {nextPageToken && (
            <div className={styles.paginationRow}>
              <button
                type="button"
                disabled={txLoading}
                onClick={() =>
                  fetchTransactions(token, {
                    mobile: filterMobile,
                    type: filterType,
                    pageToken: nextPageToken,
                    append: true,
                  })
                }
                className={styles.secondaryBtn}
              >
                {txLoading ? "Loading..." : "Load More Transactions"}
              </button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}