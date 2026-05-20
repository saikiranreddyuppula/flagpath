import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import EnvironmentSwitcher from './EnvironmentSwitcher';
import ThemeToggle from './ThemeToggle';
import CommandPalette from '@/components/CommandPalette';

export default function Topbar() {
  const location = useLocation();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Hide environment switcher on audit, settings, and api-keys pages.
  const showEnv =
    !location.pathname.startsWith('/audit') &&
    !location.pathname.startsWith('/settings') &&
    !location.pathname.includes('/api-keys');

  useEffect(() => {
    function down(e) {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  return (
    <>
      <header className="z-30 flex h-14 shrink-0 items-center gap-3 border-b bg-background px-6">
        {showEnv && <EnvironmentSwitcher />}
        <div className="relative ml-auto w-72">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search flags, segments, keys…"
            className="pl-8 cursor-pointer"
            onFocus={(e) => {
              e.target.blur();
              setPaletteOpen(true);
            }}
            onClick={() => setPaletteOpen(true)}
            readOnly
          />
          <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-100 sm:inline-flex">
            <span className="text-xs">⌘</span>K
          </kbd>
        </div>
        <ThemeToggle />
      </header>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  );
}
