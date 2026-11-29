import DodoPayments from "dodopayments";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

export type LurkPaidPlan = "pro-monthly" | "pro-yearly" | "premium-monthly" | "premium-yearly";

const productEnv: Record<LurkPaidPlan, string> = {
  "pro-monthly": "DODO_PRO_MONTHLY_PRODUCT_ID",
  "pro-yearly": "DODO_PRO_YEARLY_PRODUCT_ID",
  "premium-monthly": "DODO_PREMIUM_MONTHLY_PRODUCT_ID",
  "premium-yearly": "DODO_PREMIUM_YEARLY_PRODUCT_ID",
};

export const LURK_PLANS = {
  free: { name: "Free", monthly: 0, yearly: 0 },
  pro: { name: "Pro", monthly: 799, yearly: 5999 },
  premium: { name: "Premium", monthly: 1499, yearly: 11999 },
} as const;

export function getDodoEnvironment(): "test_mode" | "live_mode" {
  return process.env.DODO_PAYMENTS_ENVIRONMENT === "live_mode" ? "live_mode" : "test_mode";
}

export function getDodoClient(): DodoPayments | null {
  const bearerToken = (process.env.DODO_PAYMENTS_API_KEY || "").trim();
  if (!bearerToken) return null;
  return new DodoPayments({
    bearerToken,
    environment: getDodoEnvironment(),
    ...(process.env.DODO_PAYMENTS_WEBHOOK_KEY
      ? { webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY.trim() }
      : {}),
  });
}

export function getBillingDb() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return null;
  try {
    const serviceAccount = JSON.parse(raw);
    if (typeof serviceAccount.private_key === "string") {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
    }
    const app =
      getApps().find((candidate) => candidate.name === "lurk-billing-admin") ||
      initializeApp(
        { credential: cert(serviceAccount) },
        "lurk-billing-admin"
      );
    return getFirestore(app);
  } catch (error) {
    console.error("[Billing] Firebase Admin configuration is invalid:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

export function getProductId(plan: LurkPaidPlan): string {
  return (process.env[productEnv[plan]] || "").trim();
}

export function isBillingConfigured(): boolean {
  return Boolean(
    getDodoClient() &&
    getBillingDb() &&
    process.env.DODO_PAYMENTS_WEBHOOK_KEY &&
    Object.values(productEnv).every((key) => Boolean((process.env[key] || "").trim()))
  );
}

export function isTrialConfigured(): boolean {
  return Boolean(
    getDodoClient() &&
    getBillingDb() &&
    process.env.DODO_PAYMENTS_WEBHOOK_KEY &&
    (process.env.DODO_PRO_TRIAL_PRODUCT_ID || "").trim()
  );
}

export async function getDailyCreditLimit(uid: string, fallback: number): Promise<number> {
  const db = getBillingDb();
  if (!db) return Math.max(1, Number(process.env.FREE_DAILY_CREDITS) || fallback);
  try {
    const snap = await db.doc("users/" + uid + "/private/billing").get();
    const billing = snap.exists ? snap.data() || {} : {};
    const active = billing.status === "active";
    const plan = active ? String(billing.plan || "") : "";
    if (plan.startsWith("premium-")) {
      return Math.max(1, Number(process.env.PREMIUM_DAILY_CREDITS) || 3000);
    }
    if (plan.startsWith("pro-")) {
      return Math.max(1, Number(process.env.PRO_DAILY_CREDITS) || 1500);
    }
  } catch (error) {
    console.warn("[Billing] Could not read subscription entitlement; applying Free limits.");
  }
  return Math.max(1, Number(process.env.FREE_DAILY_CREDITS) || fallback);
}
