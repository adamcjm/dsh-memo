# dsh-memo

[中文](README.zh-CN.md) | **English**

**A memo/scratchpad plugin for DeepSeek Harness** — sidebar entry with quick capture, local SQLite storage, sync to a private GitHub repository, and image/screenshot support.

> Built for the moment a requirement changes mid-conversation: **capture it in seconds, find it later, keep the context, never lose it.**

<p align="center">
  <img src="docs/images/en/demo.gif" width="720" alt="Capture a note; it syncs to GitHub"><br>
  <sub>Type it, press Enter — thirty seconds later it is in your private GitHub repository</sub>
</p>

| Main panel | Capturing with images |
|:---:|:---:|
| [![Main panel](docs/images/en/panel.png)](docs/images/en/panel.png) | [![Capturing](docs/images/en/compose.png)](docs/images/en/compose.png) |
| **Search across everything** | **GitHub sync settings** |
| [![Search](docs/images/en/search.png)](docs/images/en/search.png) | [![Settings](docs/images/en/settings.png)](docs/images/en/settings.png) |


---

## Features

| | |
|---|---|
| **Sidebar entry** | Bottom-rail icon next to Settings, with an open-items badge; click to switch to the memo panel |
| **Quick capture** | Always-present input at the top of the panel; `Enter` saves; the box is drag-resizable |
| **Images & screenshots** | `⌘V` paste / drag-and-drop / file picker (multi-select); content-hash deduplicated, one copy per image |
| **Editable** | Inline editing on the card — body and images both; tags follow the `#tags` in the body, images can be added/removed one by one |
| **Tags** | Type `#anything` in the body and it is created automatically — not a fixed whitelist |
| **Pinning** | Pinned notes sort first and show a pin badge plus a left accent bar on the card; the pin button lights up too |
| **Drag & drop** | Hold and drag a card to reorder it within the same day group, with transition animation (inlined SortableJS) |
| **Ascending / descending** | One button right of the **Pinned** chip flips the date direction: descending = today on top, ascending = oldest on top; day groups only — order inside a day never moves, and the choice is remembered locally |
| **Search** | CJK-safe substring search plus `#tag` / `source:` / `after:` / `before:` / `has:image` / `is:open` qualifiers |
| **Local storage** | `node:sqlite` (built into Node) — **zero external dependencies**, no native module compilation |
| **GitHub sync** | Auto-pushes the text layer to a private repo (30s debounce), plus daily compact SQLite snapshots |
| **No build step** | The client half is a hand-written module bundle using `React.createElement` — edit and refresh |

---

## Installation

### Requirements

- DeepSeek Harness (dsh) **0.4.0-alpha.1 or a later compatible 0.4.x release** (`engines.dsh: ^0.4.0-alpha.1`)
- A Node runtime with `node:sqlite` (the package declares `engines.node: >=22.5.0`; DSH 0.4.0-alpha.1 itself requires Node `^24.22.3 || >=26.13.1`, so use its bundled runtime)
- No third-party runtime dependencies, no `npm install` needed

### Option 1: Install from npm (recommended)

```sh
dsh plugin --profile <your-profile> add @adamcjm/dsh-memo
```

`<your-profile>` is your dsh profile name (e.g. `web`, `tui`). **Restart dsh** afterwards.

### Option 2: Install from GitHub

Pins to the repository's default-branch HEAD instead of a published release:

```sh
dsh plugin --profile <your-profile> add github:adamcjm/dsh-memo
```

### Option 3: Install for local development

```sh
git clone https://github.com/adamcjm/dsh-memo.git
dsh plugin --profile <your-profile> add link:/path/to/dsh-memo
```

With `link:` your edits are live (refresh the page for client changes; restart for host changes).

### Option 4: Manual wiring (desktop profile only)

**The `desktop` profile is owned exclusively by the dsh desktop app and the CLI refuses to write to it** (it reports `profile "desktop" is managed exclusively by the Electron application`). Wire it manually:

1. Edit `~/.dsh/profiles/desktop/package.json`:

   ```jsonc
   {
     "dsh": {
       "profile": {
         "bundles": [
           // ... existing bundles ...
           "@adamcjm/dsh-memo"                       // ← add
         ]
       }
     },
     "dependencies": {
       // ...
       "@adamcjm/dsh-memo": "^0.3.1"                 // ← add
     }
   }
   ```

2. Install dependencies (creates the symlink):

   ```sh
   cd ~/.dsh/profiles/desktop
   pnpm install
   ```

3. **Restart DeepSeek Harness.**

### Verifying the install

```sh
dsh --profile <profile> --dump-config | grep -A3 "id: memo"
```

Or just look at the UI: a **Memo** icon should appear at the bottom of the sidebar.

---

