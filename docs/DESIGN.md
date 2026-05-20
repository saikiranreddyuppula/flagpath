# Flagstone — UX/UI Design Specification

> Implementation contract for the frontend. Pure-JS React + Vite + Tailwind 3 + shadcn/ui.
> Blue theme, light + dark. Inter (sans) + JetBrains Mono (mono). Lucide icons.

This spec is opinionated. Where a frontend agent has a choice, I have already made it.
Do not deviate without an explicit follow-up.

---

## 1. Design system

### 1.1 Color tokens (paste verbatim into `frontend/src/index.css`)

The HSL values below are the official "blue" shadcn theme, *not* the default slate. Primary
is `221.2 83.2% 53.3%` (saturated brand blue). Sidebar tokens follow the shadcn v0.9+
sidebar component schema. Charts use the official `chart-1..5` quintet.

```css
@layer base {
  :root {
    /* Surface */
    --background: 0 0% 100%;
    --foreground: 222.2 84% 4.9%;
    --card: 0 0% 100%;
    --card-foreground: 222.2 84% 4.9%;
    --popover: 0 0% 100%;
    --popover-foreground: 222.2 84% 4.9%;

    /* Brand */
    --primary: 221.2 83.2% 53.3%;
    --primary-foreground: 210 40% 98%;

    /* Neutrals */
    --secondary: 210 40% 96.1%;
    --secondary-foreground: 222.2 47.4% 11.2%;
    --muted: 210 40% 96.1%;
    --muted-foreground: 215.4 16.3% 46.9%;
    --accent: 210 40% 96.1%;
    --accent-foreground: 222.2 47.4% 11.2%;

    /* Status */
    --destructive: 0 84.2% 60.2%;
    --destructive-foreground: 210 40% 98%;

    /* Borders / focus */
    --border: 214.3 31.8% 91.4%;
    --input: 214.3 31.8% 91.4%;
    --ring: 221.2 83.2% 53.3%;

    /* Charts (used in audit sparkline + rollout viz) */
    --chart-1: 221.2 83.2% 53.3%;
    --chart-2: 212 95% 68%;
    --chart-3: 216 92% 60%;
    --chart-4: 210 40% 50%;
    --chart-5: 200 70% 45%;

    /* Sidebar */
    --sidebar-background: 210 40% 98%;
    --sidebar-foreground: 222.2 84% 4.9%;
    --sidebar-primary: 221.2 83.2% 53.3%;
    --sidebar-primary-foreground: 210 40% 98%;
    --sidebar-accent: 210 40% 94%;
    --sidebar-accent-foreground: 222.2 47.4% 11.2%;
    --sidebar-border: 214.3 31.8% 91.4%;
    --sidebar-ring: 221.2 83.2% 53.3%;

    --radius: 0.5rem;
  }

  .dark {
    /* Surface */
    --background: 222.2 84% 4.9%;
    --foreground: 210 40% 98%;
    --card: 222.2 84% 4.9%;
    --card-foreground: 210 40% 98%;
    --popover: 222.2 84% 4.9%;
    --popover-foreground: 210 40% 98%;

    /* Brand (slightly brighter for dark) */
    --primary: 217.2 91.2% 59.8%;
    --primary-foreground: 222.2 47.4% 11.2%;

    /* Neutrals */
    --secondary: 217.2 32.6% 17.5%;
    --secondary-foreground: 210 40% 98%;
    --muted: 217.2 32.6% 17.5%;
    --muted-foreground: 215 20.2% 65.1%;
    --accent: 217.2 32.6% 17.5%;
    --accent-foreground: 210 40% 98%;

    /* Status */
    --destructive: 0 62.8% 30.6%;
    --destructive-foreground: 210 40% 98%;

    /* Borders / focus */
    --border: 217.2 32.6% 17.5%;
    --input: 217.2 32.6% 17.5%;
    --ring: 224.3 76.3% 48%;

    /* Charts */
    --chart-1: 217.2 91.2% 59.8%;
    --chart-2: 212 95% 68%;
    --chart-3: 216 92% 60%;
    --chart-4: 210 40% 60%;
    --chart-5: 200 70% 55%;

    /* Sidebar */
    --sidebar-background: 222.2 47% 7%;
    --sidebar-foreground: 210 40% 98%;
    --sidebar-primary: 217.2 91.2% 59.8%;
    --sidebar-primary-foreground: 222.2 47.4% 11.2%;
    --sidebar-accent: 217.2 32.6% 14%;
    --sidebar-accent-foreground: 210 40% 98%;
    --sidebar-border: 217.2 32.6% 17.5%;
    --sidebar-ring: 217.2 91.2% 59.8%;
  }

  * { @apply border-border; }
  body { @apply bg-background text-foreground font-sans antialiased; }
}
```

### 1.2 Typography

Use Inter (variable) and JetBrains Mono (variable). Self-host via `@fontsource-variable/inter`
and `@fontsource-variable/jetbrains-mono` (no Google Fonts at runtime).

`tailwind.config.js` snippet:

```js
fontFamily: {
  sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
  mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
},
fontSize: {
  // shadcn defaults are fine; explicit overrides:
  xs:   ['0.75rem',  { lineHeight: '1rem'    }],
  sm:   ['0.875rem', { lineHeight: '1.25rem' }],
  base: ['0.9375rem',{ lineHeight: '1.5rem'  }],   // 15px body — denser dashboard
  lg:   ['1.0625rem',{ lineHeight: '1.625rem'}],
  xl:   ['1.25rem',  { lineHeight: '1.75rem' }],
  '2xl':['1.5rem',   { lineHeight: '2rem'    }],
}
```

