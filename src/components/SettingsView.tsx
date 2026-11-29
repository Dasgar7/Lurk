import React, { useState, useEffect, useMemo } from 'react';
import {
  RotateCcw,
  Download,
  CheckCircle2,
  XCircle,
  Loader2,
  KeyRound,
  Activity,
  Compass,
  Sparkles,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { WorkspaceSettings, Project, AIProviderStatus } from '../types/lurk';
import {
  CatalogModel,
  DiscoverResult,
  getAllProviders,
  refreshDiscoveredModels,
} from '../data/modelCatalog';
import {
  ModelHealthMap,
  ModelHealthState,
  readModelHealth,
  writeModelHealth,
} from '../data/modelHealth';
import { ProviderLogo } from './ModelLogos';
import { useAuth } from '../contexts/AuthContext';
import { GoogleLogo, GitHubLogo } from './AuthModal';
import { BillingSection } from './BillingSection';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  onUpdateSettings: (next: WorkspaceSettings) => void;
  projects: Project[];
  onResetWorkspace: () => void;
  onLoadReactDemoProject?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  projects,
  onResetWorkspace,
  onLoadReactDemoProject,
}) => {
  const {
    user,
    authActionLoading,
    error: authError,
    signInWithGoogle,
    signInWithGithub,
    signOut,
  } = useAuth();
  const [providerStatus, setProviderStatus] = useState<AIProviderStatus>({
    provider: 'Google Gemini',
    model: 'gemini-2.5-flash',
    endpoint: 'https://generativelanguage.googleapis.com',
    connected: true,
    hasKey: true,
    maskedKey: '••••••••••••',
    lastTestedAt: null,
  });
  const [isEditingKey, setIsEditingKey] = useState<boolean>(false);
  const [keyInput, setKeyInput] = useState<string>('');
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [isCheckingModels, setIsCheckingModels] = useState<boolean>(false);
  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [discoverSummary, setDiscoverSummary] =
    useState<DiscoverResult | null>(null);
  const [catalogVersion, setCatalogVersion] = useState<number>(0);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);

  const [checkProgress, setCheckProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [modelHealth, setModelHealth] = useState<ModelHealthMap>(() =>
    readModelHealth()
  );
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    message: string;
    warning?: string;
    modelFound?: boolean;
    timeToFirstTokenMs?: number | null;
    timeToFirstContentMs?: number | null;
    latencyMs?: number;
    finishReason?: string;
    reasoningChars?: number;
    hasMetrics?: boolean;
  } | null>(null);

  const allProviders = useMemo(() => getAllProviders(), [catalogVersion]);
  const allCatalogModels: CatalogModel[] = useMemo(
    () => allProviders.flatMap((p) => p.models),
    [allProviders]
  );

  const fetchProviderStatus = async () => {
    try {
      const res = await fetch('/api/provider/status');
      if (res.ok) {
        const data = await res.json();
        setProviderStatus(data);
      }
    } catch {}
  };

  useEffect(() => {
    fetchProviderStatus();
  }, []);

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    try {
      const res = await fetch('/api/provider/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      if (res.ok) {
        const data = await res.json();
        setProviderStatus(data);
        setKeyInput('');
        setIsEditingKey(false);
        setTestFeedback({
          ok: true,
          message: 'API key stored securely on server.',
        });
      }
    } catch {
      setTestFeedback({
        ok: false,
        message: 'Could not save API key.',
      });
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestFeedback(null);
    try {
      const res = await fetch('/api/provider/test', {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setProviderStatus((prev) => ({ ...prev, connected: true }));
        setTestFeedback({
          ok: true,
          message: data.message || 'Connection verified with AI provider.',
          warning: data.warning,
          modelFound: Boolean(data.modelFound),
          timeToFirstTokenMs: data.timeToFirstTokenMs ?? null,
          timeToFirstContentMs: data.timeToFirstContentMs ?? null,
          latencyMs: data.latencyMs,
          finishReason: data.finish_reason ?? data.finishReason,
          reasoningChars: data.reasoningChars ?? 0,
          hasMetrics: true,
        });
      } else {
        setProviderStatus((prev) => ({ ...prev, connected: false }));
        setTestFeedback({
          ok: false,
          message: data.error || data.message || 'Connection test failed.',
          modelFound: data.modelFound,
          timeToFirstTokenMs: data.timeToFirstTokenMs ?? null,
          timeToFirstContentMs: data.timeToFirstContentMs ?? null,
          latencyMs: data.latencyMs,
          finishReason: data.finish_reason ?? data.finishReason,
          reasoningChars: data.reasoningChars ?? 0,
          hasMetrics: data.latencyMs !== undefined,
        });
      }
    } catch (err: unknown) {
      setTestFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Network error testing AI provider endpoint.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleDiscoverModels = async () => {
    if (isDiscovering || isCheckingModels) return;
    setIsDiscovering(true);
    setDiscoverSummary(null);
    try {
      const res = await refreshDiscoveredModels(true);
      setDiscoverSummary(res);
      setCatalogVersion((v) => v + 1);
    } finally {
      setIsDiscovering(false);
    }
  };

  const runPingSequence = async (modelsToPing: CatalogModel[]) => {
    if (isCheckingModels || isDiscovering) return;
    setIsCheckingModels(true);
    const total = modelsToPing.length;
    setCheckProgress({ completed: 0, total });
    const nextHealth: ModelHealthMap = {
      ...readModelHealth(),
      ...modelHealth,
    };

    try {
      for (let i = 0; i < modelsToPing.length; i++) {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1600));
        }
        const model = modelsToPing[i];
        const t0 = Date.now();
        let state: ModelHealthState = 'unknown';
        let ms = 0;
        let message = '';

        try {
          const res = await fetch('/api/models/ping', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ modelId: model.id }),
          });
          const data = await res.json();
          state =
            data.state === 'ok' ||
            data.state === 'unavailable' ||
            data.state === 'limited' ||
            data.state === 'unknown'
              ? data.state
              : res.ok && data.ok
              ? 'ok'
              : 'unknown';
          ms = typeof data.ms === 'number' ? data.ms : Date.now() - t0;
          message = typeof data.message === 'string' ? data.message : '';
        } catch (err: unknown) {
          state = 'unknown';
          ms = Date.now() - t0;
          message = err instanceof Error ? err.message : 'Network error';
        }

        nextHealth[model.id] = {
          state,
          checkedAt: Date.now(),
          ms,
          message,
        };
        writeModelHealth(nextHealth);
        setModelHealth({ ...nextHealth });
        setCheckProgress({ completed: i + 1, total });
      }
    } finally {
      setIsCheckingModels(false);
    }
  };

  const handleCheckNvidiaModels = async () => {
    const targets = allCatalogModels.filter((m) => m.via === 'nvidia');
    await runPingSequence(targets);
  };

  const handleCheckNewOnly = async () => {
    const targets = allCatalogModels.filter((m) => {
      if (m.via !== 'nvidia') return false;
      const entry = modelHealth[m.id];
      if (!entry || !entry.checkedAt) return true;
      return Date.now() - entry.checkedAt > 24 * 60 * 60 * 1000;
    });
    await runPingSequence(targets);
  };

  const handleTestOpenRouterModel = async (modelId: string) => {
    if (testingModelId) return;
    let confirmed = false;
    try {
      confirmed = window.confirm(
        'This uses 1 of your free daily requests. Continue?'
      );
    } catch {
      confirmed = true;
    }
    if (!confirmed) return;

    setTestingModelId(modelId);
    const t0 = Date.now();
    try {
      const res = await fetch('/api/models/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelId, confirm: true }),
      });
      const data = await res.json();
      const state: ModelHealthState =
        data.state === 'ok' ||
        data.state === 'unavailable' ||
        data.state === 'limited' ||
        data.state === 'unknown'
          ? data.state
          : res.ok && data.ok
          ? 'ok'
          : 'unknown';
      const ms = typeof data.ms === 'number' ? data.ms : Date.now() - t0;
      const message = typeof data.message === 'string' ? data.message : '';
      const nextHealth = {
        ...readModelHealth(),
        ...modelHealth,
        [modelId]: {
          state,
          checkedAt: Date.now(),
          ms,
          message,
        },
      };
      writeModelHealth(nextHealth);
      setModelHealth(nextHealth);
    } catch (err: unknown) {
      const nextHealth = {
        ...readModelHealth(),
        ...modelHealth,
        [modelId]: {
          state: 'unknown' as const,
          checkedAt: Date.now(),
          ms: Date.now() - t0,
          message: err instanceof Error ? err.message : 'Network error',
        },
      };
      writeModelHealth(nextHealth);
      setModelHealth(nextHealth);
    } finally {
      setTestingModelId(null);
    }
  };

  const handleExportWorkspace = () => {
    const payload = JSON.stringify(
      { exportedAt: new Date().toISOString(), projects, settings },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lurk-workspace-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-[#09090B]">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="pb-6 border-b border-zinc-800/80">
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Settings
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Configure Lurk’s AI Provider, agent execution speed, code editor, and
            local workspace.
          </p>
        </header>

        {/* 0. ACCOUNT (GOOGLE & GITHUB AUTH) */}
        <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-zinc-800/80">
            <div>
              <h2 className="text-sm font-semibold text-white">Account</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Sign in with Google or GitHub
              </p>
            </div>
            {user && (
              <span className="text-xs font-mono text-emerald-400">
                {user.providerId === 'github.com'
                  ? 'GitHub'
                  : user.providerId === 'google.com'
                  ? 'Google'
                  : 'Signed in'}
              </span>
            )}
          </div>

          {authError && (
            <div className="text-xs px-3 py-2 rounded-lg bg-red-950/40 border border-red-900/60 text-red-300">
              {authError}
            </div>
          )}

          {user ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User avatar'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full border border-zinc-700 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-white shrink-0">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {user.displayName || 'Developer'}
                  </div>
                  <div className="text-xs text-zinc-400 truncate">
                    {user.email || 'Signed in account'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-white transition-colors cursor-pointer self-start sm:self-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={authActionLoading !== null}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-700/80 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {authActionLoading === 'google' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GoogleLogo className="w-3.5 h-3.5" />
                )}
                <span>Continue with Google</span>
              </button>
              <button
                type="button"
                onClick={() => void signInWithGithub()}
                disabled={authActionLoading !== null}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-700/80 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {authActionLoading === 'github' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitHubLogo className="w-3.5 h-3.5" />
                )}
                <span>Continue with GitHub</span>
              </button>
            </div>
          )}
        </section>

        <BillingSection />

        {/* 1. AI PROVIDER CONFIGURATION (KIMI K3) */}
        <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-800/80">
            <div>
              <h2 className="text-sm font-semibold text-white">AI Provider</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Autonomous coding & project builder model configuration
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              {providerStatus.connected ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Connected</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <XCircle className="w-4 h-4" />
                  <span>Not connected</span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-zinc-400 mb-1">AI Provider</div>
              <div className="text-white font-semibold text-sm">
                {providerStatus.provider}
              </div>
              <div className="text-zinc-500 font-mono text-[11px] mt-0.5">
                {providerStatus.model}
              </div>
            </div>

            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-zinc-400 mb-1">API Status</div>
              <div className="text-white font-semibold text-sm">
                {providerStatus.connected ? 'Connected' : 'Not connected'}
              </div>
              <div className="text-zinc-500 font-mono text-[11px] mt-0.5 truncate">
                {providerStatus.endpoint.replace(/^https?:\/\//, '').split('/')[0]}
              </div>
            </div>

            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-zinc-400 mb-1">API Key</div>
              <div className="text-white font-mono text-sm tracking-widest">
                {providerStatus.hasKey ? '••••••••••••' : 'Not set'}
              </div>
              <div className="text-zinc-500 text-[11px] mt-0.5">
                Stored server-side
              </div>
            </div>
          </div>

          {isEditingKey && (
            <form
              onSubmit={handleSaveApiKey}
              className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <input
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Enter Kimi K3 API key (nvapi-…)"
                autoComplete="off"
                className="flex-1 bg-[#09090B] border border-zinc-700 focus:border-violet-500 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Save Key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingKey(false);
                    setKeyInput('');
                  }}
                  className="px-3 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {testFeedback && (
            <div
              className={`text-xs font-mono px-3 py-2.5 rounded-lg border space-y-1.5 ${
                testFeedback.ok
                  ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                  : 'bg-red-950/30 border-red-800/60 text-red-300'
              }`}
            >
              <div className="break-words whitespace-pre-wrap">
                {testFeedback.message}
              </div>
              {testFeedback.warning && (
                <div className="text-amber-300 break-words whitespace-pre-wrap">
                  Warning: {testFeedback.warning}
                </div>
              )}
              {testFeedback.hasMetrics && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 pt-1 border-t border-white/10 text-[11px] text-zinc-300">
                  <div>
                    modelFound:{' '}
                    <span className="text-white">
                      {testFeedback.modelFound ? 'yes' : 'no'}
                    </span>
                  </div>
                  <div>
                    timeToFirstTokenMs:{' '}
                    <span className="text-white">
                      {testFeedback.timeToFirstTokenMs !== null &&
                      testFeedback.timeToFirstTokenMs !== undefined
                        ? `${testFeedback.timeToFirstTokenMs}ms`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    timeToFirstContentMs:{' '}
                    <span className="text-white">
                      {testFeedback.timeToFirstContentMs !== null &&
                      testFeedback.timeToFirstContentMs !== undefined
                        ? `${testFeedback.timeToFirstContentMs}ms`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    total latency:{' '}
                    <span className="text-white">
                      {testFeedback.latencyMs !== undefined
                        ? `${testFeedback.latencyMs}ms`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    finish_reason:{' '}
                    <span className="text-white">
                      {testFeedback.finishReason || '—'}
                    </span>
                  </div>
                  <div>
                    reasoningChars:{' '}
                    <span className="text-white">
                      {testFeedback.reasoningChars ?? 0}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsEditingKey(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {providerStatus.hasKey ? 'Replace API key' : 'Add API key'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-white transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isTesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5" />
              )}
              <span>{isTesting ? 'Testing…' : 'Test connection'}</span>
            </button>
          </div>
        </section>

        {/* 2. Agent Effort */}
        <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white">Agent Effort</h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Controls how thoroughly Lurk plans, steps through tasks, and
                streams file operations — similar to effort settings in Codex &
                Claude Code.
              </p>
            </div>
            <div className="text-right shrink-0 pt-0.5">
              <div className="text-sm font-medium text-white capitalize tracking-tight">
                {settings.agentSpeed === 'detailed' ? 'Thorough' : settings.agentSpeed}
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                {settings.agentSpeed === 'fast' && 'Snappy pacing'}
                {settings.agentSpeed === 'balanced' && 'Recommended'}
                {settings.agentSpeed === 'detailed' && 'Careful & thorough'}
              </div>
            </div>
          </div>

          <div className="pt-1">
            <div className="relative">
              {/* Electric blue capsule track with step dots and white thumb matching screenshot */}
              <div
                className="relative w-full h-[22px] bg-[#2E2E36] rounded-full overflow-hidden select-none flex items-center"
                style={{
                  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.4)',
                }}
              >
                {/* Vibrant Electric Blue active portion */}
                <div
                  className="absolute top-0 bottom-0 left-0 bg-[#2F80ED] rounded-full transition-all duration-150"
                  style={{
                    width:
                      settings.agentSpeed === 'fast'
                        ? '16%'
                        : settings.agentSpeed === 'detailed'
                        ? '84%'
                        : '50%',
                  }}
                />

                {/* Step Dots: Fast (16%), Balanced (50%), Thorough (84%) */}
                {[
                  { pos: 16, key: 'fast' },
                  { pos: 50, key: 'balanced' },
                  { pos: 84, key: 'detailed' },
                ].map((item) => {
                  const currentKey = settings.agentSpeed;
                  const isCurrent = currentKey === item.key;
                  const isBefore =
                    (item.key === 'fast' && (currentKey === 'balanced' || currentKey === 'detailed')) ||
                    (item.key === 'balanced' && currentKey === 'detailed');

                  if (isCurrent) return null;

                  return (
                    <div
                      key={item.key}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-colors duration-150"
                      style={{ left: `${item.pos}%` }}
                    >
                      <div
                        className={`w-1.5 h-1.5 rounded-full ${
                          isBefore
                            ? 'bg-blue-100/70 shadow-[0_0_2px_rgba(255,255,255,0.8)]'
                            : 'bg-zinc-500/70'
                        }`}
                      />
                    </div>
                  );
                })}

                {/* Crisp White Circular Thumb */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-all duration-150"
                  style={{
                    left:
                      settings.agentSpeed === 'fast'
                        ? '16%'
                        : settings.agentSpeed === 'detailed'
                        ? '84%'
                        : '50%',
                  }}
                >
                  <div className="w-5 h-5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.5),0_0_0_1px_rgba(0,0,0,0.06)]" />
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={2}
                step={1}
                value={
                  settings.agentSpeed === 'fast'
                    ? 0
                    : settings.agentSpeed === 'detailed'
                    ? 2
                    : 1
                }
                onChange={(e) => {
                  const map = ['fast', 'balanced', 'detailed'] as const;
                  onUpdateSettings({
                    ...settings,
                    agentSpeed: map[Number(e.target.value)],
                  });
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                aria-label="Agent effort"
              />
            </div>
            <div className="flex justify-between mt-2.5 px-0.5 text-[11px] font-medium select-none">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, agentSpeed: 'fast' })
                }
                className={`transition-colors cursor-pointer ${
                  settings.agentSpeed === 'fast'
                    ? 'text-violet-400'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Fast
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, agentSpeed: 'balanced' })
                }
                className={`transition-colors cursor-pointer ${
                  settings.agentSpeed === 'balanced'
                    ? 'text-violet-400'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Balanced
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, agentSpeed: 'detailed' })
                }
                className={`transition-colors cursor-pointer ${
                  settings.agentSpeed === 'detailed'
                    ? 'text-violet-400'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                Thorough
              </button>
            </div>
          </div>
        </section>

        {/* 3. Automation & Editor */}
        <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-4">
          <div className="pb-3 border-b border-zinc-800/80">
            <h3 className="text-sm font-semibold text-white">
              Automation & Editor
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Configure automatic error healing, live preview, and code viewer preferences.
            </p>
          </div>

          <div className="space-y-4 divide-y divide-zinc-800/50">
            {/* Auto-Repair Errors */}
            <div className="flex items-center justify-between pt-1">
              <div className="pr-4">
                <div className="text-xs font-medium text-white">
                  Auto-Repair Code Errors
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Automatically invoke self-healing passes on syntax and runtime errors during builds.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    autoRepairErrors: !settings.autoRepairErrors,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  settings.autoRepairErrors ? 'bg-violet-600' : 'bg-zinc-800'
                }`}
                role="switch"
                aria-checked={settings.autoRepairErrors}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    settings.autoRepairErrors ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Auto-Run Preview */}
            <div className="flex items-center justify-between pt-3">
              <div className="pr-4">
                <div className="text-xs font-medium text-white">
                  Auto-Run Live Preview
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Automatically refresh and hot-reload the Sandpack preview when files change.
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    autoRunPreview: !settings.autoRunPreview,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  settings.autoRunPreview ? 'bg-violet-600' : 'bg-zinc-800'
                }`}
                role="switch"
                aria-checked={settings.autoRunPreview}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    settings.autoRunPreview ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Code Editor Font Size */}
            <div className="flex items-center justify-between pt-3">
              <div className="pr-4">
                <div className="text-xs font-medium text-white">
                  Editor Font Size
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Font size used in the Monaco/code inspection panel.
                </div>
              </div>
              <div className="flex items-center gap-1 bg-[#09090B] border border-zinc-800 p-1 rounded-lg">
                {[12, 13, 14, 15, 16].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        editorFontSize: size,
                      })
                    }
                    className={`px-2 py-0.5 text-xs rounded transition-colors cursor-pointer ${
                      settings.editorFontSize === size
                        ? 'bg-violet-600 text-white font-medium shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {size}px
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Workspace & Data Management */}
        <section className="bg-[#121216] border border-zinc-800/90 rounded-xl p-5 space-y-4">
          <div className="pb-3 border-b border-zinc-800/80">
            <h3 className="text-sm font-semibold text-white">
              Workspace & Data
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Export project snapshots, load demo applications, or restore workspace defaults.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportWorkspace}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-zinc-400" />
              <span>Export Workspace ({projects.length} {projects.length === 1 ? 'project' : 'projects'})</span>
            </button>

            {onLoadReactDemoProject && (
              <button
                type="button"
                onClick={onLoadReactDemoProject}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                <span>Load React Demo Project</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Reset workspace? This will reset all projects back to defaults.'
                  )
                ) {
                  onResetWorkspace();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-950/40 hover:bg-red-900/60 border border-red-900/60 text-xs font-medium text-red-300 transition-colors cursor-pointer ml-auto"
            >
              <RotateCcw className="w-3.5 h-3.5 text-red-400" />
              <span>Reset Workspace</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