## Theme support

The memo panel follows DSH's **light**, **dark**, and **follow-system** appearance and switches immediately without refreshing the page or remounting the panel.

- Every surface uses DSH semantic tokens: base/layer/overlay/card backgrounds, primary/secondary labels, borders, brand/button pairs, state colors, toast colors, modal/image masks, focus rings, and elevation/shadow tokens. All 31 token names used here are still defined by DSH 0.4.0-alpha.1.
- The plugin does not read, cache, or persist the active palette. DSH resolves `system` through `prefers-color-scheme`, publishes the resolved token values, and the same CSS rules update in place.
- The standalone previews ([docs/demo.html](docs/demo.html) and [docs/demo-en.html](docs/demo-en.html)) use a snapshot of the same token values and follow the system light/dark preference.
- Automated jsdom checks inject the real light/dark token values from DSH 0.3.0-rc.2 and verify text contrast (≥ 4.5:1), control/indicator contrast (≥ 3:1), token coverage, absence of literal colors and opacity-dimmed text, and live theme switching without remounting.

## DSH 0.4.0-alpha.1 compatibility

- `package.json` declares `engines.dsh: "^0.4.0-alpha.1"`. SemVer accepts `0.4.0-alpha.1`, later `0.4.0` prereleases (`0.4.0-alpha.2`, `0.4.0-rc.1`), and `0.4.x` releases (`0.4.0`, `0.4.9`); it rejects `0.4.0-alpha.0`, `0.4.1` prereleases, all `0.3.x`, and `0.5.x`.
- Host audit against the installed 0.4.0-alpha.1 APIs: the plugin injects `webServer` and registers `/memo/api` and `/memo/attach` as `prefix` routes with explicit `auth: 'required'` (WebServer route admission still defaults to authenticated access; memo data and attachments are private).
- Client audit against the installed 0.4.0-alpha.1 APIs: the module keeps the `window.__ModuleLoader__.load({ id, factory })` protocol, exports `inject = ['slots', 'locale']`, and registers `main` (keyed) plus `sidebar.panellist` (list) using the live slot contracts and `locale.register` / `locale.bind`.
- Theme audit against 0.4.0-alpha.1: all 31 `--dsw-*` tokens used by the panel remain defined by `@deepseek-ai/dsh-client-ui-theme`, and `body[data-ds-dark-theme]` remains the dark-theme switch.
- Compatibility is verified against **0.4.0-alpha.1**. Later 0.4.x versions are accepted by the SemVer range but have not each been runtime-tested.

---

## Usage

### Capturing a note

Open the **Memo** icon at the bottom of the sidebar and type into the input at the top, then press `Enter`:

```
Mr. Zhang wants a WeChat QR login entry on the login page; prototype due next Wednesday #requirement-change #login
```

`#requirement-change` and `#login` become tags automatically, and the tag markers are stripped from the body.

### Editing a note

Hover a row and click **Edit** (the pencil); the row expands **in place** into an editor:

- Change the body directly. The `#tags` in the body become the note's tags (remove a `#tag` from the body and the tag is removed too)
- Opening the editor merges the note's existing tags back into the body as `#tags` — visible, and saved back as-is
- Images can be removed one by one (the × on the thumbnail) or added at any time (paste / drag / multi-select)
- `⌘Enter` saves, `Esc` cancels

Saving regenerates the `.md` source of truth, bumps `rev`, and syncs to GitHub within 30 seconds.

### Reordering

**Date dimension: ascending / descending**

One button sits to the right of the **Pinned** filter chip; it shows only the current direction — click it to flip:

- **Descending** (default): today on top, older as you go down
- **Ascending**: the oldest date on top, closer to today as you go down
- It only changes the **order of the day groups** — the order inside a single day is left untouched (that one is yours, from dragging)
- The choice is remembered locally (`localStorage`), so it survives reopening the panel

**Within one day: drag & drop**

Within one day group, hold a card and drag it to change the order:

- The new order saves on drop and is written to the `.md` source of truth as `order:`, so it survives syncing to another machine
- **You cannot drag across day groups** (a "today" card will not drop into "yesterday"); use **Pinning** to lift something across days
- Order is decided only by dragging and pinning: marking done / undone or editing the body no longer bounces an item to the top

### Adding images / screenshots

Three ways, freely mixable and repeatable:

- **Paste** — take a screenshot, then press `⌘V` in the input
- **Drag** — drag images straight from Finder onto the input
- **Pick** — click the "Image" button; hold `⌘` / `⇧` in the file dialog for multi-select

Images are named by SHA-256 and stored in `attachments/`, so **pasting the same image twice costs one copy**. Click a thumbnail to view it full size.

### Tags

