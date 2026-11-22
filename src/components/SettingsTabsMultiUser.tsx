import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Gauge,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkles,
  Store,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AuthUserProfile,
  FeedbackCategory,
  MarketplaceCategory,
  MarketplacePersona,
  PersonaProfile,
  SupabaseConfig,
  UsageStats,
} from '../types';
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_CHARS,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_LIMITS,
  STARTER_MARKETPLACE_PERSONAS,
  computeUsageSummary,
  validateFeedbackInput,
  validateMarketplacePersonaInput,
} from '../utils/multiUserUtils';
import {
  deleteMarketplacePersona,
  fetchMarketplacePersonas,
  incrementMarketplacePersonaImports,
  isSupabaseConfigured,
  publishMarketplacePersona,
  submitFeedbackToSupabase,
} from '../services/supabaseClient';

// ============================================================
// 1. Persona Marketplace Panel (Paginated 20/page, Free-Tier Protected)
// ============================================================

interface MarketplacePanelProps {
  supabaseConfig: SupabaseConfig;
  authUser: AuthUserProfile | null;
  existingPersonaNames: string[];
  onImportPersona: (persona: Omit<PersonaProfile, 'id'>) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function MarketplacePanel({
  supabaseConfig,
  authUser,
  existingPersonaNames,
  onImportPersona,
  onToast,
}: MarketplacePanelProps) {
  const [items, setItems] = useState<MarketplacePersona[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [userPublishedCount, setUserPublishedCount] = useState(0);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState<MarketplaceCategory>('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [importedIds, setImportedIds] = useState<Record<string, boolean>>({});

  // Publish form
  const [showPublish, setShowPublish] = useState(false);
  const [pubName, setPubName] = useState('');
  const [pubDesc, setPubDesc] = useState('');
  const [pubCategory, setPubCategory] = useState<MarketplacePersona['category']>('Coding');
  const [pubPrompt, setPubPrompt] = useState('');
  const [pubAuthor, setPubAuthor] = useState(() =>
    authUser?.email ? authUser.email.split('@')[0].slice(0, 30) : ''
  );
  const [publishing, setPublishing] = useState(false);
  const [pubError, setPubError] = useState<string | null>(null);

  const cloudReady = isSupabaseConfigured(supabaseConfig) && Boolean(authUser);

  const loadMarketplace = useCallback(async () => {
    if (!cloudReady) {
      const q = search.trim().toLowerCase();
      const filtered = STARTER_MARKETPLACE_PERSONAS.filter((p) => {
        if (category !== 'All' && p.category !== category) return false;
        if (q && !p.name.toLowerCase().includes(q) && !p.shortDescription.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
      setItems(filtered);
      setTotalCount(filtered.length);
      setUserPublishedCount(0);
      return;
    }

    setLoading(true);
    const res = await fetchMarketplacePersonas(supabaseConfig, {
      page,
      pageSize: MARKETPLACE_LIMITS.PAGE_SIZE,
      category,
      search,
      userId: authUser?.id,
    });
    setLoading(false);

    if (!res.ok) {
      setItems(STARTER_MARKETPLACE_PERSONAS);
      setTotalCount(STARTER_MARKETPLACE_PERSONAS.length);
      return;
    }
    setItems(res.items);
    setTotalCount(res.totalCount);
    setUserPublishedCount(res.userPublishedCount);
  }, [cloudReady, supabaseConfig, page, category, search, authUser?.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMarketplace();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadMarketplace]);

  const totalPages = Math.max(1, Math.ceil(totalCount / MARKETPLACE_LIMITS.PAGE_SIZE));

  const handleImport = (item: MarketplacePersona) => {
    onImportPersona({
      name: item.name,
      description: item.shortDescription,
      systemPrompt: item.systemPrompt,
      temperature: 0.6,
    });
    setImportedIds((prev) => ({ ...prev, [item.id]: true }));
    setItems((prev) =>
      prev.map((p) => (p.id === item.id ? { ...p, importsCount: p.importsCount + 1 } : p))
    );
    if (cloudReady) {
      void incrementMarketplacePersonaImports(supabaseConfig, item.id);
    }
    onToast('success', `Imported "${item.name}" into your Personas.`);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPubError(null);

    const check = validateMarketplacePersonaInput({
      name: pubName,
      shortDescription: pubDesc,
      category: pubCategory,
      systemPrompt: pubPrompt,
      currentUserPublishedCount: userPublishedCount,
    });
    if (!check.ok) {
      setPubError(check.error);
      return;
    }

    if (!cloudReady || !authUser) {
      setPubError('Sign in to publish personas to the shared Marketplace.');
      return;
    }

    setPublishing(true);
    const res = await publishMarketplacePersona(supabaseConfig, authUser.id, {
      name: pubName,
      shortDescription: pubDesc,
      category: pubCategory,
      systemPrompt: pubPrompt,
      authorName: pubAuthor || authUser.email.split('@')[0] || 'Community',
      currentUserPublishedCount: userPublishedCount,
    });
    setPublishing(false);

    if (!res.ok) {
      setPubError(res.error);
      return;
    }

    setPubName('');
    setPubDesc('');
    setPubPrompt('');
    setShowPublish(false);
    onToast('success', `Published "${res.item.name}" to the Marketplace.`);
    void loadMarketplace();
  };

  const handleDeleteOwn = async (item: MarketplacePersona) => {
    if (!cloudReady || !authUser) return;
    const res = await deleteMarketplacePersona(supabaseConfig, authUser.id, item.id);
    if (!res.ok) {
      onToast('error', res.error);
      return;
    }
    onToast('info', `Deleted "${item.name}" from Marketplace.`);
    void loadMarketplace();
  };

  const normalizedExisting = new Set(existingPersonaNames.map((n) => n.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2">
            <Store className="w-5 h-5 text-[#4285F4]" />
            <span>Persona Marketplace</span>
          </h3>
          <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
            Import ready-made community personas in 1 click or publish up to {MARKETPLACE_LIMITS.MAX_PER_USER} of your own.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowPublish((prev) => !prev);
            setPubError(null);
          }}
          className="h-10 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] text-white text-[0.9375rem] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{showPublish ? 'Close Form' : 'Publish Persona'}</span>
        </button>
      </div>

      {/* Publish Persona Form */}
      {showPublish && (
        <form
          onSubmit={handlePublish}
          className="p-4 sm:p-5 rounded-2xl border border-[#4285F4]/40 bg-[#F0F4F9]/60 dark:bg-[#1E1F20]/80 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
              Publish to Community Library
            </span>
            <span className="text-[0.8125rem] font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
              {userPublishedCount}/{MARKETPLACE_LIMITS.MAX_PER_USER} published
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] mb-1.5">
                <label htmlFor="mp-name" className="font-medium">
                  Name
                </label>
                <span className="font-mono tabular-nums">
                  {pubName.length}/{MARKETPLACE_LIMITS.MAX_NAME_CHARS}
                </span>
              </div>
              <input
                id="mp-name"
                type="text"
                maxLength={MARKETPLACE_LIMITS.MAX_NAME_CHARS}
                value={pubName}
                onChange={(e) => setPubName(e.target.value)}
                placeholder="e.g. TypeScript Mentor"
                className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
              />
            </div>

            <div>
              <label
                htmlFor="mp-category"
                className="block text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
              >
                Category
              </label>
              <select
                id="mp-category"
                value={pubCategory}
                onChange={(e) =>
                  setPubCategory(e.target.value as MarketplacePersona['category'])
                }
                className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
              >
                {MARKETPLACE_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] mb-1.5">
                <label htmlFor="mp-desc" className="font-medium">
                  Short Description
                </label>
                <span className="font-mono tabular-nums">
                  {pubDesc.length}/{MARKETPLACE_LIMITS.MAX_DESCRIPTION_CHARS}
                </span>
              </div>
              <input
                id="mp-desc"
                type="text"
                maxLength={MARKETPLACE_LIMITS.MAX_DESCRIPTION_CHARS}
                value={pubDesc}
                onChange={(e) => setPubDesc(e.target.value)}
                placeholder="One-line summary of what this persona excels at"
                className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
              />
            </div>

            <div>
              <label
                htmlFor="mp-author"
                className="block text-[0.875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1.5"
              >
                Author Display Name
              </label>
              <input
                id="mp-author"
                type="text"
                maxLength={40}
                value={pubAuthor}
                onChange={(e) => setPubAuthor(e.target.value)}
                placeholder="Your handle"
                className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6] mb-1.5">
              <label htmlFor="mp-prompt" className="font-medium">
                System Prompt
              </label>
              <span className="font-mono tabular-nums">
                {pubPrompt.length}/{MARKETPLACE_LIMITS.MAX_PROMPT_CHARS}
              </span>
            </div>
            <textarea
              id="mp-prompt"
              rows={4}
              maxLength={MARKETPLACE_LIMITS.MAX_PROMPT_CHARS}
              value={pubPrompt}
              onChange={(e) => setPubPrompt(e.target.value)}
              placeholder="Write clear instructions for how this persona responds..."
              className="w-full p-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] font-mono text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
            />
          </div>

          {pubError && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-[0.9375rem] text-rose-600 dark:text-rose-300"
            >
              <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
              <span>{pubError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPublish(false)}
              className="h-10 px-4 rounded-xl text-[0.9375rem] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={publishing || userPublishedCount >= MARKETPLACE_LIMITS.MAX_PER_USER}
              className="h-10 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-50 text-white text-[0.9375rem] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Publish</span>
            </button>
          </div>
        </form>
      )}

      {/* Search + Category Filter */}
      <div className="space-y-3">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search personas by name or description..."
            aria-label="Search marketplace personas"
            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MARKETPLACE_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategory(cat);
                  setPage(1);
                }}
                className={`h-9 px-3.5 rounded-lg text-[0.875rem] sm:text-[0.9375rem] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D3E3FD] dark:bg-[#282A2C] text-[#041E49] dark:text-[#E3E3E3]'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]/60'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Paginated Marketplace Cards */}
      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading marketplace...</span>
        </div>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
          No personas matched your filter. Try another category or publish the first one!
        </p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isOwn = Boolean(authUser?.id && item.userId === authUser.id);
            const alreadyImported =
              Boolean(importedIds[item.id]) || normalizedExisting.has(item.name.toLowerCase());
            return (
              <div
                key={item.id}
                className="p-4 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-[0.96875rem] font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
                      {item.name}
                    </span>
                    <span className="text-[0.8125rem] text-[#5F6368] dark:text-[#9AA0A6]">
                      · {item.category} · by {item.authorName} ·{' '}
                      <span className="font-mono tabular-nums">{item.importsCount}</span> imports
                    </span>
                  </div>
                  <p className="text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                    {item.shortDescription}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleImport(item)}
                    className={`h-9 px-3.5 rounded-lg text-[0.875rem] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      alreadyImported
                        ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400'
                        : 'bg-white dark:bg-[#282A2C] hover:bg-[#E9EEF6] dark:hover:bg-[#333537] border border-[#DDE3EA] dark:border-[#333537] text-[#1F1F1F] dark:text-[#E3E3E3]'
                    }`}
                  >
                    {alreadyImported ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Imported</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 text-[#4285F4]" />
                        <span>Import</span>
                      </>
                    )}
                  </button>

                  {isOwn && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteOwn(item)}
                      aria-label={`Delete published persona ${item.name}`}
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-3 border-t border-[#DDE3EA] dark:border-[#333537] text-[0.875rem] text-[#5F6368] dark:text-[#9AA0A6]">
          <span className="font-mono tabular-nums">
            Page {page} of {totalPages} ({totalCount} total)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="h-9 px-3 rounded-lg border border-[#DDE3EA] dark:border-[#333537] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="h-9 px-3 rounded-lg border border-[#DDE3EA] dark:border-[#333537] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// 2. Personal Usage & Speed Dashboard Panel
// ============================================================

interface UsageSpeedPanelProps {
  stats: UsageStats;
}

export function UsageSpeedPanel({ stats }: UsageSpeedPanelProps) {
  const { avgTokensPerSecond, topModel, topPersona } = computeUsageSummary(stats);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] inline-flex items-center gap-2">
          <Gauge className="w-5 h-5 text-[#4285F4]" />
          <span>Usage &amp; Speed</span>
        </h3>
        <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
          Lightweight aggregated counters measured locally during streaming and synced as a single compact row.
        </p>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-1.5">
          <div className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] inline-flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-[#4285F4]" />
            <span>Messages Sent</span>
          </div>
          <div className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
            {stats.totalMessages.toLocaleString()}
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-1.5">
          <div className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] inline-flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-[#9B72CB]" />
            <span>Estimated Tokens</span>
          </div>
          <div className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
            {stats.totalTokens.toLocaleString()}
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-1.5">
          <div className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] inline-flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-emerald-400" />
            <span>Avg Streaming Speed</span>
          </div>
          <div className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#1F1F1F] dark:text-[#E3E3E3]">
            {avgTokensPerSecond > 0 ? `${avgTokensPerSecond.toFixed(1)}` : '—'}
            {avgTokensPerSecond > 0 && (
              <span className="text-[0.875rem] font-normal text-[#5F6368] dark:text-[#9AA0A6] ml-1">
                tok/s
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Top Used Model & Persona */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-1.5">
          <div className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6]">
            Top Used Model
          </div>
          <div className="text-[0.96875rem] font-mono font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
            {topModel}
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-1.5">
          <div className="text-[0.875rem] sm:text-[0.9375rem] text-[#5F6368] dark:text-[#9AA0A6] inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#4285F4]" />
            <span>Top Used Persona</span>
          </div>
          <div className="text-[0.96875rem] font-medium text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
            {topPersona}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 3. Feedback & Bug Report Panel
// ============================================================

interface FeedbackPanelProps {
  supabaseConfig: SupabaseConfig;
  authUser: AuthUserProfile | null;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function FeedbackPanel({ supabaseConfig, authUser, onToast }: FeedbackPanelProps) {
  const [category, setCategory] = useState<FeedbackCategory>('Bug Report');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitted(false);

    const check = validateFeedbackInput({ category, message });
    if (!check.ok) {
      setError(check.error);
      return;
    }

    if (!isSupabaseConfigured(supabaseConfig) || !authUser) {
      setError('Sign in to submit feedback.');
      return;
    }

    setSubmitting(true);
    const res = await submitFeedbackToSupabase(supabaseConfig, authUser.id, category, message);
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }

    setMessage('');
    setSubmitted(true);
    onToast('success', 'Feedback submitted — thank you!');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg sm:text-xl font-semibold text-[#1F1F1F] dark:text-[#E3E3E3]">
          Send Feedback
        </h3>
        <p className="text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6] mt-1 leading-relaxed">
          Report a bug, suggest a feature, or share general notes directly with the maintainer.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-4 sm:p-5 rounded-2xl border border-[#DDE3EA] dark:border-[#333537] bg-[#F0F4F9]/40 dark:bg-[#1E1F20]/70 space-y-4"
      >
        <div className="space-y-2">
          <span className="block text-[0.9375rem] sm:text-[0.96875rem] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            Category
          </span>
          <div className="grid grid-cols-3 gap-2">
            {FEEDBACK_CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`h-10 px-2.5 rounded-xl text-[0.875rem] sm:text-[0.9375rem] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D3E3FD] dark:bg-[#282A2C] border-[#4285F4]/60 text-[#041E49] dark:text-[#E3E3E3]'
                      : 'bg-white dark:bg-[#131314] border-[#DDE3EA] dark:border-[#333537] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[0.9375rem] sm:text-[0.96875rem] text-[#5F6368] dark:text-[#9AA0A6]">
            <label htmlFor="feedback-message" className="font-medium">
              Message
            </label>
            <span className="font-mono text-[0.875rem] tabular-nums">
              {message.length}/{FEEDBACK_MAX_CHARS}
            </span>
          </div>
          <textarea
            id="feedback-message"
            rows={5}
            maxLength={FEEDBACK_MAX_CHARS}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe what happened or what you'd love to see next..."
            className="w-full p-3.5 rounded-xl bg-white dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537] text-[0.9375rem] sm:text-[0.96875rem] text-[#1F1F1F] dark:text-[#E3E3E3] focus:outline-none focus:border-[#4285F4]"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-[0.9375rem] text-rose-600 dark:text-rose-300"
          >
            <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {submitted && (
          <div
            role="status"
            className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-[0.9375rem] text-emerald-600 dark:text-emerald-300"
          >
            <CheckCircle2 className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            <span>Thanks! Your feedback was recorded.</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !message.trim()}
            className="h-11 px-5 rounded-xl bg-[#1A73E8] hover:bg-[#1765CC] disabled:opacity-50 text-white text-[0.9375rem] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Submit Feedback</span>
          </button>
        </div>
      </form>
    </div>
  );
}
