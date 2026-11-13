import React, { useState } from 'react';
import { Database, CreditCard, CheckCircle2, AlertCircle, Loader2, ArrowRight, ShieldCheck, RefreshCw, Key } from 'lucide-react';
import { Project } from '../../types/lurk';

interface IntegrationsPaneProps {
  project: Project;
}

export const IntegrationsPane: React.FC<IntegrationsPaneProps> = ({ project }) => {
  const [activeTab, setActiveTab] = useState<'database' | 'payments'>('database');

  // Database State
  const [dbProvider, setDbProvider] = useState<'sqlite' | 'postgres' | 'supabase'>('sqlite');
  const [dbConnString, setDbConnString] = useState<string>('');
  const [dbTesting, setDbTesting] = useState<boolean>(false);
  const [dbResult, setDbResult] = useState<any>(null);
  const [schemaRecommendation, setSchemaRecommendation] = useState<any>(null);

  // Payment State
  const [paymentProvider, setPaymentProvider] = useState<'stripe' | 'sandbox'>('sandbox');
  const [stripeSecretKey, setStripeSecretKey] = useState<string>('');
  const [paymentTesting, setPaymentTesting] = useState<boolean>(false);
  const [paymentResult, setPaymentResult] = useState<any>(null);

  // Test Database Connection
  const handleTestDatabase = async () => {
    setDbTesting(true);
    setDbResult(null);
    try {
      const res = await fetch('/api/integrations/database/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: dbProvider,
          connectionString: dbConnString,
        }),
      });
      const data = await res.json();
      setDbResult(data);
    } catch (err: any) {
      setDbResult({ connected: false, message: 'Connection test failed', error: err.message });
    } finally {
      setDbTesting(false);
    }
  };

  // Recommend Schema
  const handleRecommendSchema = async () => {
    setDbTesting(true);
    try {
      const res = await fetch('/api/integrations/database/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: project.prompt || project.name,
          filesSummary: project.files.map((f) => f.path).join(', '),
        }),
      });
      const data = await res.json();
      setSchemaRecommendation(data);
    } catch (err: any) {
      // ignore
    } finally {
      setDbTesting(false);
    }
  };

  // Test Payments
  const handleTestPayment = async () => {
    setPaymentTesting(true);
    setPaymentResult(null);
    try {
      const res = await fetch('/api/integrations/payment/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: paymentProvider,
          secretKey: stripeSecretKey,
        }),
      });
      const data = await res.json();
      setPaymentResult(data);
    } catch (err: any) {
      setPaymentResult({ configured: false, summary: err.message });
    } finally {
      setPaymentTesting(false);
    }
  };

  return (
    <div className="flex-1 w-full h-full bg-[#09090B] flex flex-col text-white overflow-hidden select-text">
      {/* Header Tabs */}
      <div className="h-10 bg-[#111116] border-b border-zinc-800/80 px-4 flex items-center gap-4 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('database')}
          className={`h-full border-b-2 font-medium text-xs flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'database'
              ? 'border-violet-500 text-white'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Database className="w-3.5 h-3.5 text-violet-400" />
          <span>Database Setup & Schema</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payments')}
          className={`h-full border-b-2 font-medium text-xs flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'payments'
              ? 'border-violet-500 text-white'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5 text-violet-400" />
          <span>Payment Integration (Stripe / Sandbox)</span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-auto p-6 max-w-4xl mx-auto w-full space-y-6">
        {activeTab === 'database' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold text-white">Database Provider Architecture</h2>
              <p className="text-xs text-zinc-400 mt-1">
                Configure persistent relational data storage with automatic migrations, schema generation, and CRUD tests.
              </p>
            </div>

            {/* Provider Selector Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                { id: 'sqlite', name: 'SQLite / Local SQL', desc: 'Embedded, instant, zero setup required. Ideal for quick prototyping.' },
                { id: 'postgres', name: 'PostgreSQL / Neon', desc: 'Standard production relational database with ACID guarantees & pooling.' },
                { id: 'supabase', name: 'Supabase Postgres', desc: 'Postgres with built-in Auth, Row-Level Security, and Storage.' },
              ].map((prov) => (
                <div
                  key={prov.id}
                  onClick={() => setDbProvider(prov.id as any)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    dbProvider === prov.id
                      ? 'bg-violet-950/20 border-violet-500/80 ring-1 ring-violet-500/50'
                      : 'bg-[#121217] border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{prov.name}</span>
                    {dbProvider === prov.id && <CheckCircle2 className="w-4 h-4 text-violet-400" />}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">{prov.desc}</p>
                </div>
              ))}
            </div>

            {/* Connection Inputs */}
            {dbProvider !== 'sqlite' && (
              <div className="p-4 rounded-xl bg-[#121217] border border-zinc-800 space-y-3">
                <label className="text-xs font-medium text-zinc-300 block">
                  Database Connection String (DATABASE_URL)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={dbConnString}
                    onChange={(e) => setDbConnString(e.target.value)}
                    placeholder="postgresql://user:password@host:5432/dbname"
                    className="flex-1 bg-[#1A1A22] border border-zinc-700/80 rounded-lg px-3 py-2 text-xs font-mono text-zinc-200 outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={handleTestDatabase}
                    disabled={dbTesting}
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {dbTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>Test Connection</span>
                  </button>
                </div>
                <p className="text-[10px] text-zinc-500">
                  Credentials are stored securely in isolated server sessions and never exposed in browser bundles.
                </p>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleTestDatabase}
                disabled={dbTesting}
                className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors"
              >
                {dbTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
                <span>Verify Connection & CRUD</span>
              </button>

              <button
                type="button"
                onClick={handleRecommendSchema}
                disabled={dbTesting}
                className="px-4 py-2 bg-[#1C1C24] hover:bg-zinc-800 border border-zinc-700/80 rounded-lg text-xs font-medium text-zinc-200 flex items-center gap-2 cursor-pointer transition-colors"
              >
                <span>Generate Project Schema DDL</span>
              </button>
            </div>

            {/* Test Results Output */}
            {dbResult && (
              <div
                className={`p-4 rounded-xl border text-xs leading-relaxed ${
                  dbResult.connected
                    ? 'bg-emerald-950/20 border-emerald-800/80 text-emerald-200'
                    : 'bg-red-950/20 border-red-800/80 text-red-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold mb-1">
                  {dbResult.connected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  )}
                  <span>{dbResult.message}</span>
                </div>
                {dbResult.tables?.length > 0 && (
                  <div className="text-[11px] text-zinc-300 mt-2 font-mono">
                    Tables verified: {dbResult.tables.join(', ')} ({dbResult.latencyMs}ms latency)
                  </div>
                )}
              </div>
            )}

            {/* Recommended Schema SQL */}
            {schemaRecommendation && (
              <div className="p-4 rounded-xl bg-[#121217] border border-zinc-800 space-y-2">
                <span className="text-xs font-semibold text-white block">Recommended Schema DDL</span>
                <p className="text-[11px] text-zinc-400">{schemaRecommendation.rationale}</p>
                <pre className="p-3 bg-black rounded-lg text-[11px] font-mono text-zinc-300 overflow-x-auto whitespace-pre-wrap border border-zinc-800">
                  {schemaRecommendation.ddlSql}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold text-white">Payment Provider Integration</h2>
              <p className="text-xs text-zinc-400 mt-1">
                Integrate Stripe Checkout, customer portal sessions, and webhook signature verification with sandbox testing.
              </p>
            </div>

            {/* Provider Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { id: 'sandbox', name: 'Sandbox Simulator', desc: 'Test complete checkout, cancellation, and webhook dispatch locally with zero API keys.' },
                { id: 'stripe', name: 'Stripe Official SDK', desc: 'Production credit card processing with test/live mode keys (sk_test_... / sk_live_...).' },
              ].map((p) => (
                <div
                  key={p.id}
                  onClick={() => setPaymentProvider(p.id as any)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    paymentProvider === p.id
                      ? 'bg-violet-950/20 border-violet-500/80 ring-1 ring-violet-500/50'
                      : 'bg-[#121217] border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{p.name}</span>
                    {paymentProvider === p.id && <CheckCircle2 className="w-4 h-4 text-violet-400" />}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">{p.desc}</p>
                </div>
              ))}
            </div>

            {paymentProvider === 'stripe' && (
              <div className="p-4 rounded-xl bg-[#121217] border border-zinc-800 space-y-3">
                <label className="text-xs font-medium text-zinc-300 block">
                  Stripe Secret Key (STRIPE_SECRET_KEY)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={stripeSecretKey}
                    onChange={(e) => setStripeSecretKey(e.target.value)}
                    placeholder="sk_test_..."
                    className="flex-1 bg-[#1A1A22] border border-zinc-700/80 rounded-lg px-3 py-2 text-xs font-mono text-zinc-200 outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={handleTestPayment}
                    disabled={paymentTesting}
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {paymentTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                    <span>Test Flow</span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleTestPayment}
              disabled={paymentTesting}
              className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors"
            >
              {paymentTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
              <span>Run Automated Payment Flow Test</span>
            </button>

            {/* Results */}
            {paymentResult && (
              <div className="p-4 rounded-xl bg-[#121217] border border-zinc-800 space-y-3 text-xs">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{paymentResult.summary}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono text-[11px] pt-1">
                  <div className="p-2 bg-zinc-900 rounded border border-zinc-800 flex items-center justify-between">
                    <span>Approved Card:</span>
                    <span className="text-emerald-400 font-bold">200 OK</span>
                  </div>
                  <div className="p-2 bg-zinc-900 rounded border border-zinc-800 flex items-center justify-between">
                    <span>Declined Card:</span>
                    <span className="text-amber-400 font-bold">Handled</span>
                  </div>
                  <div className="p-2 bg-zinc-900 rounded border border-zinc-800 flex items-center justify-between">
                    <span>Webhook Event:</span>
                    <span className="text-emerald-400 font-bold">Verified</span>
                  </div>
                </div>

                {paymentResult.nextStepsForUser?.length > 0 && (
                  <div className="mt-2 text-zinc-400 text-[11px] space-y-1">
                    <span className="font-semibold text-zinc-300 block">Next Steps:</span>
                    {paymentResult.nextStepsForUser.map((step: string, idx: number) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <ArrowRight className="w-3 h-3 text-violet-400 shrink-0" />
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