Tags are **not fixed**. The defaults (`#requirement-change` `#todo` `#follow-up` `#idea` `#meeting`) are just starting suggestions:

- Type `#customer-A` or `#MrZhang` in the body and save → the tag is created and attached to that note
- Anywhere works: start, middle or end of the body (`buy milk#groceries`, `meeting,#work` also count); a tag name ends at whitespace or punctuation
- The tag area is sorted by usage; click one to filter
- A tag that no note uses anymore disappears on its own

### Search

Use the search box in the panel header and press `Enter`. Qualifiers combine:

| Syntax | Meaning |
|---|---|
| `scan` | Body or source contains the string (works for short CJK queries too) |
| `#requirement-change` | By tag |
| `source:MrZhang` | By origin |
| `after:2026-10-01` `before:2026-10-08` | By date range |
| `has:image` | Only notes with attachments |
| `is:open` `is:done` | Only open / only completed |

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Enter` | Save the current input |
| `⇧Enter` | Newline inside the input |
| `⌘V` | Paste an image from the clipboard |
| `Esc` | Close an overlay (settings / image zoom) |

### Syncing to GitHub

1. Create a **private repository** on GitHub (e.g. `yourname/dsh-memo-data`)
2. Create an access token:
   - Preferred: a **fine-grained PAT** scoped to that repo with **Contents: Read and write**
   - Or a classic PAT with the `repo` scope
3. Click the **settings icon** in the panel header, fill in the repository and token, and hit "Save and sync"

After that:

- **Manual sync** — click "Sync now"; the result is reported by a top-center notification (success / failure)
- **Auto sync** — every change is committed and pushed 30 seconds later; failures also raise a notification
- **Status** — the panel header shows "Synced / Pending / Local only / Sync error"

### Where the repository setting lives

Three layers, resolved in order:

| # | Location | Notes |
|---|---|---|
| ① | `~/.dsh/memo/.config.json` | Saved from the plugin's settings dialog — **survives restarts** |
| ② | Plugin config `config.repo` in `cordis.patch.yml` | Deployment-time default |
| ③ | `remote.origin.url` in `~/.dsh/memo/.git/config` | Existing git trace (a manual `git remote add` counts) |

Only when all three miss does the panel say "not configured". The sync-badge tooltip reports which layer is in use (`runtime` / `config` / `git-remote`).

Token lookup order (none of them ever enter the repository):

1. The settings dialog writes `~/.dsh/memo/.token` (mode `0600`)
2. Environment variable `DSH_MEMO_GITHUB_TOKEN`
3. Environment variable `GITHUB_TOKEN`

When pushing, the token only ever appears in the git process arguments (`http.extraheader`) — it is **never written into `.git/config`**.

---

## Data & backup

The data root is `~/.dsh/memo/`, which is itself a git repository:

```
~/.dsh/memo/
├── memo.db                  # SQLite working DB (engine; git-ignored, rebuildable from notes/)
├── notes/2026-10/<id>.md    # ★ the text source of truth: one file per note
├── attachments/<xx>/<sha256>.<ext>      # images, content-hash named
├── log/2026-10.jsonl        # append-only action log (.gitattributes sets merge=union)
├── snapshots/memo-YYYY-MM-DD.sqlite     # daily compact snapshot, 7 kept
├── .token                   # credentials (0600, git-ignored)
├── .config.json            # remote repository setting (saved from the UI, synced too)
├── .gitignore
└── .gitattributes
```

### Why the SQLite file is not committed directly

A SQLite file in git is an **unmergeable binary**: if two machines both edit it, git can only pick one entire file — you lose **everything** from the other machine, not just one note. It also rewrites whole database pages on every change, so a single small edit becomes a complete new blob and the repository balloons.

Hence three layers:

| Layer | Role | If it breaks |
|---|---|---|
| ① Local SQLite | Query engine and index | Delete it; it rebuilds from ② |
| ② `notes/` + `attachments/` + `log/` | **Sync source of truth** — this is what git moves | ③ is the backstop |
| ③ Private GitHub repo | Backup and history | — |

The daily `.sqlite` files under `snapshots/` are committed too, satisfying "the SQLite file lives on GitHub as well" — but they are disaster recovery only and never participate in merges.

### What if the SQLite file is lost

Delete `memo.db*` and restart dsh (or call the `rebuild` API). The plugin scans `notes/**/*.md` and rebuilds everything, including tags, sources, due dates and attachment references.

---

## Uninstalling

### If installed via the CLI

```sh
dsh plugin --profile <your-profile> remove @adamcjm/dsh-memo
```

### If wired manually (desktop profile)

1. Edit `~/.dsh/profiles/desktop/package.json` and remove the two `@adamcjm/dsh-memo` entries from `dsh.profile.bundles` and `dependencies`
2. `cd ~/.dsh/profiles/desktop && pnpm install`
3. Restart DeepSeek Harness

### Optional: delete your data

Uninstalling the plugin **does not** delete your data. If you are sure:

```sh
rm -rf ~/.dsh/memo          # local data (including credentials)
```

If you synced to GitHub, the remote repository (e.g. `yourname/dsh-memo-data`) is yours to delete.

---

## Development

```sh
git clone https://github.com/adamcjm/dsh-memo.git
cd dsh-memo
npm install
npm test                               # all 15 test files sequentially; see the runner summary

