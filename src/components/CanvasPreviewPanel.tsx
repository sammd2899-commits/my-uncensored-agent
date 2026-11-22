import { useEffect, useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Code2, Copy, Download, Eye, Maximize2, Minimize2, X } from 'lucide-react';
import type { ArtifactPreview } from '../types';

interface CanvasPreviewPanelProps {
  artifact: ArtifactPreview | null;
  isDark: boolean;
  onClose: () => void;
}

export function CanvasPreviewPanel({
  artifact,
  isDark,
  onClose,
}: CanvasPreviewPanelProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mermaidSvg, setMermaidSvg] = useState<string>('');
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const rawUid = useId().replace(/[^a-zA-Z0-9]/g, '');

  useEffect(() => {
    if (!artifact) return;
    setViewMode('preview');
  }, [artifact]);

  useEffect(() => {
    if (!artifact) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [artifact, onClose]);

  useEffect(() => {
    if (!artifact || artifact.language !== 'mermaid') {
      setMermaidSvg('');
      setMermaidError(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const mermaidMod = await import('mermaid');
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: isDark ? 'dark' : 'default',
        });
        const { svg } = await mermaid.render(
          `lumina-mmd-${rawUid}-${Date.now()}`,
          artifact.code
        );
        if (!cancelled) {
          setMermaidSvg(svg);
          setMermaidError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setMermaidSvg('');
          setMermaidError(
            err instanceof Error ? err.message : 'Failed to render Mermaid diagram.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [artifact, isDark, rawUid]);

  // Wrap SVG cleanly in a sandboxed HTML document so <iframe sandbox="allow-scripts"> isolates it completely
  const iframeSrcDoc = useMemo(() => {
    if (!artifact) return '';
    if (artifact.language === 'html') {
      return artifact.code;
    }
    if (artifact.language === 'svg') {
      return `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:16px;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${
        isDark ? '#131314' : '#ffffff'
      };box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${artifact.code}</body></html>`;
    }
    return '';
  }, [artifact, isDark]);

  // Sandboxed iframe for Mermaid SVG too so even strict Mermaid SVG is isolated
  const mermaidIframeSrcDoc = useMemo(() => {
    if (!mermaidSvg) return '';
    return `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:20px;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${
      isDark ? '#131314' : '#ffffff'
    };box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${mermaidSvg}</body></html>`;
  }, [mermaidSvg, isDark]);

  const handleCopy = async () => {
    if (!artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    const ext =
      artifact.language === 'html'
        ? 'html'
        : artifact.language === 'svg'
          ? 'svg'
          : 'mmd';
    const mime =
      artifact.language === 'html'
        ? 'text/html'
        : artifact.language === 'svg'
          ? 'image/svg+xml'
          : 'text/plain';
    const blob = new Blob([artifact.code], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumina-artifact-${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AnimatePresence>
      {artifact && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Artifact Canvas Preview"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 h-full bg-white dark:bg-[#1E1F20] border-l border-[#DDE3EA] dark:border-[#333537] shadow-2xl flex flex-col transition-[width] duration-200 ${
              expanded ? 'w-full sm:w-[92vw]' : 'w-full sm:w-[560px] lg:w-[680px]'
            }`}
          >
            {/* Header Toolbar */}
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#DDE3EA] dark:border-[#333537] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-[#1F1F1F] dark:text-[#E3E3E3] truncate">
                  {artifact.title || 'Live Canvas Preview'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[#F0F4F9] dark:bg-[#282A2C] text-[0.6875rem] font-mono uppercase text-[#5F6368] dark:text-[#9AA0A6]">
                  {artifact.language}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Preview / Code segmented toggle */}
                <div className="inline-flex items-center p-0.5 rounded-xl bg-[#F0F4F9] dark:bg-[#131314] border border-[#DDE3EA] dark:border-[#333537]">
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'preview'
                        ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-sm'
                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('code')}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'code'
                        ? 'bg-white dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3] shadow-sm'
                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>Code</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label="Copy artifact code"
                  title="Copy code"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#1F1F1F] dark:hover:text-[#E3E3E3] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={handleDownload}
                  aria-label="Download artifact"
                  title="Download file"
                  className="h-8 px-2.5 rounded-lg bg-[#1A73E8] hover:bg-[#1765CC] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  aria-label={expanded ? 'Restore panel width' : 'Expand canvas'}
                  className="hidden sm:flex h-8 w-8 rounded-lg items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close canvas preview"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#F0F4F9] dark:hover:bg-[#282A2C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Canvas Body */}
            <div className="flex-1 min-h-0 overflow-hidden bg-white dark:bg-[#131314]">
              {viewMode === 'code' ? (
                <div className="h-full overflow-auto p-4 font-mono text-xs sm:text-[0.8125rem] leading-relaxed text-[#1F1F1F] dark:text-[#E3E3E3]">
                  <pre className="m-0 whitespace-pre-wrap break-words">
                    <code>{artifact.code}</code>
                  </pre>
                </div>
              ) : artifact.language === 'mermaid' ? (
                mermaidError ? (
                  <div className="p-6 text-sm text-rose-500 space-y-2">
                    <div className="font-medium">Mermaid syntax error</div>
                    <pre className="text-xs font-mono whitespace-pre-wrap bg-rose-500/10 p-3 rounded-xl border border-rose-500/25">
                      {mermaidError}
                    </pre>
                  </div>
                ) : (
                  <iframe
                    title="Mermaid diagram preview"
                    sandbox=""
                    srcDoc={mermaidIframeSrcDoc}
                    className="w-full h-full border-0 bg-white dark:bg-[#131314]"
                  />
                )
              ) : (
                <iframe
                  title="Sandboxed HTML/SVG preview"
                  sandbox="allow-scripts"
                  srcDoc={iframeSrcDoc}
                  className="w-full h-full border-0 bg-white"
                />
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