Use `font-mono` for: flag keys, segment keys, project keys, env keys, API key prefixes,
JSON variant editor, evaluation reasons, audit `payload` blobs.

### 1.3 Spacing & radii

- `--radius: 0.5rem` (8px). Cards/inputs use `rounded-md` (= `calc(var(--radius) - 2px)` = 6px),
  buttons `rounded-md`, dialogs `rounded-lg`, badges `rounded-full`.
- App container max width `max-w-screen-2xl` (1536px). Page content padded `px-6 py-6`.
- Sidebar width: `w-64` (256px) expanded, `w-14` (56px) collapsed. Fixed.
- Top bar height: `h-14` (56px).
- Table row height: `h-12` (48px). Compact tables (audit) `h-10` (40px).
- Section gap inside a page: `space-y-6`. Form field gap: `space-y-4`.

### 1.4 Iconography

`lucide-react` only. Default icon size `h-4 w-4` inside buttons and chips, `h-5 w-5` in
sidebar nav, `h-3.5 w-3.5` inside badges. Stroke width default (2). Color inherits.

Canonical icons (use these exact names so the build is consistent):

- `Flag` — flags
- `Users` — segments
- `History` — audit log
- `Settings` — settings
- `KeyRound` — API keys
- `Layers` — environments
- `FolderKanban` — projects
- `ChevronsUpDown` — project switcher trigger
- `Plus` — primary "+ New …" buttons
- `Search` — top-bar search
- `Sun` / `Moon` — theme toggle
- `Bell` — (reserved, not in MVP)
- `LogOut` — user menu
- `Copy` — copy-to-clipboard
- `GripVertical` — drag handle on rules
- `Trash2` — delete
- `Pencil` — edit
- `MoreHorizontal` — row action menus
- `Archive` — archive/unarchive
- `Check` / `X` — confirm/cancel inline
- `AlertTriangle` — destructive confirms, error states
- `Loader2` — spinners (`animate-spin`)
- `CircleCheck` — success states
- `Inbox` — empty states
- `Filter` — filter popover trigger
- `ArrowUpDown` — sortable column headers
- `ChevronDown` — accordions, selects

---

## 2. App shell

Two-column layout. Sidebar fixed-left. Top bar spans only the main column (i.e. starts
right of the sidebar). Main content scrolls; sidebar and top bar do not.

**Breakpoints:**
- `< md` (768px): sidebar collapses to a drawer (`Sheet`) opened by a hamburger in the top bar.
- `>= md`: sidebar shown as `w-14` (icons only).
- `>= lg` (1024px): sidebar `w-64` (icons + labels). Default.

```
+----------+--------------------------------------------------------------+
|          |  [env: production v]  [search...        ]  [+ New flag] [☼] |  <- top bar h-14
| Flagstone|                                                              |
| ▼ acme   +--------------------------------------------------------------+
|          |                                                              |
|  Flag    |                                                              |
|  Seg     |                                                              |
|  Aud     |                  MAIN CONTENT (max-w-screen-2xl)             |
|  Set     |                                                              |
|          |                                                              |
|          |                                                              |
|          |                                                              |
|          |                                                              |
|          |                                                              |
|          |                                                              |
|  ──────  |                                                              |
|  ◐ admin |                                                              |
+----------+--------------------------------------------------------------+
   w-64                                ~ flex-1
```

**Sidebar contents (top to bottom):**

1. **Brand block** (`h-14`, border-b): Flagstone wordmark in `font-semibold`, primary blue.
2. **Project switcher** — full-width `Button variant="outline"` with `FolderKanban` icon,
   project name, `ChevronsUpDown` on right. Opens a `Popover` containing a `Command` list
   of projects with search; bottom of popover has a sticky "+ New project" `CommandItem`.
3. **Primary nav** — `<nav>` with four items, each is a `Link` rendered as a `Button
   variant="ghost"` full-width, left-aligned, with icon + label. Active route gets
   `bg-sidebar-accent text-sidebar-primary font-medium` and a 2px left border in primary.
   - `Flag`     → `/projects/:projectKey/flags`
   - `Users`    → `/projects/:projectKey/segments`
   - `History`  → `/audit`
   - `Settings` → `/settings/profile` (admins land on `/settings/users`)
4. **Spacer** `flex-1`.
5. **User menu** — bottom block, `Separator` above. `DropdownMenu` triggered by a row
   showing `Avatar` (initials), email truncated, `MoreHorizontal`. Items: "Profile",
   "Theme: Light/Dark/System" (sub), "Sign out" (destructive variant).

**Top bar (left to right):**

1. **Environment switcher pill** — shadcn `Select` styled as a pill. Trigger shows a small
   colored dot (env color) + env name. Width `w-44`. Only present on flag-detail and
   targeting-relevant pages — hidden on `/audit`, `/settings/*`, `/projects/.../api-keys`.
2. **Spacer** `flex-1`.
3. **Search** — `Input` with `Search` icon prefix, `w-72`, placeholder
   `"Search flags, segments, keys…"`. Opens a `Command` palette (`Cmd/Ctrl+K`) over a
   `Dialog` with grouped results. (Phase 1: search only flags; Phase 2: include segments.)
4. **+ New flag** — `Button` (primary), only on flags list page; on other pages this slot
   contextually shows "+ New segment", "+ New environment", etc.
5. **Theme toggle** — `Button variant="ghost" size="icon"` with `Sun`/`Moon`.

---

## 3. Page-by-page specs

> Notation: `Component` = shadcn/ui component, `route` = react-router path,
> `state X` = behavior at that state.

### 3.1 `/login`

