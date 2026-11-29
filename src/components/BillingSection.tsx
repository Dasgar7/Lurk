import React, { useEffect, useState } from "react";
import { Check, CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

type BillingConfig = {
  configured: boolean;
  trialConfigured: boolean;
  environment: "test_mode" | "live_mode";
};

type BillingStatus = {
  plan: string;
  status: string;
  nextBillingDate?: string | null;
  cancelAtNextBillingDate?: boolean;
  trialClaimed?: boolean;
  setupRequired?: boolean;
};

type Plan = "pro-monthly" | "pro-yearly" | "premium-monthly" | "premium-yearly";

const plans = [
  { id: "free", name: "Free", monthly: "$0", yearly: "$0", description: "For trying Lurk", features: ["Core Lurk workspace", "Daily free credits"] },
  { id: "pro", name: "Pro", monthly: "$7.99", yearly: "$59.99", description: "For regular building", features: ["1,500 daily credits", "Pro account access"] },
  { id: "premium", name: "Premium", monthly: "$14.99", yearly: "$119.99", description: "For intensive projects", features: ["3,000 daily credits", "Premium account access"] },
];

export const BillingSection: React.FC = () => {
  const { user, openAuthModal } = useAuth();
  const [config, setConfig] = useState<BillingConfig | null>(null);
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [acceptRecurringTerms, setAcceptRecurringTerms] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = async () => {
    try {
      const [configRes, statusRes] = await Promise.all([
        fetch("/api/billing/config", { credentials: "include", cache: "no-store" }),
        fetch("/api/billing/status", { credentials: "include", cache: "no-store" }),
      ]);
      if (configRes.ok) setConfig(await configRes.json());
      if (statusRes.ok) setStatus(await statusRes.json());
      else setStatus(null);
    } catch {
      setError("Could not load billing details. Please check your connection.");
    }
  };

  useEffect(() => {
    void refresh();
  }, [user?.uid]);

  const startCheckout = async (plan: Plan, startTrial = false) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!acceptRecurringTerms) {
      setError("Please confirm the recurring billing terms first.");
      return;
    }
    setLoadingPlan(plan);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, startTrial, acceptRecurringTerms }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Checkout could not be started.");
      if (typeof payload.checkoutUrl !== "string" || !payload.checkoutUrl.startsWith("https://")) {
        throw new Error("The billing provider returned an invalid checkout link.");
      }
      window.location.assign(payload.checkoutUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed. Please try again.");
    } finally {
      setLoadingPlan(null);
    }
  };

  const activePlan = status?.status === "active" ? status.plan : "free";
  const ready = Boolean(config?.configured);
  const trialAvailable = Boolean(config?.trialConfigured && !status?.trialClaimed && activePlan === "free");

  return (
    <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-5">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-zinc-300" />
            <h2 className="text-sm font-semibold text-white">Plan & billing</h2>
          </div>
          <p className="text-xs text-zinc-400 mt-1">Choose the Lurk plan that fits your projects.</p>
        </div>
        <span className="text-[10px] px-2 py-1 rounded-md border border-zinc-700 text-zinc-400">
          {config?.environment === "live_mode" ? "Live mode" : "Not activated"}
        </span>
      </div>

      <div className="rounded-lg border border-zinc-800 bg-[#0D0D10] p-3.5 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-zinc-400 mt-0.5 shrink-0" />
        <div className="text-xs text-zinc-400 leading-relaxed">
          <span className="text-zinc-200 font-medium">Secure billing setup.</span>{" "}
          Payments can only be activated after the merchant account is verified by a parent or legal guardian and the server credentials are configured. No real charges are enabled by this screen alone.
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="text-xs text-zinc-400">Billing interval</div>
        <div className="flex rounded-lg bg-[#09090B] border border-zinc-800 p-1">
          <button type="button" onClick={() => setPeriod("monthly")} className={`px-3 py-1.5 text-xs rounded-md transition-colors ${period === "monthly" ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-white"}`}>Monthly</button>
          <button type="button" onClick={() => setPeriod("yearly")} className={`px-3 py-1.5 text-xs rounded-md transition-colors ${period === "yearly" ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-white"}`}>Yearly</button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {plans.map((plan) => (
          <div key={plan.id} className={`rounded-xl border p-4 flex flex-col ${activePlan.startsWith(plan.id) && plan.id !== "free" ? "border-zinc-500 bg-zinc-800/30" : "border-zinc-800 bg-[#0D0D10]"}`}>
            <div className="text-sm font-semibold text-white">{plan.name}</div>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight text-white">{period === "monthly" ? plan.monthly : plan.yearly}</span>
              <span className="text-[11px] text-zinc-500">/{period === "monthly" ? "month" : "year"}</span>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">{plan.description}</p>
            <ul className="mt-4 space-y-2 flex-1">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2 text-[11px] text-zinc-400">
                  <Check className="w-3.5 h-3.5 text-zinc-500 shrink-0" />{feature}
                </li>
              ))}
            </ul>
            {plan.id === "free" ? (
              <div className="mt-4 text-center text-xs text-zinc-500 py-2">{activePlan === "free" ? "Current plan" : "Included"}</div>
            ) : (
              <button
                type="button"
                disabled={!ready || loadingPlan !== null}
                onClick={() => void startCheckout((plan.id + "-" + period) as Plan)}
                className="mt-4 w-full rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium py-2.5 transition-colors"
              >
                {loadingPlan === plan.id + "-" + period ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : activePlan === plan.id ? "Current plan" : "Continue"}
              </button>
            )}
          </div>
        ))}
      </div>

      {trialAvailable && (
        <div className="rounded-xl border border-zinc-700 bg-[#0D0D10] p-4 space-y-3">
          <div>
            <div className="text-sm font-semibold text-white">Try Pro free for 30 days</div>
            <p className="text-xs text-zinc-400 mt-1">After the trial, Pro renews at $7.99/month unless cancelled before renewal. A payment method and explicit recurring-payment approval are required at checkout.</p>
          </div>
          <button
            type="button"
            disabled={!ready || loadingPlan !== null}
            onClick={() => void startCheckout("pro-monthly", true)}
            className="rounded-lg bg-white text-black hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2.5 text-xs font-semibold transition-colors"
          >
            {loadingPlan === "pro-monthly" ? "Opening checkout…" : "Start 30-day Pro trial"}
          </button>
        </div>
      )}

      {user && status && (
        <div className="text-xs text-zinc-400 border-t border-zinc-800 pt-3">
          Account status: <span className="text-zinc-200 capitalize">{status.status.replaceAll("_", " ")}</span>
          {status.nextBillingDate ? <span> · Next billing date: {new Date(status.nextBillingDate).toLocaleDateString()}</span> : null}
          {status.cancelAtNextBillingDate ? <span> · Cancels at period end</span> : null}
        </div>
      )}

      <label className="flex items-start gap-2 text-[11px] text-zinc-400 leading-relaxed cursor-pointer">
        <input type="checkbox" checked={acceptRecurringTerms} onChange={(event) => setAcceptRecurringTerms(event.target.checked)} className="mt-0.5 accent-white" />
        <span>I understand that paid plans renew automatically at the displayed price until cancelled. I will review the final price and terms on the secure checkout page before confirming.</span>
      </label>

      {!ready && <p className="text-xs text-zinc-500">Checkout is not available yet. Product IDs, secure server credentials, webhook verification, and guardian merchant verification are still required.</p>}
      {message && <p className="text-xs text-emerald-400">{message}</p>}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </section>
  );
};
