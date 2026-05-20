import { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  FileCode2,
  Terminal,
  Coffee,
  Gem,
  Cpu,
  Copy,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

import { LANGUAGES, renderSnippet, findLanguage } from './SdkSnippets';

const STORAGE_KEY_LANG = 'flagstone-sdk-lang';
const STORAGE_KEY_TAB = 'flagstone-sdk-tab';

// Icon set: lucide-react has no per-language icons, so we use thematically
// adjacent ones plus inline mono-text fallbacks for ones we deliberately want
// to read as language names rather than abstract icons.
const LANG_ICONS = {
  javascript: FileCode2,   // braces feel
  python: Code2,           // generic code icon — Python lacks a snake glyph
  go: Cpu,                 // server/back-end
  rust: Gem,               // gear/gem nod to Rust mascot
  java: Coffee,            // famously associated with Java
  curl: Terminal,          // shell command
};

function LanguageButton({ lang, active, onSelect }) {
  const Icon = LANG_ICONS[lang.id] || Code2;
  return (
    <button
      type="button"
      onClick={() => onSelect(lang.id)}
      aria-pressed={active}
      className={cn(
        'flex flex-col items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium transition-colors',
        active
          ? 'border-primary bg-primary/10 text-primary'
          : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground',
      )}
    >
      <Icon className="h-5 w-5" />
      <span>{lang.label}</span>
    </button>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const handle = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Copied.');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };
  return (
    <Button size="sm" variant="outline" onClick={handle} className="gap-1.5">
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

/**
 * Right-side drawer ("Sheet") showing a flag's SDK snippet across languages,
 * templated with the current `flagKey` + `environmentKey`. Replaces the old
 * `<DropdownMenu>` "SDK snippet" trigger.
 *
 * The user's last-selected language and JS sub-tab are persisted to
 * `localStorage` for stickiness.
 */
export default function SdkSnippetDrawer({
  open,
  onOpenChange,
  flagKey,
  environmentKey,
  trigger,
}) {
  const [language, setLanguage] = useState(() => {
    if (typeof window === 'undefined') return 'javascript';
    return localStorage.getItem(STORAGE_KEY_LANG) || 'javascript';
  });
  const [jsTab, setJsTab] = useState(() => {
    if (typeof window === 'undefined') return 'node';
    return localStorage.getItem(STORAGE_KEY_TAB) || 'node';
  });

  useEffect(() => {
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY_LANG, language);
  }, [language]);
  useEffect(() => {
    if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY_TAB, jsTab);
  }, [jsTab]);

  const activeLang = useMemo(() => findLanguage(language), [language]);
  const { install, code } = useMemo(
    () => renderSnippet({ language, tabId: jsTab, flagKey, environmentKey }),
    [language, jsTab, flagKey, environmentKey],
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger}
      <SheetContent side="right" className="w-full sm:max-w-[480px] flex flex-col p-0">
        <div className="border-b px-6 pt-6 pb-4">
          <SheetHeader>
            <SheetTitle>SDK snippet</SheetTitle>
            <SheetDescription>
              Drop this into your app to evaluate{' '}
              <code className="font-mono text-xs bg-muted px-1 py-0.5 rounded">{flagKey}</code>{' '}
              in{' '}
              <code className="font-mono text-xs bg-muted px-1 py-0.5 rounded">
                {environmentKey || 'production'}
              </code>
              .
            </SheetDescription>
          </SheetHeader>
        </div>

        <ScrollArea className="flex-1">
          <div className="space-y-5 px-6 py-5">
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-2">Language</div>
              <div className="grid grid-cols-3 gap-2">
                {LANGUAGES.map((l) => (
                  <LanguageButton
                    key={l.id}
                    lang={l}
                    active={l.id === language}
                    onSelect={setLanguage}
                  />
                ))}
              </div>
            </div>

            {activeLang.tabs && (
              <div>
                <div className="text-xs font-medium text-muted-foreground mb-2">Runtime</div>
                <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
                  {activeLang.tabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setJsTab(t.id)}
                      className={cn(
                        'rounded-sm px-3 py-1 text-xs font-medium transition-colors',
                        t.id === jsTab
                          ? 'bg-background shadow-sm text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-medium text-muted-foreground">Install</div>
                <CopyButton text={install} />
              </div>
              <pre className="font-mono text-xs bg-muted rounded-md p-3 overflow-x-auto whitespace-pre-wrap break-all">
                {install}
              </pre>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-medium text-muted-foreground">Snippet</div>
                <CopyButton text={code} />
              </div>
              <pre className="font-mono text-xs bg-muted rounded-md p-3 overflow-auto leading-relaxed">
                {code}
              </pre>
            </div>

            <p className="text-xs text-muted-foreground">
              Set <code className="font-mono">FLAGSTONE_SDK_KEY</code> to a key scoped to this
              environment — create one under <strong>API keys</strong>.
            </p>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
