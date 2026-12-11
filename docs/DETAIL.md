# Info card

Turn anything you can query — DeepSeek balance, time, public IP, token usage, quotas and custom HTTP metadata — into floating cards. Drag them anywhere, pin them into layout regions, and choose which metadata and colors each card shows. The Host collects and normalizes; the browser renders only extracted values.

## Status

Implemented in this checkout. The Host half is active; a **page refresh** is required to load the current browser bundle.

## Build

The browser half is bundled from `src/client/**`; never edit the root `client.js` by hand.

- `pnpm install` installs the pinned esbuild development dependency once.
- `pnpm build` rewrites `client.js` from `src/client/main.js`; commit the generated artifact (the profile links this directory and does not build on install).
- `pnpm build:check` rebuilds in memory and exits non-zero when `client.js` is stale.
- `pnpm watch` rebuilds on source changes; it does not refresh the page.
- Desktop has no client bundle HMR: refresh the page after a build. The artifact path and the `dsh.client` / `./client` exports stay unchanged.

## Architecture

- **Host** (`host.js`, `lib/`): metadata definitions and layout stores, the `lib/presets/` adapter registry, guarded HTTP fetcher, per-source scheduler, and a private route.
- **Route**: `POST /info-card/<endpoint>` on the host web server. Every request passes `connection.requestRejection` and `connection.admit` (browser Host/Origin fence plus signed cookie), then a `principal.kind === 'owner'` check. Unauthenticated requests return 403.
- **Client** (`client.js` generated from `src/client/**`): one snapshot store shared by all cards, five placement zones, card/popover rendering, and the builder page.

Design note: the design originally used `connection.rpc.handle`. That API is unusable in DSH `0.2.2-rc.5` because its internal owner context does not inject `webServer`; the equivalent raw prefix route implements the same owner-only contract.

## Source layout

- **Host adapters**: one file per platform under `lib/presets/<platform>.js`, gathered by `lib/presets/index.js`; platform-neutral metadata result builders live in `lib/metric-result.js`. Adapters may import those core helpers but never each other.
- **Client assembly**: `src/client/index.tsx` is the only assembly point (store creation, slot registration, sidebar entry, stylesheet and component-theme injection). `pages/` holds the panel shell and the Metadata/Cards/Settings pages; `components/` holds the editor dialogs, the card runtime, the shared card preview and the error boundary; `app/` holds the snapshot store, hooks, i18n, the Arco theme bridge, placement presets and constants; `ui/` holds the component entry point and the form layout helper.
- **Placement presets**: `app/placement-presets.ts` is the single source of truth for each placement's auto width/height, container axis, alignment, viewport cap and overflow; the card runtime, slots, stack and preview all consume its resolver.
- **Layer rules** (enforced by `tests/architecture.test.mjs`): pages do not import each other except through the `BuilderSection` shell, `components/` and `ui/` never import a page, and the pure modules (`constants`, `i18n`, `format`, `styles`, `placement-presets`, `components/style`, `ui/preview`) stay free of React and DOM access.
- **Adding a platform**: create `lib/presets/<id>.js` exporting a `Preset` (`id`, bilingual `label`, `status`, `interfaces`, `sourceKey`, `read`), register it in `lib/presets/index.js`, and add a fixture test. No handler, validator, or UI change is needed; `presetCatalog` projects the adapter for the editor automatically.

## Anchors

A card either floats in a frame corner or is pinned into a layout slot that allocates real space:

| Anchor | Behavior |
|---|---|
| `floating` | One of the four corners; overlay only, never takes layout space |
| `free` | Exact frame coordinates; drag anywhere, no grid or edge snapping |
| `shell.bottom` | Full-width bottom bar; auto cards fit content, explicit sizes stay exact and the bar grows/scrolls |
| `conversation.input.dock` | Full-width row above the composer; auto cards fill the composer width, only while a session is open |
| `conversation.composer.dock` | Row below the composer; auto cards fit content, only while a session is open |
| `sidebar.footer.action` | Full-width card block above Settings; auto cards fill the sidebar width; a dot button when the sidebar is a 56px rail |