node test/smoke.mjs                    # host half, 64 checks: CRUD / tags / attachments / rebuild / snapshots / credentials
node test/client-precheck.mjs          # client half, 25 checks: module protocol / slot registration / component rendering
node test/ui-feedback-check.mjs        # UI details, 80 checks (incl. pinning and drag wiring)
node test/edit-interaction-check.mjs   # theme foreground + clickable edit area, 15 checks (real mount via jsdom + React)
node test/compat-check.mjs             # DSH 0.4.0-alpha.1 manifest / SemVer / route auth, 20 checks
node test/theme-check.mjs              # light/dark real tokens, contrast, live switching and demo CSS sync, 65 checks
node test/tag-rules-check.mjs          # tag rules & edit round-trip, 52 checks (position / fidelity / host-client parity)
node test/edit-check.mjs               # editing & image refcounting, 29 checks
node test/reorder-check.mjs            # ordering, 20 checks (done does not jump / drag persists / old-db migration)
node test/drag-check.mjs               # real-browser drag, 12 checks (Chrome + CDP; skipped without Chrome)
node test/panel-mount-check.mjs        # real panel mount, 7 checks (jsdom + React; proves the Sortable instance is attached)
node test/sort-check.mjs               # ascending/descending, 23 checks (jsdom + React, real clicks: day groups only / order inside a day untouched)
node test/i18n-check.mjs               # i18n, 22 checks (zh/en switching, missing-key fallback)
node test/config-check.mjs             # sync config, 18 checks
node test/hot-swap-check.mjs           # hot swap, 9 checks
```

None of these need dsh running. `npm install` installs test-only dev dependencies (`jsdom`, React 19, React DOM, `semver`); runtime stays dependency-free. The theme fixture in `test/fixtures/` is a snapshot of the real `@deepseek-ai/dsh-client-ui-theme@0.3.0-rc.2` light/dark values, so the test does not depend on a live desktop or GUI. `drag-check.mjs` uses local Chrome when available and self-skips when Chrome is missing.

### Layout

```
package.json        dsh.bundle.patch + dsh.client (platform: web)
cordis.patch.yml    host plugin row: id: memo
lib/index.js        host half: SQLite / attachments / Markdown source of truth / git sync / HTTP API
lib/client.js       client half: window.__ModuleLoader__.load({id, factory}) + React UI
                    (SortableJS 1.15.7 — MIT — is inlined here for drag-and-drop reordering)
test/               independently runnable test files, fixtures, and the sequential npm-test runner
```

### Extension points

- **Client → host**: `fetch('/memo/api/<method>')`; the host serves `/memo/api` and `/memo/attach` via `ctx.webServer.register({ kind: 'prefix', auth: 'required' })`
- **Sidebar icon**: `ctx.slots.register({ name: 'sidebar.panellist', id, order, label }, Icon)` — the icon component receives `{ size, active }`
- **Main panel**: `ctx.slots.register({ name: 'main', key: id }, Panel)` — **both ids must match**; the shell calls `ctx.layout.selectPanel(id)` when the icon is clicked

### How changes take effect

- **Client (`lib/client.js`)**: refresh the page (the module system derives revisions from mtime / ctime / size and hot-swaps)
- **Host (`lib/index.js`)**: **restart dsh** (host code loads at process start)
- **`lib/client.js` rewritten exactly while dsh boots**: the client-side HMR watch can hot-swap the bundle while its first load is still in flight, so DSH ends up executing the same bundle twice. The bundle now tolerates its own duplicate registration (a second `duplicate factory registration` is ignored, because a registration already exists) instead of failing the whole web boot. Every other error is still rethrown

---

## Known limitations

- Text-layer sync only — **no multi-device merge UI** (it cannot happen on a single machine; the text layer being mergeable is the insurance)
- No mobile UI
- Search uses `LIKE`, not FTS5 — SQLite's `trigram` tokenizer requires query terms of 3+ characters, and the most common Chinese queries are two characters ("扫码", "登录"), which would silently return nothing. Correctness first
- Images are transferred at original size; no thumbnails
- No system-level reminders (only a due-date field and due highlighting)

## License

[MIT](LICENSE)
