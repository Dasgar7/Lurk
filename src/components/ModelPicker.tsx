import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  DEFAULT_MODEL_ID,
  CatalogModel,
  CatalogProvider,
  findModel,
  getAllProviders,
} from '../data/modelCatalog';
import { ModelHealthMap, readModelHealth } from '../data/modelHealth';
import { ProviderLogo } from './ModelLogos';
import { useIsDesktop } from './Sidebar';

export interface ModelPickerProps {
  selectedModelId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

// Module-level set remembering user open/closed groups across dialog opens during the session
let sessionExpandedGroupIds: Set<string> | null = null;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    } else {
      mql.addListener(handler);
      return () => mql.removeListener(handler);
    }
  }, []);

  return reduced;
}

export const ModelPicker: React.FC<ModelPickerProps> = ({
  selectedModelId,
  onSelect,
  disabled = false,
  open: controlledOpen,
  onOpenChange,
}) => {
  const isDesktop = useIsDesktop();
  const prefersReducedMotion = usePrefersReducedMotion();

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen =
    controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const [sheetMounted, setSheetMounted] = useState(false);
  const [sheetEntered, setSheetEntered] = useState(false);
  const [healthMap, setHealthMap] = useState<ModelHealthMap>(() =>
    readModelHealth()
  );
  const [pendingModelId, setPendingModelId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  // Search & availability filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [showUnavailable, setShowUnavailable] = useState(false);

  // Group collapse state
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    if (sessionExpandedGroupIds) return new Set(sessionExpandedGroupIds);
    const providers = getAllProviders();
    // Show every provider group by default so discovered models are immediately visible.
    const initial = new Set<string>(providers.map((provider) => provider.id));
    const current = findModel(selectedModelId);
    if (current) {
      initial.add(current.providerId);
    }
    sessionExpandedGroupIds = initial;
    return new Set(initial);
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);
  const selectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
  } | null>(null);

  const allProviders = useMemo(() => getAllProviders(), [isOpen]);

  // Expand provider groups that arrive after the live catalogue refreshes.
  // Existing groups retain the user's open/closed choice.
  const knownProviderIdsRef = useRef<Set<string>>(
    new Set(allProviders.map((provider) => provider.id))
  );
  useEffect(() => {
    const newlyDiscoveredIds = allProviders
      .map((provider) => provider.id)
      .filter((id) => !knownProviderIdsRef.current.has(id));
    if (newlyDiscoveredIds.length === 0) return;

    for (const id of newlyDiscoveredIds) {
      knownProviderIdsRef.current.add(id);
    }
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      for (const id of newlyDiscoveredIds) next.add(id);
      sessionExpandedGroupIds = next;
      return next;
    });
  }, [allProviders]);

  const selectedModel = useMemo(() => {
    return (
      findModel(selectedModelId) ||
      findModel(DEFAULT_MODEL_ID) ||
      allProviders[0]?.models[0] || {
        id: DEFAULT_MODEL_ID,
        label: 'Coarena models loading',
        providerId: 'coarena',
        via: 'coarena' as const,
        access: 'free' as const,
        note: 'Fetching the live Coarena model catalogue',
      }
    );
  }, [selectedModelId, allProviders]);

  const activeVisualSelectedId = pendingModelId ?? selectedModel.id;

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      sessionExpandedGroupIds = next;
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (selectTimerRef.current) {
        clearTimeout(selectTimerRef.current);
      }
    };
  }, []);

  // Close if disabled becomes true
  useEffect(() => {
    if (disabled && isOpen) {
      setOpen(false);
    }
  }, [disabled, isOpen]);

  // Refresh health map when opened
  useEffect(() => {
    if (isOpen) {
      setHealthMap(readModelHealth());
      setPendingModelId(null);
    }
  }, [isOpen]);

  // Manage mobile sheet mount + enter/exit animation lifecycle
  useEffect(() => {
    if (isDesktop) {
      setSheetMounted(false);
      setSheetEntered(false);
      setDragOffsetY(0);
      setIsDragging(false);
      return;
    }

    if (isOpen) {
      setSheetMounted(true);
      setDragOffsetY(0);
      setIsDragging(false);
      if (prefersReducedMotion) {
        setSheetEntered(true);
        return;
      }
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setSheetEntered(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setSheetEntered(false);
      setDragOffsetY(0);
      setIsDragging(false);
      if (prefersReducedMotion) {
        setSheetMounted(false);
        return;
      }
      const timer = setTimeout(() => {
        setSheetMounted(false);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isOpen, isDesktop, prefersReducedMotion]);

  // Lock body scroll while mobile sheet is open and restore on close/unmount
  useEffect(() => {
    if (isDesktop || !isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isDesktop]);

  // Scroll selected row into view and focus it when mobile sheet opens; return focus to trigger on close
  useEffect(() => {
    if (!isDesktop && isOpen) {
      wasOpenRef.current = true;
      const raf = requestAnimationFrame(() => {
        const el = selectedRowRef.current;
        if (el) {
          el.scrollIntoView({ block: 'center' });
          el.focus({ preventScroll: true });
        }
      });
      return () => cancelAnimationFrame(raf);
    }

    if (wasOpenRef.current && !isOpen) {
      wasOpenRef.current = false;
      triggerRef.current?.focus();
    }
  }, [isOpen, isDesktop]);

  // Track wasOpenRef on desktop as well for Escape focus return
  useEffect(() => {
    if (isDesktop && isOpen) {
      wasOpenRef.current = true;
    }
  }, [isDesktop, isOpen]);

  // Desktop outside pointerdown + shared Escape key handler
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!isDesktop) return;
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen, isDesktop]);

  const handleMobileSelect = (modelId: string) => {
    if (selectTimerRef.current) {
      clearTimeout(selectTimerRef.current);
    }
    setPendingModelId(modelId);
    selectTimerRef.current = setTimeout(() => {
      onSelect(modelId);
      setOpen(false);
      setPendingModelId(null);
      selectTimerRef.current = null;
    }, 120);
  };

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startTime: Date.now(),
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const deltaY = Math.max(0, e.clientY - state.startY);
    setDragOffsetY(deltaY);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    const deltaY = Math.max(0, e.clientY - state.startY);
    const elapsedMs = Math.max(1, Date.now() - state.startTime);
    const velocity = deltaY / elapsedMs; // px per ms

    setIsDragging(false);
    if (deltaY > 90 || (velocity > 0.6 && deltaY > 20)) {
      setOpen(false);
    } else {
      setDragOffsetY(0);
    }
  };

  // Filtered providers and model availability calculation
  const q = searchQuery.trim().toLowerCase();
  const isSearching = q.length > 0;

  const { filteredProviders, hiddenUnavailableCount } = useMemo(() => {
    let hiddenCount = 0;
    const result: Array<{
      provider: CatalogProvider;
      models: CatalogModel[];
      hasOpenRouter: boolean;
      totalGroupCount: number;
    }> = [];

    for (const provider of allProviders) {
      const providerMatchesSearch =
        isSearching && provider.label.toLowerCase().includes(q);

      const visibleModels: CatalogModel[] = [];
      for (const model of provider.models) {
        const modelMatchesSearch =
          !isSearching ||
          providerMatchesSearch ||
          model.label.toLowerCase().includes(q);

        if (!modelMatchesSearch) continue;

        const isUnavailable = healthMap[model.id]?.state === 'unavailable';
        const isSelected = model.id === selectedModel.id;

        if (isUnavailable && !isSelected && !showUnavailable) {
          hiddenCount++;
        } else {
          visibleModels.push(model);
        }
      }

      if (visibleModels.length > 0) {
        const hasOpenRouter = provider.models.some(
          (m) => m.via === 'openrouter'
        );
        result.push({
          provider,
          models: visibleModels,
          hasOpenRouter,
          totalGroupCount: provider.models.length,
        });
      }
    }

    return {
      filteredProviders: result,
      hiddenUnavailableCount: hiddenCount,
    };
  }, [allProviders, q, isSearching, healthMap, selectedModel.id, showUnavailable]);

  const sheetTransform = isDragging
    ? `translateY(${dragOffsetY}px)`
    : sheetEntered
    ? 'translateY(0)'
    : 'translateY(100%)';

  const sheetTransition =
    prefersReducedMotion || isDragging
      ? 'none'
      : sheetEntered
      ? 'transform 280ms cubic-bezier(.2,.8,.2,1)'
      : 'transform 250ms cubic-bezier(.2,.8,.2,1)';

  return (
    <div ref={containerRef} className="min-w-0 flex items-center">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
        className="h-11 sm:h-10 rounded-full bg-[#2A2A32] hover:bg-[#34343E] disabled:opacity-60 px-3 inline-flex items-center gap-2 min-w-0 transition-colors cursor-pointer"
      >
        <ProviderLogo
          providerId={selectedModel.providerId}
          className="w-[18px] h-[18px] text-white shrink-0"
        />
        <span className="text-sm font-medium text-zinc-100 truncate">
          {selectedModel.label}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Desktop Dropdown (at or above 768px) */}
      {isDesktop && isOpen && (
        <div
          role="listbox"
          aria-label="Select model"
          className="absolute bottom-full left-0 mb-2 z-30 w-[min(340px,calc(100vw-2rem))] max-h-[min(60vh,440px)] flex flex-col bg-[#16161C] border border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
        >
          {/* Pinned search input */}
          <div className="p-2 border-b border-zinc-800/80 shrink-0 bg-[#16161C]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search models"
                className="w-full bg-[#09090B] border border-zinc-700/80 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-violet-500"
              />
            </div>
          </div>

          {/* Scrollable list */}
          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {filteredProviders.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                No models found matching "{searchQuery}"
              </div>
            ) : (
              filteredProviders.map(
                ({ provider, models, hasOpenRouter, totalGroupCount }) => {
                  const isExpanded =
                    isSearching || expandedGroups.has(provider.id);
                  return (
                    <div key={provider.id} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => toggleGroup(provider.id)}
                        className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ProviderLogo
                            providerId={provider.id}
                            className="w-[14px] h-[14px] text-zinc-400 shrink-0"
                          />
                          <span className="truncate">{provider.label}</span>
                          <span className="text-[10px] font-normal text-zinc-500">
                            ({totalGroupCount})
                          </span>
                        </div>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {isExpanded && (
                        <div className="space-y-0.5">
                          {hasOpenRouter && (
                            <div className="mx-2 my-1.5 p-2 rounded-md bg-amber-950/40 border border-amber-800/40 text-[10px] leading-tight text-amber-300">
                              OpenRouter free models: 20 requests/min and 50/day on
                              free accounts (1,000/day after buying $10
                              credits), shared by everyone using this key.
                            </div>
                          )}

                          {models.map((model) => {
                            const isSelected = model.id === selectedModel.id;
                            const isUnavailable =
                              healthMap[model.id]?.state === 'unavailable';

                            return (
                              <button
                                key={model.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                disabled={isUnavailable && !isSelected}
                                onClick={() => {
                                  if (isUnavailable && !isSelected) return;
                                  onSelect(model.id);
                                  setOpen(false);
                                }}
                                className={`w-full min-h-[48px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2.5 text-left transition-colors ${
                                  isUnavailable && !isSelected
                                    ? 'opacity-40 cursor-not-allowed bg-transparent'
                                    : isSelected
                                    ? 'bg-violet-500/15 text-white cursor-pointer'
                                    : 'hover:bg-zinc-800/70 text-zinc-100 cursor-pointer'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <ProviderLogo
                                    providerId={model.providerId}
                                    className="w-5 h-5 text-white shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-sm font-medium text-zinc-100 truncate">
                                      {model.label}
                                    </div>
                                    <div className="text-xs text-zinc-500 truncate">
                                      {model.note}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {isUnavailable ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-800 text-zinc-400">
                                      Unavailable
                                    </span>
                                  ) : (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                        model.access === 'free'
                                          ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/60'
                                          : 'bg-amber-950/70 text-amber-300 border border-amber-800/60'
                                      }`}
                                    >
                                      {model.access === 'free'
                                        ? 'Free'
                                        : 'Paid'}
                                    </span>
                                  )}
                                  {isSelected ? (
                                    <Check className="w-4 h-4 text-violet-400 shrink-0" />
                                  ) : (
                                    <span className="w-4 h-4 shrink-0" />
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }
              )
            )}

            {/* Toggle hidden unavailable models button */}
            {hiddenUnavailableCount > 0 && (
              <div className="pt-2 pb-1 text-center">
                <button
                  type="button"
                  onClick={() => setShowUnavailable(!showUnavailable)}
                  className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 transition-colors cursor-pointer"
                >
                  {showUnavailable
                    ? `${hiddenUnavailableCount} unavailable · Hide`
                    : `${hiddenUnavailableCount} hidden (unavailable) · Show`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Sheet (below 768px, rendered into document.body) */}
      {!isDesktop &&
        sheetMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className={`fixed inset-0 z-[60] bg-black/55 ${
                prefersReducedMotion ? '' : 'transition-opacity duration-200'
              } ${sheetEntered ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Choose a model"
              style={{
                transform: sheetTransform,
                transition: sheetTransition,
                background: '#2A2A32',
              }}
              className="fixed inset-x-0 bottom-0 z-[61] rounded-t-[28px] border-t border-white/10 max-h-[85dvh] flex flex-col shadow-2xl"
            >
              {/* Drag Handle + Header Area + Pinned Search */}
              <div
                onPointerDown={handleDragPointerDown}
                onPointerMove={handleDragPointerMove}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
                className="touch-none select-none shrink-0"
              >
                <div className="pt-3 flex justify-center">
                  <div className="w-10 h-1 rounded-full bg-white/25" />
                </div>
                <div className="px-4 pt-2.5 pb-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-white leading-tight">
                      Choose a model
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      Models from connected providers
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setOpen(false)}
                    className="w-11 h-11 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-white active:bg-white/10 shrink-0 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                {/* Pinned search input below title row */}
                <div className="px-4 pb-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search models"
                      className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              </div>

              {/* Scrollable Model List */}
              <div
                role="listbox"
                aria-label="Choose a model"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-[max(16px,env(safe-area-inset-bottom))]"
              >
                {filteredProviders.length === 0 ? (
                  <div className="py-8 text-center text-sm text-zinc-400">
                    No models found matching "{searchQuery}"
                  </div>
                ) : (
                  filteredProviders.map(
                    ({ provider, models, hasOpenRouter, totalGroupCount }) => {
                      const isExpanded =
                        isSearching || expandedGroups.has(provider.id);

                      return (
                        <div key={provider.id} className="mb-2 last:mb-0">
                          <button
                            type="button"
                            onClick={() => toggleGroup(provider.id)}
                            className="w-full px-3 pt-2.5 pb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer select-none"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <ProviderLogo
                                providerId={provider.id}
                                className="w-4 h-4 text-zinc-400 shrink-0"
                              />
                              <span className="truncate">{provider.label}</span>
                              <span className="text-[11px] font-normal text-zinc-500">
                                ({totalGroupCount})
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-zinc-400 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isExpanded && (
                            <div className="space-y-1">
                              {hasOpenRouter && (
                                <div className="mx-3 my-1.5 p-2.5 rounded-xl bg-amber-950/40 border border-amber-800/40 text-xs leading-relaxed text-amber-300">
                                  OpenRouter free models: 20 requests/min and
                                  50/day on free accounts (1,000/day after buying
                                  $10 credits), shared by everyone using this
                                  key.
                                </div>
                              )}

                              {models.map((model) => {
                                const isSelected =
                                  model.id === activeVisualSelectedId;
                                const healthState = healthMap[model.id]?.state;
                                const isUnavailable =
                                  healthState === 'unavailable';
                                const isOk = healthState === 'ok';

                                return (
                                  <button
                                    key={model.id}
                                    ref={
                                      model.id === selectedModel.id
                                        ? selectedRowRef
                                        : undefined
                                    }
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    disabled={isUnavailable && !isSelected}
                                    onClick={() => {
                                      if (isUnavailable && !isSelected) return;
                                      handleMobileSelect(model.id);
                                    }}
                                    className={`w-full min-h-[64px] px-3 rounded-2xl flex items-center gap-3 text-left transition-colors ${
                                      isUnavailable && !isSelected
                                        ? 'opacity-40 cursor-not-allowed'
                                        : 'active:bg-white/5 cursor-pointer'
                                    } ${isSelected ? 'bg-violet-500/10' : ''}`}
                                  >
                                    <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
                                      <ProviderLogo
                                        providerId={model.providerId}
                                        className="w-[22px] h-[22px] text-white"
                                      />
                                    </div>

                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-[17px] font-semibold text-white truncate">
                                          {model.label}
                                        </span>
                                        {isOk && (
                                          <span
                                            aria-label="Available"
                                            className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                                          />
                                        )}
                                      </div>
                                      <div className="text-[13px] text-zinc-400 truncate">
                                        {model.note}
                                      </div>
                                    </div>

                                    <div className="shrink-0 flex items-center">
                                      {isUnavailable ? (
                                        <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-[11px] font-medium">
                                          Unavailable
                                        </span>
                                      ) : isSelected ? (
                                        <Check className="w-5 h-5 text-violet-400" />
                                      ) : null}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }
                  )
                )}

                {/* Toggle hidden unavailable models link */}
                {hiddenUnavailableCount > 0 && (
                  <div className="pt-3 pb-2 text-center">
                    <button
                      type="button"
                      onClick={() => setShowUnavailable(!showUnavailable)}
                      className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 transition-colors cursor-pointer"
                    >
                      {showUnavailable
                        ? `${hiddenUnavailableCount} unavailable · Hide`
                        : `${hiddenUnavailableCount} hidden (unavailable) · Show`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
};