Every placement has a preset: an auto axis reads it, an explicit px/% axis overrides it. Vertical regions (sidebar foot, input dock) fill the available width; horizontal strips (bottom bar, composer dock) fit content. A card is never shrunk: when an explicit size exceeds the slot, the strip scrolls and caps its viewport (bottom bar `min(45vh, 480px)`, docks and sidebar foot `min(40vh, 420–480px)`).

Dragging works from the card body (a 5px threshold separates it from a click), not just the `⋮⋮` handle. While the pointer stays on the card's own strip — plus a 24px buffer — the drag is a live sort: the dragged card leaves a dashed placeholder at the drop slot, siblings slide out of the way with a short FLIP animation, and the order is committed exactly once on release. Leaving the strip switches to pinning: a translucent mask dims the frame, every available slot floats above it as a labelled block (“Bottom bar · 2”), and the hovered slot gets a stronger dashed border plus a “Pin to …” tag. The dragged card is a clone of the real card, so it keeps its exact appearance. Esc cancels either mode and restores the previous order, and nothing is saved while the pointer is still moving. Unavailable slots never appear as targets, and a drag never opens the card menu or popover by accident.

Pinned cards render inside their slot's strip — horizontal for the bottom bar and the two docks, a vertical full-width block for the sidebar foot — ordered by `anchor.order`. Slot cards keep the size they are configured with. When a session slot disappears, the card follows its `fallback`: `hide` (default), `float` (its corner), or `bottom`. Legacy cards with only a `zone` load as floating; `composer-dock` cards become composer-slot cards.

`shell.bottom` is a single-occupant slot and is currently free; registering our entry takes it. If another plugin later occupies it, the two cannot coexist and the newer registration wins.

## Data model

- **Preset**: a built-in platform's authentication and query interfaces.
- **Metadata** (Chinese UI: 元信息; code and data still use `Metric`/`defs`): preset or custom request + extraction paths + data semantics (`currency`, `percent`, `tokens`, `credits`, `count`, `boolean`, `text`, `link`) + display form (`text`, `bar`, `badge`, `switch`, `link`).
- **Card**: 1-4 metadata ids, `rows` or `inline` layout, optional label, one of five zones, and an optional size (`width` as `auto`/`px`/`%`, `height` as `auto`/`px`). An auto axis reads the placement preset; an explicit axis is exact in every placement. Cards without a `height` load as `auto`, so files written before the field existed need no migration.
- **Zone**: `top-left`, `top-right`, `bottom-left`, `bottom-right`, `composer-dock`, each with its own offsets.

## Using it

Open **Info card** in the left sidebar. The plugin's **Details page is introduction-only**; metadata, cards and settings live on the sidebar page. The page is the host's centred, readable column: one title, one summary line (`N metadata · M cards · K need attention`, where the attention count filters the list), a segmented tab bar with counts, and the active pane below it. Metadata renders as hairline rows with a status dot; cards render as a grid of previews (no placement or offset controls); settings sit in two hairline sections. The tab you pick is remembered for the session.

1. **Metadata**: **New metadata item** opens an editor dialog — pick a preset or a custom HTTP endpoint, press **Test** to preview extracted values (raw responses never leave the Host), then **Save**. Editing an existing item opens the same dialog with its current values; closing it with unsaved edits asks before discarding. Deleting asks for confirmation first and names the cards that will show “Metadata is missing”. Rows stay quiet: the row itself opens the editor (Enter works too) and the `⋯` menu reveals Edit and Remove.
2. **Cards**: **New card** opens a dialog — pick 1-4 metadata items, choose `rows`/`inline`, set a background and text colour, set a width (`auto`/`px`/`%`) and a height (`auto`/`px`); while either axis is auto, the dialog states which placement default applies (for example “Auto — Sidebar foot: fill width × content height”) and the live preview uses that preset. When no metadata exists yet, the dialog can open the metadata editor on top of itself, so the card draft survives. The page lists every card as a tile: the card renders at its resolved size (scaled down when the tile is narrower), the tile labels the configured size and its placement, and **Edit** / **Remove** sit under it. Removing asks for confirmation. Position is not edited here: drag a card on the main view to move or pin it.
3. **Settings**: **Refresh policy** holds the minimum refresh interval and timeout as number fields and an `allowHttp` switch; **Save** is enabled only while the draft differs from the stored policy, and a saved policy shows a short confirmation. **Configuration** shows the data directory and exports or imports the configuration JSON.