**Purpose:** authenticate the dashboard user. Two visual modes:
(a) regular login, (b) **first-run change-password** when the bootstrap password was
detected (server returns `force_password_change: true` after a successful login with the
bootstrap password — UI auto-advances to mode (b)).

**Wireframe (centered card on a full-bleed gradient bg):**

```
+----------------------------------------------------------+
|                                                          |
|                  ┌─────────────────────┐                 |
|                  │   Flagstone         │                 |
|                  │   Sign in           │                 |
|                  ├─────────────────────┤                 |
|                  │ Username            │                 |
|                  │ [admin___________]  │                 |
|                  │                     │                 |
|                  │ Password            │                 |
|                  │ [••••••••••••••••]  │                 |
|                  │                     │                 |
|                  │ [    Sign in     ]  │                 |
|                  ├─────────────────────┤                 |
|                  │ ⓘ First run? The    │                 |
|                  │   bootstrap password│                 |
|                  │   was printed to    │                 |
|                  │   your server logs. │                 |
|                  └─────────────────────┘                 |
|                                                          |
+----------------------------------------------------------+
```

After successful login with `force_password_change: true`, replace card body with:

```
┌─────────────────────────┐
│ Set a new password      │
├─────────────────────────┤
│ New password            │
│ [••••••••••••••••]      │
│ Confirm password        │
│ [••••••••••••••••]      │
│                         │
│ Min 12 chars. Mix of    │
│ letters, numbers, sym.  │
│                         │
│ [   Save & continue   ] │
└─────────────────────────┘
```

**Components:** `Card`, `CardHeader`, `CardContent`, `CardFooter`, `Form`, `FormField`,
`Label`, `Input`, `Button`, `Alert` (info note).

**Empty state:** N/A.
**Loading state:** submit button shows `Loader2 animate-spin` and label "Signing in…",
form disabled.
**Error state:** `Alert variant="destructive"` above the form: "Invalid username or
password." On password-change validation: inline `FormMessage` per field.
**Key interactions:**
- Enter submits.
- Caps Lock on password field shows a small `Tooltip` "Caps Lock is on".
- After successful login → redirect to `/` (which redirects to default project).

---

### 3.2 `/`

