import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, ChevronDown, Lock, Menu, Plus } from 'lucide-react';
import type { CustomEndpoint } from '../types';

interface TopHeaderProps {
  endpoints: CustomEndpoint[];
  activeEndpoint: CustomEndpoint | undefined;
  activeModelId: string;
  licenseUnlocked: boolean;
  onOpenMobileSidebar: () => void;
  onSelectEndpointAndModel: (endpointId: string, modelId: string) => void;
  onOpenSettings: () => void;
  onOpenLicenseModal: () => void;
}

export function TopHeader({
  endpoints,
  activeEndpoint,
  activeModelId,
  licenseUnlocked,
  onOpenMobileSidebar,
  onSelectEndpointAndModel,
  onOpenSettings,
  onOpenLicenseModal,
}: TopHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const statusDot = (status: CustomEndpoint['status']) =>
    status === 'connected'
      ? 'bg-emerald-500'
      : status === 'error'
        ? 'bg-rose-500'
        : 'bg-[#9AA0A6]';

  return (
    <header className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2 shrink-0 bg-white/90 dark:bg-[#131314]/90 backdrop-blur-md z-20">
      {/* Minimal Gemini Header: Mobile Hamburger + App Title + Compact Model/Endpoint Switcher */}
      <div className="flex-1 flex items-center gap-1 sm:gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open chat history menu"
          className="md:hidden min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F0F4F9] dark:hover:bg-[#1E1F20] transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <span className="text-[1.0625rem] font-semibold tracking-tight text-[#1F1F1F] dark:text-[#E3E3E3] whitespace-nowrap shrink-0 pl-0.5 sm:pl-1">
          Lumina
        </span>

        <span className="text-[#DDE3EA] dark:text-[#333537] select-none hidden sm:inline">/</span>

        {/* Clickable Model / Endpoint Switcher Dropdown (mobile-safe viewport bounds & compact single-line rows) */}
        <div className="relative flex-1 sm:flex-none min-w-0 max-w-full" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Switch model or endpoint"
            className="flex items-center gap-1.5 sm:gap-2 h-10 px-2 sm:px-3 rounded-xl hover:bg-[#F0F4F9] dark:hover:bg-[#1E1F20] transition-colors max-w-full sm:max-w-[340px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4]"
          >
            {activeEndpoint && (
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${statusDot(activeEndpoint.status)}`}
                aria-hidden="true"
              />
            )}
            <span className="truncate text-xs sm:text-sm font-medium text-[#1F1F1F] dark:text-[#E3E3E3]">
              {activeEndpoint?.name || 'No Endpoint'}
            </span>
            {activeModelId && (
              <span className="hidden sm:inline truncate text-xs text-[#5F6368] dark:text-[#9AA0A6] font-mono max-w-[165px]">
                · {activeModelId}
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6] shrink-0 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {menuOpen && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="fixed left-3 right-3 top-14 w-auto max-w-[calc(100vw-24px)] sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-2 sm:w-72 overflow-x-hidden max-h-[70vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1E1F20] border border-[#DDE3EA] dark:border-[#333537] shadow-xl shadow-black/25 p-2 z-50"
              >
                <div className="space-y-1">
                  {endpoints.flatMap((ep) => {
                    const models = Array.from(
                      new Set([ep.defaultModel, ...ep.discoveredModels].filter(Boolean))
                    );
                    const modelList = models.length > 0 ? models : ['default'];

                    return modelList.map((modelId) => {
                      const selected =
                        activeEndpoint?.id === ep.id && activeModelId === modelId;
                      return (
                        <button
                          key={`${ep.id}-${modelId}`}
                          type="button"
                          role="menuitem"
                          title={`${modelId} (${ep.name})`}
                          onClick={() => {
                            onSelectEndpointAndModel(ep.id, modelId);
                            setMenuOpen(false);
                          }}
                          className={`w-full min-w-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-mono transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[#D3E3FD] dark:bg-[#004A77]/55 text-[#041E49] dark:text-[#C2E7FF] font-medium'
                              : 'text-[#1F1F1F] dark:text-[#E3E3E3] hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${statusDot(ep.status)}`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate">{modelId}</span>
                          {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    });
                  })}
                </div>

                <div className="mt-2 pt-2 border-t border-[#DDE3EA] dark:border-[#333537]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full min-w-0 flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span className="truncate">Add or Edit Custom Endpoints</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Right: One-Time Lifetime License Status Badge */}
      <button
        type="button"
        onClick={onOpenLicenseModal}
        aria-label={
          licenseUnlocked
            ? 'Lifetime Pro · Unlimited'
            : 'Free Preview · Unlock Lifetime'
        }
        title={
          licenseUnlocked
            ? 'Lifetime Pro ✓ · Unlimited — View License & Receipt'
            : 'Free Preview · Unlock Lumina Lifetime Access (₹159 One-Time)'
        }
        className={`h-9 px-3 sm:px-3.5 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] ${
          licenseUnlocked
            ? 'bg-emerald-500/10 hover:bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
            : 'bg-[#F0F4F9]/95 dark:bg-[#1E1F20]/95 hover:bg-[#E9EEF6] dark:hover:bg-[#282A2C] border-[#4285F4]/40 text-[#1F1F1F] dark:text-[#E3E3E3]'
        }`}
      >
        {licenseUnlocked ? (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="font-semibold">Lifetime Pro ✓</span>
            <span className="hidden sm:inline opacity-75">· Unlimited</span>
          </>
        ) : (
          <>
            <Lock className="w-3.5 h-3.5 text-[#4285F4] shrink-0" />
            <span className="hidden sm:inline text-[#5F6368] dark:text-[#9AA0A6]">
              Free Preview ·
            </span>
            <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
              Unlock Lifetime
            </span>
          </>
        )}
      </button>
    </header>
  );
}
