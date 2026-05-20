import Sidebar from './Sidebar';
import Topbar from './Topbar';

export default function AppShell({ children }) {
  // Layout strategy: viewport-tall flex row with two children.
  //   - Left:  Sidebar — sticky h-screen so it stays pinned while main scrolls.
  //   - Right: A flex column whose <main> scrolls independently.
  // We avoid `min-h-screen` on a parent that also flexes, because that lets
  // the sidebar stretch with content height (the original bug).
  return (
    <div className="flex h-screen min-h-screen w-full overflow-hidden bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-screen-2xl px-6 py-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