**Purpose:** route-only. On mount: if user has projects, navigate to
`/projects/<defaultProjectKey>/flags`. The "default project" is the most-recently-visited
project in `localStorage` falling back to the first project in `GET /projects`.
If the user has zero projects (admin only — members can't reach this state), navigate
to a setup screen `/projects/new`.

**No UI of its own** beyond a centered `Skeleton` block while resolving.

---

### 3.3 `/projects/:projectKey/flags` — flag list

**Purpose:** primary working surface. Browse, search, filter, and toggle flags per env.

**Wireframe:**

```
Flags                                            [+ New flag]
─────────────────────────────────────────────────────────────
[ search... 🔍 ] [ Type ▾ ] [ Tag ▾ ] [ ☐ archived ] [ × Clear ]
─────────────────────────────────────────────────────────────
┌────────────────────────────────────────────────────────────────────────────┐
│ NAME                  KEY              TYPE    DEV  STG  PRD  UPDATED  OWNER│
├────────────────────────────────────────────────────────────────────────────┤
│ ★ New checkout flow   new-checkout     bool    ●    ●    ○    2d ago   AS  │
│   Pricing experiment  pricing-exp      string  ●    ◐    ○    5h ago   JL  │
│   Beta nav            beta-nav         bool    ●    ●    ●    1w ago   AS  │
│   Maintenance banner  maint-banner     bool    ○    ○    ○    1mo ago  ‐   │
│ …                                                                            │
└────────────────────────────────────────────────────────────────────────────┘
                                                  ‹ 1 2 3 4 … 12 ›
```

Pills legend: `●` enabled-on (filled `bg-primary`), `◐` rolled-out partial (half-fill),
`○` enabled-off (outlined), `–` archived. Hover any pill → `Tooltip` showing
`"<env>: on (rule: enterprise-users)"` or similar.

Row click → `/projects/:projectKey/flags/:flagKey`. Row right-click / `MoreHorizontal`
button → `DropdownMenu` (Edit, Duplicate, Archive, Delete).

**Components:** `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableCell`, `Input`
(search), `DropdownMenu` (filters), `Popover` (Tag filter with `Command` multi-select),
`Switch` (archived toggle), `Badge` (per-env status pill — actually a custom dot
component, but uses Badge tokens), `Button`, `Skeleton`.

**Empty state** (no flags at all):

```
                ┌──────────────┐
                │   ⚑          │
                │              │
                │ No flags yet │
                │              │
                │ Flags let you│
                │ ship safely. │
                │              │
                │[+ New flag ] │
                └──────────────┘
```

Component: centered `Card` with `Inbox` lucide icon at 48px in muted color.

**Empty state** (filters return zero): inline message in table body
"No flags match these filters. [Clear filters]".

**Loading state:** 8 `Skeleton` table rows of fixed height `h-12`. Filter bar and header
render normally (no skeleton).

**Error state:** `Alert variant="destructive"` above table: "Couldn't load flags. [Retry]".
Last good data stays visible if available (stale-while-revalidate).

**Key interactions:**
- Search input is debounced 200ms; updates URL `?q=`.
- Type filter: bool / string / number / json. Stored in `?type=`.
- Tag filter: multi-select, comma-joined in `?tag=`.
- Archived toggle: `?archived=true` includes archived rows (rendered with
  `text-muted-foreground` and `Archive` icon prefix).
- Sort: clicking column header toggles asc/desc on `name`, `updated_at`. Stored in
  `?sort=updated_at:desc`.
- Per-env pill click does **not** toggle from the list (would be too easy to misfire).
  Toggling lives only on the flag detail page. Pills are read-only here.
- Pagination: cursor-based; "Showing 1–25 of 312". `PageSize=25` is fixed for MVP.

---

### 3.4 `/projects/:projectKey/flags/:flagKey` — flag detail

**Purpose:** the heart of the product. Manage targeting per env, edit variants, view
history, and configure the flag.

**Header zone (always visible):**

```
[ ← Back ] Flag · new-checkout                      [Archive] [⋯]
─────────────────────────────────────────────────────────────────
New checkout flow                                  bool · created 2d ago
Description: Routes traffic to the redesigned checkout page.   [edit]

[ Targeting ]  [ Variants ]  [ Settings ]  [ History ]
```

`Tabs` component, default `Targeting`. Tab state encoded in URL hash (`#targeting`,
`#variants`, etc.).

#### 3.4.1 Targeting tab (centerpiece)

Sub-header is an env switcher (separate from top-bar one — duplicated here on purpose
for affordance). Rendered as `Tabs` with one tab per env, plus a colored dot.

```
┌── dev ──┬── staging ──┬── production ──┐
│         │             │                │
└─────────┴─────────────┴────────────────┘
[ ◉ Enabled in dev ]                                [ Save changes ]

If enabled, evaluate rules in order. First match wins.

┌────────────────────────────────────────────────────────────────┐
│ ⋮⋮  Rule 1 — "Enterprise customers"                       ⋯ × │
│     IF                                                         │
│       plan         is in       [enterprise] [pro] +            │
│       AND                                                      │
│       email        ends with   [@acme.com] +                   │
│     THEN                                                       │
│       Serve  (◉) variant: [ on   ▾ ]                           │
│              ( ) percentage rollout                            │
│  + Add condition                                               │
└────────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────────┐
│ ⋮⋮  Rule 2 — "Beta segment"                              ⋯ × │
│     IF user is in segment [beta-testers ▾]                    │
│     THEN Serve percentage:  on 50%  ─┃───  off 50%             │
│          Bucket by [userId ▾]                                  │
└────────────────────────────────────────────────────────────────┘
                          [ + Add rule ]

────────────────────────────────────────────────────────────────
 Default rollout (when no rule matches)
   ( ) Serve a single variant: [ off ▾ ]
   (◉) Percentage rollout
       on  10%  ─┃──────────  off 90%
       Bucket by [ userId ▾ ]
────────────────────────────────────────────────────────────────
```

**Rule card anatomy:**

- `Card` with `p-5`. `GripVertical` handle on the far left for drag-to-reorder.
- Editable rule description (h3, click to edit inline → `Input`).
- IF block: stack of condition rows (see §4 for the full conditions builder).
- THEN block: `RadioGroup` with two options: single-variant or percentage rollout.
  Selecting "percentage rollout" reveals the rollout widget (§5).
- Footer: `Button variant="ghost"` "+ Add condition" plus a `MoreHorizontal` menu
  (Duplicate rule, Delete rule).

**Drag-to-reorder:** uses `dnd-kit` (sortable). While dragging, the row gains
`opacity-60` and a primary outline. Other rows animate via `transform`.

**Default rollout:** identical to a rule's THEN block but always present, never
re-orderable, separated by a `Separator` and the label "Default rollout".

**Save flow:**

- Save button is `disabled` when there are no unsaved changes; turns primary when dirty.
- Click "Save changes" → if approval required for this env: opens `ApprovalRequestDialog`
  (see below). Otherwise: PATCH and `toast.success("Saved targeting for production.")`.
- "Discard" appears next to Save when dirty: `Button variant="ghost"`.
- Confirm-on-leave: react-router blocker prompt "You have unsaved changes. Leave anyway?".

**ApprovalRequestDialog:** a `Dialog`. Body: a diff summary (rules added/removed/updated)
in `font-mono text-sm`. A `Textarea` for change description (required). A reviewer
`Select` (multi). Buttons: "Cancel", "Submit for approval" (primary).

After submission: badge near the top of the page reads
`"Pending approval — submitted 2m ago by admin@acme.com [view]"` (`Badge variant="outline"`
with `Clock` icon prefix). Targeting form becomes read-only until approved/rejected.

**Components:** `Tabs`, `Card`, `Switch`, `Button`, `Select`, `Input`, `Badge`,
`Separator`, `Dialog`, `Textarea`, `RadioGroup`, `Tooltip`, `DropdownMenu`,
`ScrollArea` (for very long rule lists), `Skeleton`.

**Empty state** (no rules yet): inside the rules area, a dashed-border drop zone:

```
        +----------------------------+
        |   No targeting rules yet.  |
        |   Everyone gets the        |
        |   default rollout.         |
        |   [ + Add your first rule ]|
        +----------------------------+
```

**Loading state:** 2 rule-card skeletons (`Skeleton h-48`).
**Error state:** `Alert variant="destructive"` at top of tab.
**Key interactions:** ⌘/Ctrl+S triggers Save. Esc cancels inline edits.

#### 3.4.2 Variants tab

For multivariate flags, edit the variant list. Shows a `Table` with columns:
`Key | Value | Default? | ⋯`. Add via "+ Add variant" button.
Value editor depends on flag type:
- bool: a `Switch` between true/false.
- string: `Input`.
- number: `Input type=number`.
- json: a `Textarea font-mono` with client-side JSON validation; invalid → red border +
  `FormMessage`.

Default variant is enforced by a `RadioGroup` in the Default? column.

Cannot remove a variant referenced by any rule in any env — show a `Tooltip` on the
disabled delete button: "In use by 2 rules across dev, staging."

#### 3.4.3 Settings tab

A `Form`. Fields: Name, Key (read-only post-create, with `Copy` button), Description
(`Textarea`), Tags (chip input via `Command`), Owner (`Select` of users), Approval
required toggles per env (one `Switch` each). Danger zone at bottom in a `Card` with
`border-destructive`: "Archive flag", "Delete flag" (destructive `Button` with
`AlertDialog` confirmation — see §7 microcopy).

#### 3.4.4 History tab

Reverse-chronological list of changes to this flag. Each entry: `Avatar` + actor email,
relative timestamp, action verb ("updated targeting in production"), and an expandable
diff (`json` payload pretty-printed in `font-mono`). Components: `Accordion`, `Avatar`,
`Badge`, `Skeleton`. Empty state: "No history yet." Loading: 5 skeleton rows.

---

### 3.5 `/projects/:projectKey/segments`

Two-pane layout on `lg+`, single-pane on smaller screens.

**Wireframe (lg+):**

```
Segments                                        [+ New segment]
─────────────────────────────────────────────────────────────
+----------------+ +-------------------------------------------+
| [search 🔍]    | |  beta-testers                  [Save] [⋯] |
| ─────────────  | |  Key: beta-testers              ──────────|
| ● beta-testers | |                                            |
|   alpha-users  | |  Description                               |
|   internal     | |  [ Internal employees & VIP customers ]    |
|   acme-org     | |                                            |
|   …            | |  Conditions  (match all — AND only)        |
|                | |  ┌───────────────────────────────────┐    |
|                | |  │ email   ends with [@acme.com]     │    |
|                | |  │ AND                                │    |
|                | |  │ plan    in        [pro][enterprise]│    |
|                | |  └───────────────────────────────────┘    |
|                | |                                            |
|                | |  + Add condition                           |
+----------------+ +-------------------------------------------+
   w-64                            flex-1
```

Left pane: scrollable list, click to select; "+ New segment" button at top.
Right pane: editor identical to a single rule's IF block (see §4) — but with no THEN block
(segments don't serve variants, they're just predicates). Save button in pane header.

**Components:** `Card`, `Input`, `Button`, `Separator`, `ScrollArea`, plus the conditions
builder primitives.

**Empty state** (no segments): single full-width card "No segments yet. [+ New segment]".
**Loading state:** left pane: 6 `Skeleton` lines. Right pane: empty placeholder.
**Error state:** `Alert variant="destructive"` at top of right pane.
**Key interactions:** click left list to select; unsaved-changes guard on switch.

---

### 3.6 `/projects/:projectKey/environments`

```
Environments                                  [+ New environment]
─────────────────────────────────────────────────────────────
┌────────────────────────────────────────────────────────────┐
│ ●  dev          Development           14 flags     [⋯]    │
│ ●  staging      Staging               14 flags     [⋯]    │
│ ●  production   Production            14 flags     [⋯]    │
└────────────────────────────────────────────────────────────┘
```

`Table`. Each row: color dot, key (`font-mono`), name, flag count, action menu (Edit,
Delete). "+ New environment" opens a `Dialog`:

```
New environment
─────────────────────────────────────────
Name        [ Production EU       ]
Key         [ production-eu       ]   (slug-cased, lowercase, validated)
Color       [ ●●●●●●●●●●●● ]            (12 swatches: blues, gray, green, amber, red,
                                         pink, purple, teal — hex picker hidden behind
                                         "Custom…" text button)
                                  [ Cancel ] [ Create ]
```

Color picker = grid of 12 swatches as `Button variant="outline" size="icon"` with the
swatch as background, each with `aria-label` = name. Selected swatch has a primary ring.

**Components:** `Table`, `Dialog`, `Form`, `Input`, `Button`, `Badge`, `AlertDialog`
(delete confirm).

**Empty state:** N/A — every project always has at least `production` (server-seeded).
**Loading/Error:** standard skeleton table / destructive alert.
**Key interaction:** can't delete an env if it has any non-default flag state — disabled
button + tooltip "Has overrides for 4 flags".

---

### 3.7 `/projects/:projectKey/api-keys`

```
API keys                                            [+ New key]
─────────────────────────────────────────────────────────────
┌────────────────────────────────────────────────────────────┐
│ NAME           KIND    ENV         PREFIX        LAST USED  │
├────────────────────────────────────────────────────────────┤
│ web-prod       client  production  flg_ck_8f…   3m ago      │
│ ci-eval        server  staging     flg_sk_a2…   never       │
│ mobile-ios     sdk     production  flg_ck_71…   12d ago     │
└────────────────────────────────────────────────────────────┘
```

Action menu per row: Revoke (destructive). No edit — keys are immutable.

**+ New key dialog:**

```
New API key
─────────────────────────────────────────
Name         [ web-prod              ]
Kind         ( ) Server-side eval (sk)
             (◉) Client SDK (ck)
             ( ) Generic SDK
Environment  [ production  ▾ ]
                                 [ Cancel ] [ Create ]
```

After "Create", dialog **does not close**; instead replaces its body with the
**copy-once view**:

```
✓ Key created — copy it now
─────────────────────────────────────────
This is the only time you'll see the
full key. Store it somewhere safe.

flg_ck_8f3a91b22e...c7d4   [ 📋 Copy ]

I have a copy of this key.       [ Close ]
```

Until the user clicks "Close", the dialog is non-dismissable (no overlay click, no Esc).
On close: full key is wiped from React state.

**Components:** `Table`, `Dialog`, `Form`, `RadioGroup`, `Select`, `Button`, `Badge`,
`AlertDialog` (revoke), `Tooltip`, `Toast` (copy confirmation).

**Empty state:** "No API keys yet. SDKs need a key to fetch flag config. [+ New key]".
**Loading state:** 5 skeleton rows.
**Error state:** standard destructive alert.

---

### 3.8 `/audit`

Paginated, filterable timeline. Filters across the top in a `Card`.

```
Audit log
─────────────────────────────────────────────────────────────
[ Actor ▾ ] [ Action ▾ ] [ Resource ▾ ] [ Date range ▾ ] [Clear]
─────────────────────────────────────────────────────────────
2026-05-08
  10:23  AS  updated targeting   flag/new-checkout (production)   [view]
  09:51  JL  created             segment/beta-testers             [view]
2026-05-07
  17:02  AS  toggled off         flag/maint-banner (production)   [view]
  …
                                          ‹ 1 2 3 … 87 ›
```

Each entry is a row: time, `Avatar`, action badge (color-coded: create=primary,
update=secondary, delete=destructive, toggle=accent), resource link
(`font-mono`, clicks into the resource), `[view]` opens a `Sheet` with full payload diff.

**Sheet contents:** title "Audit entry", actor block, before/after JSON in two columns
(`<pre>` with `font-mono text-xs`), close button.

**Components:** `Card`, `Table` or simple `<ul>`, `Avatar`, `Badge`, `DropdownMenu`
(filters), `Popover` (date range with two `Calendar` components), `Sheet`, `Skeleton`,
`Pagination`.

**Empty state:** "No activity yet."
**Loading state:** 10 skeleton rows.
**Error state:** destructive alert.

---

### 3.9 `/settings/users` (admin only)

Members hitting this URL get a 403 and redirect to `/settings/profile`.

```
Users                                              [+ Invite]
─────────────────────────────────────────────────────────────
┌────────────────────────────────────────────────────────────┐
│ EMAIL                  ROLE      LAST LOGIN       [⋯]      │
├────────────────────────────────────────────────────────────┤
│ admin@acme.com         admin     just now                  │
│ jen@acme.com           member    2h ago                    │
│ ben@acme.com           member    never                     │
└────────────────────────────────────────────────────────────┘
```

Action menu: Change role (Admin/Member sub), Reset password (admin generates a one-time
link), Remove user (destructive — `AlertDialog`).

**Invite dialog:**

```
Invite user
─────────────────────────────────────────
Email   [ jen@acme.com           ]
Role    ( ) Admin   (◉) Member
                          [ Cancel ] [ Send invite ]
```

Server returns a one-time invite link (since SMTP is out of scope for MVP). After invite:
dialog flips to a copy-once view identical to the API key dialog:

```
✓ Invite created — share the link
─────────────────────────────────────────
The invitee will set their password
on first login.

https://flagstone.acme.com/invite/abc...   [ 📋 Copy ]

I shared this link.                    [ Close ]
```

**Components:** `Table`, `Dialog`, `RadioGroup`, `Input`, `Button`, `AlertDialog`,
`Badge`, `Toast`.

---

### 3.10 `/settings/profile`

Single-pane form. Fields: Email (read-only), Name (editable), Theme preference
(`RadioGroup`: Light/Dark/System). Then a `Card` for change-password:

```
Change password
─────────────────────────────────────────
Current password   [ ••••••••••••••• ]
New password       [ ••••••••••••••• ]
Confirm new        [ ••••••••••••••• ]
                                  [ Update password ]
```

Password rules visible as a list with green/red checkmarks updating live (length, mixed
case, number, symbol).

**Components:** `Form`, `Input`, `Button`, `Card`, `RadioGroup`, `Toast`.

---

## 4. Conditions builder UX

The conditions builder is used in two places: (a) flag targeting rules (THEN/IF block),
(b) segment editor. The widget is identical in both — a single React component
`<ConditionsBuilder value onChange />`.

**Rule-level semantics:**
- Conditions inside a rule are **AND**'d.
- Rules are evaluated **top-to-bottom; first match wins** (i.e., effectively OR-of-AND
  across rules, with priority).
- Segments only have one "rule" — all conditions are AND'd.

**Single condition row layout:**

```
[ attribute ▾ ] [ operator ▾ ] [   value(s) input   ]   [ × ]
```

### 4.1 Attribute dropdown

shadcn `Select` with a `Command`-style search. Items grouped:

- **Predefined common attributes** (always shown first):
  - `userId`         (string)
  - `email`          (string)
  - `country`        (string)
  - `region`         (string)
  - `plan`           (string)
  - `role`           (string)
  - `orgId`          (string)
  - `appVersion`     (string, semver-aware operators)
  - `platform`       (string: ios/android/web/server)
  - `deviceType`     (string)
  - `language`       (string)
  - `signupDate`     (date)
  - `loggedIn`       (bool)
  - `betaOptIn`      (bool)
- **Custom** — user types a free-form attribute name. The widget remembers all attribute
  names ever used in this project (server-provided list at mount time).

When the active attribute is a `bool`, only the `equals` operator is offered.
When the attribute type is `date`, value input is a `Calendar` popover.
When the attribute is `appVersion`, semver operators (`>`, `<`, `>=`, `<=`, `equals`)
display as `>`, `<`, etc., but server semantics are semver compare.

Trigger style: `Select` with `font-mono` text for the attribute name.

### 4.2 Operator dropdown

shadcn `Select`. Items:

| Display       | Server op       | Value shape           |
|---------------|-----------------|-----------------------|
| in            | `in`            | chips (multi-string)  |
| not in        | `notIn`         | chips (multi-string)  |
| equals        | `equals`        | single value          |
| not equals    | `notEquals`     | single value          |
| contains      | `contains`      | single string         |
| does not contain | `notContains`| single string         |
| starts with   | `startsWith`    | single string         |
| ends with     | `endsWith`      | single string         |
| matches regex | `matchesRegex`  | single regex string   |
| greater than  | `gt`            | single number/version |
| less than     | `lt`            | single number/version |
| ≥             | `gte`           | single number/version |
| ≤             | `lte`           | single number/version |
| is in segment | `inSegment`     | segment picker        |

Operator list filters by attribute type at the client level (e.g. `gt` only shows for
numeric/date/version attributes, but it always shows for "Custom" attributes since type
is unknown).

### 4.3 Values input

The third slot is **dynamic** based on operator:

**Chips** (`in`, `notIn`):
A wrapping `Input`-styled container (`flex flex-wrap gap-1.5 border rounded-md p-1.5
min-h-9`). Each value is a `Badge variant="secondary"` with an `X` button. Typing into
the inline input + Enter (or comma) creates a new chip. Backspace on empty input deletes
last chip. Paste = comma- or newline-split into multiple chips.

```
[ enterprise ×] [ pro ×] [ trial ×]  Add value…
```

**Single input** (most operators):
Plain `Input`. For `matchesRegex`: `font-mono`, with a small live indicator on the right
edge showing "valid" / "invalid" via tiny `Check` / `X` colored icons (client-side regex
parse).

**Segment picker** (`inSegment`):
`Select` listing the project's segments with their key in `font-mono`. Trigger shows
`Users` icon + segment name. "Manage segments" link at bottom of the dropdown navigates
to `/projects/:projectKey/segments`.

### 4.4 Add / remove

- "+ Add condition" is a `Button variant="ghost" size="sm"` with `Plus` icon, placed at
  the bottom of the IF block. Clicking adds a new empty row.
- Each row has a `Button variant="ghost" size="icon"` with `Trash2` to remove.
- Reordering conditions inside a rule is **not** supported (order doesn't affect AND
  semantics). Reordering rules is supported (top-down priority).

### 4.5 Validation

Inline `FormMessage` under any invalid row:
- "Pick an attribute"
- "Pick an operator"
- "Enter at least one value" (chips)
- "Invalid regex"

Save is disabled while any condition is invalid.

---

## 5. Rollout widget

Used in flag-detail rule THEN blocks and the default rollout. Component:
`<RolloutBar variants={[...]} weights={{...}} bucketBy onChange />`.

### 5.1 Visual

A single horizontal bar, full width of its container, height `h-10`, `rounded-md`
`overflow-hidden`. Each variant is a flex segment colored with `--chart-1..--chart-5`
(cycled by variant index). Inside each segment: variant key in `text-xs font-medium`
white/contrasting text + percentage.

Between adjacent segments: a 6px-wide drag handle (vertical bar, cursor `col-resize`,
`bg-background/80` with a subtle inner border). Dragging adjusts the two adjacent
percentages so the total stays at 100. Drag snaps to whole percents; holding Shift
unsnaps to 0.1%.

```
┌─────────────────────────────────────────────────────────────┐
│ on  10%       │   off 90%                                    │
└────────────────┃─────────────────────────────────────────────┘
                ↑ drag handle
```

For a flag with 4 variants: 4 segments, 3 internal drag handles.

Below the bar: per-variant numeric inputs for precise editing (`Input type=number`,
`w-20`, suffix "%"). Editing a number rebalances by spreading the delta proportionally
across the *other* variants. A small "Reset to even" `Button variant="ghost" size="sm"`
is provided.

### 5.2 Bucketing key

Below the bar:

```
Bucket by  [ userId ▾ ]
```

shadcn `Select`. Default item: `userId`. Other built-in options: `email`, `orgId`,
`sessionId`. Plus a "Custom…" item that opens an inline `Input` for any context attribute
name (`font-mono`). The chosen bucketing key is the same one passed through to
MurmurHash3 server- and SDK-side.

### 5.3 Edge cases

- If only 1 variant has weight, the widget collapses to a "Serve <variant>" pill instead
  of a bar (i.e., visually equivalent to single-variant mode). This guards against
  meaningless bars.
- Weights must total 100. The widget enforces invariant on every change. If user pastes
  invalid numbers, show a small `FormMessage` "Weights must total 100."

### 5.4 Components

`Slider` is **not** used (multi-handle is awkward); custom drag with pointer events.
Otherwise: `Input`, `Select`, `Button`, `Tooltip` (showing exact percentage on hover).

---

## 6. Component checklist

Run, in this order, in `frontend/`:

```bash
npx shadcn@latest init                       # blue base color, CSS vars yes
npx shadcn@latest add \
  alert alert-dialog avatar badge button calendar card command \
  dialog dropdown-menu form input label popover radio-group \
  scroll-area select separator sheet skeleton sonner switch \
  table tabs textarea tooltip
```

Full list (alphabetized):

1. `Alert`           — page-level error/info banners
2. `AlertDialog`     — destructive confirmations
3. `Avatar`          — user identity in audit, history, user menu
4. `Badge`           — env pills, role, action verbs, "pending approval", chips
5. `Button`          — everywhere
6. `Calendar`        — audit date range, future scheduled rollouts
7. `Card`            — rule cards, login form, danger zones, env list rows on mobile
8. `Command`         — project switcher, search palette, attribute multi-select
9. `Dialog`          — new flag, new env, invite user, approval submission, key copy-once
10. `DropdownMenu`   — row action menus, user menu, filter triggers
11. `Form`           — react-hook-form integration for every form
12. `Input`          — text fields
13. `Label`          — form labels
14. `Popover`        — tag filter, date range, condition value popovers
15. `RadioGroup`     — single/percentage rollout switch, role picker, theme picker
16. `ScrollArea`     — long rule lists, segment list, sheet bodies
17. `Select`         — attribute, operator, env switcher, kind, etc.
18. `Separator`      — visual grouping in cards and sidebars
19. `Sheet`          — audit detail, mobile sidebar
20. `Skeleton`       — loading states everywhere
21. `Sonner`         — global toast surface (single `<Toaster />` mounted in the root)
22. `Switch`         — env-enabled toggle, archived filter, approval-required per env
23. `Table`          — flags list, env list, api-keys list, users list, audit
24. `Tabs`           — flag detail tabs, env switcher inside Targeting
25. `Textarea`       — descriptions, JSON variant editor, approval message
26. `Tooltip`        — pill explanations, disabled-button reasons, drag handles

Not from shadcn but required deps:

- `react-router-dom` (^6) — routing
- `@tanstack/react-query` — data fetching, caching, ETag
- `react-hook-form` + `zod` — form state + validation (zod schemas hand-written, this is
  still pure JS — zod runs fine without TS)
- `@dnd-kit/core`, `@dnd-kit/sortable` — drag-to-reorder rules
- `lucide-react` — icons
- `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`
- `clsx` + `tailwind-merge` — `cn()` helper (shadcn ships this)
- `date-fns` — relative timestamps ("2d ago")

---

## 7. Microcopy

### 7.1 Login bootstrap message

> First run? The bootstrap admin password was printed to your server logs. Look for a
> line that starts with **"Bootstrap admin password:"**. You'll be asked to change it
> after signing in.

### 7.2 Empty-state copy

- **Flags list:** "No flags yet. Flags let you ship features behind a switch — turn them
  on for a slice of users, roll back instantly, and decouple deploys from releases."
  CTA: `+ New flag`.
- **Segments:** "No segments yet. Segments are reusable groups of users you can target
  from any flag." CTA: `+ New segment`.
- **Environments:** never empty — `production` is seeded.
- **API keys:** "No API keys yet. SDKs need a key to fetch flag config from this server.
  Keys are scoped to one environment." CTA: `+ New key`.
- **Audit:** "No activity yet. Changes you and your team make will show up here."
- **Users:** "It's just you so far. Invite teammates to manage flags together." CTA:
  `+ Invite`.
- **History tab on flag:** "No history yet. Edits to this flag will appear here."
- **Targeting tab — no rules:** "No targeting rules yet. Everyone gets the default
  rollout." CTA: `+ Add your first rule`.

### 7.3 Destructive-action confirmations

All destructive actions use `AlertDialog`. Title, body, primary button label:

- **Delete flag**
  - Title: `Delete this flag?`
  - Body: `"<flag name>" will be removed from every environment. Any SDK still
    requesting this key will get a "flag not found" reason. This can't be undone.`
  - Confirm label: `Delete flag`
- **Archive flag**
  - Title: `Archive this flag?`
  - Body: `Archived flags stop being served by SDKs but stay in your history. You can
    unarchive any time.`
  - Confirm label: `Archive`
- **Delete segment**
  - Title: `Delete this segment?`
  - Body: `<n> targeting rules currently reference this segment. Deleting will make those
    conditions evaluate to false. This can't be undone.` (If `n=0`: just "This can't be
    undone.")
  - Confirm label: `Delete segment`
- **Delete environment**
  - Title: `Delete environment "<name>"?`
  - Body: `All per-flag overrides in this environment will be lost. SDKs using a key
    scoped to this environment will stop working. This can't be undone.`
  - Confirm label: `Delete environment`
- **Revoke API key**
  - Title: `Revoke this API key?`
  - Body: `SDKs using "<name>" will start failing to fetch config within seconds. Issue
    a new key first if you need to rotate.`
  - Confirm label: `Revoke key`
- **Remove user**
  - Title: `Remove <email>?`
  - Body: `They'll lose access immediately. Their past actions will remain in the audit
    log.`
  - Confirm label: `Remove user`
- **Sign out**
  - No `AlertDialog` — just sign out. (Low friction by design.)

### 7.4 Toast strings (Sonner)

Always single-line, present tense.

- Save success: `Saved targeting for <env>.`
- Toggle on: `<flag> turned on in <env>.`
- Toggle off: `<flag> turned off in <env>.`
- Create flag: `Flag <key> created.`
- Archive flag: `<key> archived.`
- Unarchive: `<key> unarchived.`
- Delete flag: `<key> deleted.`
- Create segment: `Segment <key> created.`
- Save segment: `Saved <key>.`
- Delete segment: `<key> deleted.`
- Create env: `Environment <key> created.`
- Delete env: `Environment <key> deleted.`
- Create API key: (no toast — modal already shows the key)
- Revoke key: `<name> revoked.`
- Copy to clipboard: `Copied.`
- Approval submitted: `Sent for approval.`
- Approval approved: `Approved — changes are live.`
- Approval rejected: `Rejected. The request is now closed.`
- Network error fallback: `Something went wrong. Try again.`
- Stale data: `This page is out of date — refreshing.` (auto-dismissed; appears when the
  server returns 412 on a PATCH due to ETag mismatch)
- Bootstrap password change success: `Password updated. Welcome to Flagstone.`
- Profile password change: `Password updated.`
- Invite created: (no toast — modal shows link)
- User removed: `<email> removed.`

### 7.5 Approval-pending banner

> **Pending approval** — submitted <relative time> by <email>. Targeting is read-only
> until a reviewer approves or rejects. [View request]

### 7.6 Save-disabled tooltip

> No unsaved changes.

### 7.7 In-use tooltip (variant deletion)

> Used by <n> rule(s) across <env-list>. Remove those references first.

---

## End of spec

This document is the design contract. Any frontend deviation should produce a follow-up
amendment here, not a divergent implementation.
