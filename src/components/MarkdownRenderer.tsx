import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js/lib/common';
import { Check, Copy, Play } from 'lucide-react';
import type { ArtifactPreview } from '../types';

interface CodeBlockProps {
  language: string;
  code: string;
  onPreviewArtifact?: (artifact: ArtifactPreview) => void;
}

function getPreviewableLanguage(lang: string): 'html' | 'svg' | 'mermaid' | null {
  const norm = lang.trim().toLowerCase();
  if (norm === 'html' || norm === 'htm') return 'html';
  if (norm === 'svg' || norm === 'xml-svg') return 'svg';
  if (norm === 'mermaid') return 'mermaid';
  return null;
}

function CodeBlock({ language, code, onPreviewArtifact }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const previewLang = getPreviewableLanguage(language);

  const highlightedHtml = useMemo(() => {
    try {
      if (language && hljs.getLanguage(language)) {
        return hljs.highlight(code, { language, ignoreIllegals: true }).value;
      }
      return hljs.highlightAuto(code).value;
    } catch {
      return null;
    }
  }, [code, language]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  return (
    <div className="my-3.5 rounded-2xl overflow-hidden border border-[#DDE3EA] dark:border-[#333537] bg-[#1E1F20] text-[#E3E3E3]">
      <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[#282A2C] border-b border-[#333537]">
        <span className="text-xs font-mono text-[#9AA0A6] select-none">
          {language || 'plaintext'}
        </span>
        <div className="flex items-center gap-1.5">
          {previewLang && onPreviewArtifact && (
            <button
              type="button"
              onClick={() =>
                onPreviewArtifact({
                  language: previewLang,
                  code,
                  title: `${previewLang.toUpperCase()} Canvas Preview`,
                })
              }
              aria-label={`Preview ${previewLang} artifact`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#4285F4]/20 hover:bg-[#4285F4]/30 text-[#8AB4F8] transition-colors cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Preview</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            aria-label={`Copy ${language || 'code'} snippet`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-[#E3E3E3] hover:bg-[#333537] transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#9AA0A6]" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto p-4 text-[0.84375rem] leading-relaxed font-mono">
        {highlightedHtml ? (
          <pre className="m-0">
            <code
              className="hljs"
              dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            />
          </pre>
        ) : (
          <pre className="m-0">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}

interface MarkdownRendererProps {
  content: string;
  onPreviewArtifact?: (artifact: ArtifactPreview) => void;
}

export function MarkdownRenderer({ content, onPreviewArtifact }: MarkdownRendererProps) {
  return (
    <div className="markdown-body text-[0.96875rem] sm:text-[1rem] leading-7 text-[#1F1F1F] dark:text-[#E3E3E3] break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-([\w-]+)/.exec(className || '');
            const rawCode = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || rawCode.includes('\n');

            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] || ''}
                  code={rawCode}
                  onPreviewArtifact={onPreviewArtifact}
                />
              );
            }

            return (
              <code
                className="px-1.5 py-0.5 rounded-md text-[0.875em] font-mono bg-[#E9EEF6] dark:bg-[#282A2C] text-[#1F1F1F] dark:text-[#E3E3E3]"
                {...props}
              >
                {children}
              </code>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
          a({ href, children, ...props }) {
            const safeHref =
              href && /^(https?:|mailto:)/i.test(href) ? href : undefined;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#1A73E8] dark:text-[#8AB4F8] underline decoration-[#1A73E8]/40 dark:decoration-[#8AB4F8]/40 underline-offset-2 hover:decoration-current transition-colors"
                {...props}
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto my-3 rounded-xl border border-[#DDE3EA] dark:border-[#333537]">
                <table className="m-0">{children}</table>
              </div>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
