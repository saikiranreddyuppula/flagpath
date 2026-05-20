import { NavLink, Outlet } from 'react-router-dom';
import { Building2, Users as UsersIcon, ShieldCheck, UsersRound, FolderLock } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Org-scoped settings hub. The user-scoped Profile lives at `/profile`,
 * reachable from the avatar dropdown — keeping personal preferences out of
 * the org admin surface (and out of the sidebar nav).
 *
 * Sub-pages render via <Outlet/>. We render the org admin sections here even
 * when permissions are stale; route/API guards still enforce access, while
 * admins do not lose navigation after an RBAC schema upgrade.
 */
export default function SettingsLayout() {
  const items = [
    { to: '/settings/organization', label: 'Overview', icon: Building2 },
    { to: '/settings/users', label: 'Users', icon: UsersIcon },
    { to: '/settings/teams', label: 'Teams', icon: UsersRound },
    { to: '/settings/roles', label: 'Roles & permissions', icon: ShieldCheck },
    { to: '/settings/project-roles', label: 'Project roles', icon: FolderLock },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Organization-wide configuration. Personal preferences live under{' '}
          <a href="/profile" className="underline underline-offset-2">your profile</a>.
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-[200px_1fr]">
        <nav className="flex flex-col gap-1">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/settings/organization'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                  'text-foreground/80 hover:bg-accent hover:text-accent-foreground',
                  isActive && 'bg-accent text-foreground',
                )
              }
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <section className="min-w-0">
          <Outlet />
        </section>
      </div>
    </div>
  );
}
