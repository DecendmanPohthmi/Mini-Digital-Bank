"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function Home() {
  const router = useRouter();
  const [isLogin, setIsLogin] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    password: "",
  });

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
    setMessage("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");

    if (!/^[0-9]{10}$/.test(form.mobile)) {
      setMessage("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (form.password.length < 8) {
      setMessage("Password must contain at least 8 characters.");
      return;
    }

    if (!isLogin && !form.name.trim()) {
      setMessage("Please enter your full name.");
      return;
    }

    setLoading(true);

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL;

      if (!apiUrl) {
        throw new Error("Backend API URL is not configured.");
      }

      const endpoint = isLogin ? "/login" : "/register";
      const response = await fetch(
        `${apiUrl.replace(/\/$/, "")}${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isLogin
              ? { mobile: form.mobile, password: form.password }
              : {
                  name: form.name.trim(),
                  mobile: form.mobile,
                  password: form.password,
                }
          ),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Something went wrong.");
      }

      if (isLogin) {
        if (!result.token || !result.account) {
          throw new Error("The server returned an incomplete login response.");
        }

        sessionStorage.setItem("minibank_token", result.token);
        sessionStorage.setItem(
          "minibank_account",
          JSON.stringify(result.account)
        );

        router.push("/dashboard");
      } else {
        setMessage("Account created successfully. You can now log in.");
        setIsLogin(true);
        setForm((previous) => ({ ...previous, password: "" }));
      }
    } catch (error) {
      setMessage(error.message || "Unable to connect to the server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <nav className="topbar">
        <Link className="brand" href="/">
          <span className="brand-icon">M</span>
          <span>MiniBank</span>
        </Link>
        <span className="secure-label">
          <span className="secure-dot" />
          Secure digital banking
        </span>
      </nav>

      <section className="auth-layout">
        <div className="welcome-panel">
          <div className="eyebrow">BANKING, SIMPLIFIED</div>
          <h1>
            Your money.
            <br />
            Your control.
            <br />
            <span>One simple place.</span>
          </h1>
          <p>
            A simpler way to manage your account, track transactions, and stay
            in control of your money.
          </p>

          <div className="feature-list">
            <div className="feature">
              <span className="feature-icon">↗</span>
              <div>
                <strong>Easy transactions</strong>
                <small>Manage deposits and withdrawals.</small>
              </div>
            </div>
            <div className="feature">
              <span className="feature-icon">▤</span>
              <div>
                <strong>Clear transaction history</strong>
                <small>Keep track of your account activity.</small>
              </div>
            </div>
            <div className="feature">
              <span className="feature-icon">◇</span>
              <div>
                <strong>Account security</strong>
                <small>Protected access to your account.</small>
              </div>
            </div>
          </div>

          <div className="welcome-footer">
            Simple banking for everyday life.
          </div>
        </div>

        <div className="form-panel">
          <div className="form-card">
            <div className="form-heading">
              <span className="form-kicker">
                {isLogin ? "WELCOME BACK" : "GET STARTED"}
              </span>
              <h2>{isLogin ? "Sign in to MiniBank" : "Create your account"}</h2>
              <p>
                {isLogin
                  ? "Enter your details to access your account."
                  : "Fill in your details to open your MiniBank account."}
              </p>
            </div>

            <div className="tab-switch">
              <button
                type="button"
                className={isLogin ? "tab active" : "tab"}
                onClick={() => {
                  setIsLogin(true);
                  setMessage("");
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                className={!isLogin ? "tab active" : "tab"}
                onClick={() => {
                  setIsLogin(false);
                  setMessage("");
                }}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleSubmit} className="auth-form">
              {!isLogin && (
                <label>
                  Full name
                  <input
                    type="text"
                    name="name"
                    placeholder="Enter your full name"
                    value={form.name}
                    onChange={handleChange}
                    maxLength={80}
                    required
                  />
                </label>
              )}

              <label>
                Mobile number
                <input
                  type="tel"
                  name="mobile"
                  placeholder="10-digit mobile number"
                  value={form.mobile}
                  onChange={handleChange}
                  maxLength={10}
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                />
              </label>

              <label>
                Password
                <div className="password-wrap">
                  <input
                    type={showPassword ? "text" : "password"}
                    name="password"
                    placeholder="At least 8 characters"
                    value={form.password}
                    onChange={handleChange}
                    autoComplete={
                      isLogin ? "current-password" : "new-password"
                    }
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </label>

              {message && (
                <div className="form-message" role="status">
                  {message}
                </div>
              )}

              <button
                type="submit"
                className="submit-button"
                disabled={loading}
              >
                {loading
                  ? "Please wait..."
                  : isLogin
                    ? "Sign in to your account →"
                    : "Create account →"}
              </button>
            </form>

            <p className="form-switch">
              {isLogin ? "New to MiniBank?" : "Already have an account?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setIsLogin(!isLogin);
                  setMessage("");
                }}
              >
                {isLogin ? "Create an account" : "Sign in"}
              </button>
            </p>

            <div className="security-note">
              <span>◇</span>
              Your account information is securely handled.
            </div>
          </div>
        </div>
      </section>

      <footer className="page-footer">
        <span>© 2026 MiniBank. Simulated banking application.</span>
        <span>Built with Next.js and AWS</span>
      </footer>
    </main>
  );
}