On the panel: drag the card body or the `⋮⋮` handle to move it, sort it inside its strip, or use `Alt+↑/↓` inside a corner/slot. Clicking a normal card no longer opens a detail panel; a single link card still opens its usage page directly. The `⋯` menu offers **Edit** and **Remove**: Edit opens the card editor right over the main view (no trip to the plugin page), and Remove asks for confirmation. The menu itself is portalled outside the card, so a fixed-height card or a scrolling strip never clips it.

## Card appearance

A card is an instrument, not a decoration: a tinted glass layer (`bg-layer-2` at 88% with a 10px backdrop blur), one hairline border, and no drop shadow in the light theme — the dark theme adds neutral depth instead of a coloured glow. The host brand colour is near-black in light and near-white in dark, so a brand-tinted glow reads as a white neon sticker at night. Labels are small (`10.5/14`, secondary, tracked), values are the readout: the host code stack with `tabular-nums` at `12.5/18`, so a live clock or a changing balance never jitters the row width. Rows cards, pills and inline chips share one radius scale: `12px` for rows cards, the host `8/4` steps for the menu, badge and controls, and a pill radius for the two chip shapes. The pill minimum height comes from a preset token (`28px`), not from a fixed height rule.

The **Cards** page edits two optional style fields per card:

- **Background**: a hex color tint that keeps the glass translucency; clearing it returns to the theme layer.
- **Text color**: a hex color covering labels, values, links and the default bar fill by overriding the card-scoped label tokens; clearing it returns to the host theme.

A card with a fixed height shows its rows from the top and clips whatever does not fit. It never scrolls internally, so a short card still reads at a glance. The height applies in every placement, including slots: an explicit height turns a rows-layout card into a rows box, while an inline-layout card stays a capsule. An auto axis uses the placement preset, so moving an auto card between placements can change that axis; an explicit px/% axis never changes.

The editor shows a live style preview of the card with the current metadata. Width and height are edited in the card dialog; alignment stays part of the stored layout and still applies to cards that set it. Placement is not edited here: drag the card on the main view to move or pin it.

### Grid previews

The Cards page is a grid of tiles, each showing the card itself rather than a summary row. A tile renders the card with its effective placement preset: an auto axis follows that preset, `px` keeps its value, and `%` is resolved against a 360px reference width for the preview (the label still shows the configured percentage). The whole card is then scaled down when it is wider than the tile, so a size change is visible immediately. The scale is computed from measured layout sizes, and the tile reserves the scaled height so the grid rows stay even. One line under the preview states the configured size and placement (`3 items · 320px × 96px · Bottom bar`), and the tile's Edit and Remove actions appear on hover or keyboard focus.

### Page-level components

The page's dialogs and form controls come from a bundled component library rather than hand-written controls, so dialogs get working focus traps, Escape handling and form semantics. The page chrome — segmented tabs, list rows, the row action menu and the save bar — is host-shaped markup styled by the pages' own CSS Modules and the shared `PageParts` module instead: the host's own primitives are not importable from a plugin, so the page copies their structure and sizing while keeping the semantics (`role="tablist"`/`role="tab"`, arrow-key tab switching, `role="menu"`, Enter on a row). The floating cards keep their own markup: they interact with frame geometry, `backdrop-filter` and the drag ghost, which a generic card component would fight.

Every colour comes from the host theme (`--dsw-alias-*`), and focus uses the host focus ring tokens. A small bridge maps the host palette onto the component layer's tokens at mount, and again whenever the host theme attribute changes, so light and dark both follow the window. Palette entries the library stores as `r,g,b` triples are resolved in the browser; the rest are mapped in CSS.

The plugin's own styles are split by ownership. `app/global.css` is the public token layer only — today the chip minimum height, appended at mount from the placement presets; the card and overlay primitives shared by several components live in `components/CardKit/kit.module.css`; the page chrome lives in `components/PageParts/index.module.css`; every other component and page owns its rules in an `index.module.css` next to its code. The build compiles each stylesheet to `dsh-ip-<local>-<hash>` classes and injects it into its own plugin-owned `<style>` tag, so a component class name can never match the host or another plugin. Interaction logic finds card controls, row menus, stacks and drag clones through `data-*` attributes rather than class names, so compiled names are free to change.

The component library stylesheet is the one global sheet: it is injected once into a plugin-owned `<style>` tag. Its `body`/`html` rules — the vendored copy includes normalize.css — are rewritten into a `dsh-ip-arco` scope class or dropped during the build, and dialogs mount into a plugin-owned popup host instead of `document.body`, so neither the styling nor the stacking context leaks into the rest of the window.

## Built-in metadata

A fresh install seeds five definitions and one default card (top right):

- **Current time** and **Date** — rendered live in the browser every second from `format.live`; the Host only supplies one snapshot.
- **Public IP** — fetched from a fixed HTTPS endpoint under the normal request guard; a failure shows `Unavailable`, never zero.
- **Hostname** — the Host machine's name; platform, architecture, timezone and home directory are available from the same preset.
- **DeepSeek balance** — recharge wallet plus a bonus note.

Seeding is marked in `metrics.json`, so deleting every metadata item does not bring them back. Built-in labels are Chinese by default; rename them in the metadata editor.

## Built-in platforms

- **System**: clock/date (live), public IP, and host fields (hostname, platform, architecture, timezone, home directory). These need no credentials.
- **DeepSeek**: balance and bonus credit from the existing account session. Signed out or a missing account service shows `Not configured`, never zero. DeepSeek's "today's spend/usage" is **not** provided: the account projection exposes only wallets, and no unpublished endpoint is used.
- **Volcengine Ark Coding Plan** and **Baidu Qianfan Token Plan**: their official quota endpoints are **not verified yet**, so both presets return a usage-page link only. They never fabricate numbers. Verification steps and the fields to capture are in `PLATFORM-VERIFICATION.md`.
- **Custom HTTP**: URL, method, authentication reference, and extraction paths. HTTPS is mandatory; the Host resolves the host at save and at fetch time and refuses loopback/private/link-local/metadata addresses, does not follow redirects, enforces the configured timeout and response-size cap, and requires JSON.

Signed cloud APIs (Volcengine V4, Baidu BCE) are out of scope for custom metadata; they need a built-in preset.

## Storage and backup

Data lives in the plugin's `data/` directory (or the configured directory, or the profile fallback when the plugin directory is read-only):

- `metrics.json`: metadata definitions, settings, credential reference names.
- `layout.json`: zones, cards, and a revision number.

Writes are atomic (temp file + rename) with one `.bak`; an unreadable file is quarantined as `*.corrupt-<timestamp>` and the plugin starts empty. Copy both files to move a setup, or use export/import. Credential **values** never appear in either file.

## Security

- The browser receives only extracted values, status, timestamps and links. Credentials, cookies and raw responses stay on the Host.
- Credential references are resolved per request through the host credential service; the editor shows only configured/masked state.
- The route requires the owner principal; cross-origin and unauthenticated requests are refused.
- Logs record only metadata ids and failure codes, never amounts or secrets.

## Limitations

- One Host process at a time: concurrent Desktop and `dsh web` instances share files without a cross-process lock; the revision only detects conflicts inside one process.
- `switch` is a read-only indicator (`aria-disabled`); no control can change a platform's state.
- No history, charts, billing analysis, or multiple accounts per platform.
- Custom metadata support declarative paths only (dot, bracket, index) and named derivations; no expressions.
- Auto-sized cards follow their placement preset, so moving one can change that axis; explicit px/% sizes never change. An explicit width wider than the sidebar produces a horizontal scroll there rather than being clipped.
- Placement is persisted and applied immediately, but a browser refresh is needed to load a new client bundle after an upgrade.

## Verification

- `node --test tests/*.test.mjs`: 120 tests covering paths, extraction, validation, stores, atomic writes, the guarded fetcher, scheduler backoff, presets, placement presets, card-sizing CSS contracts, and channel handlers.
- Route probe without browser credentials: `POST /info-card/ping` returns 403.
- Slot inspection: `shell.overlay` contains the `info-card` occupant.
- Visual acceptance on Desktop and `dsh web` (five zones, themes, locales, drag, popover, placement presets, sidebar wide/rail, explicit oversize scrolling) remains manual; see the change tasks.