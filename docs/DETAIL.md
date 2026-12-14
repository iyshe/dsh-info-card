# Info card

Turn anything you can query — DeepSeek balance, time, public IP, token usage, quotas and your own HTTP platforms — into floating cards. Manage platforms and credentials, build rows of cells, drag cards anywhere, pin them into layout regions, and choose which metadata and colors each card shows. The Host collects and normalizes; the browser renders only extracted values.

## Status

Implemented in this checkout. The Host half is active; a **page refresh** is required to load the current browser bundle.

## Build

The browser half is bundled from `src/client/**`; never edit the root `client.js` by hand.

- `pnpm install` installs the pinned esbuild development dependency once.
- `pnpm build` rewrites `client.js` from `src/client/main.js`; commit the generated artifact (the profile links this directory and does not build on install).
- `pnpm build:check` rebuilds in memory and exits non-zero when `client.js` is stale.
- `pnpm watch` rebuilds on source changes; it does not refresh the page.
- Desktop has no client bundle HMR: refresh the page after a build. The artifact path and the `dsh.client` / `./client` exports stay unchanged.
- The host serves React 19 through its module table, whose `react-dom` entry no longer exports `createRoot`. `src/client/ui/arco.tsx` therefore imports Arco's `es/_util/react-19-adapter` once; without it `Modal.confirm` falls back to the removed `ReactDOM.render` and throws when a dialog asks to discard unsaved edits. `tests/react19-adapter.test.mjs` guards the import and the `react-dom/client` request in the built artifact.

## Architecture

- **Host** (`host.js`, `lib/`): metadata definitions and layout stores, the `lib/presets/` adapter registry, guarded HTTP fetcher, per-source scheduler, and a private route.
- **Route**: `POST /info-card/<endpoint>` on the host web server. The server admits the route itself (default `required`, browser Host/Origin fence plus signed cookie) and hands the admitted `Peer` to the handler; the route only checks `principal.kind === 'owner'`. `connection.admit` stays as the fallback for carriers that pass no `Peer`. Unauthenticated requests are refused before the handler.
- **Client** (`client.js` generated from `src/client/**`): one snapshot store shared by all cards, five placement zones, card/popover rendering, and the builder page.

Design note: the design originally used `connection.rpc.handle`. That API is unusable in DSH `0.2.2-rc.5` because its internal owner context does not inject `webServer`; the equivalent raw prefix route implements the same owner-only contract.

## Source layout

- **Host adapters**: one file per code-backed platform under `lib/presets/<platform>.js`, gathered by `lib/presets/index.js`; `presets/http.ts` materializes every user HTTP platform into the same `Preset` contract; `presets/link-preset.ts` is the shared link-only factory; platform-neutral metadata result builders live in `lib/metric-result.js`. Adapters may import those core helpers but never each other.
- **Client assembly**: `src/client/index.tsx` is the only assembly point (store creation, slot registration, sidebar entry, stylesheet and component-theme injection). `pages/` holds the panel shell and the Metadata/Cards/Settings pages; `components/` holds the editor dialogs, the card runtime, the shared card preview and the error boundary; `app/` holds the snapshot store, hooks, i18n, the Arco theme bridge, placement presets and constants; `ui/` holds the component entry point and the form layout helper.
- **Placement presets**: `app/placement-presets.ts` is the single source of truth for each placement's auto width/height, container axis, alignment, viewport cap and overflow; the card runtime, slots, stack and preview all consume its resolver.
- **Layer rules** (enforced by `tests/architecture.test.mjs`): pages do not import each other except through the `BuilderSection` shell, `components/` and `ui/` never import a page, and the pure modules (`constants`, `i18n`, `format`, `styles`, `placement-presets`, `components/style`, `ui/preview`) stay free of React and DOM access.
- **Adding a platform**: ordinary HTTP platforms are **data**, created on the Platforms tab — no code, no handler or validator change. A code adapter is only needed for APIs the declarative HTTP model cannot express (signed requests, the DSH account session, local host data): add `src/host/presets/<id>.ts` exporting a `Preset` (`id`, bilingual `label`, `status`, `interfaces`, `sourceKey`, `read`), register it in `presets/index.ts` with `builtin: true`, and add a fixture test.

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

Dragging works from the card body (a 5px threshold separates it from a click); there is no separate drag handle on hover. While the pointer stays on the card's own strip — plus a 24px buffer — the drag is a live sort: the dragged card leaves a dashed placeholder at the drop slot, siblings slide out of the way with a short FLIP animation, and the order is committed exactly once on release. Leaving the strip switches to pinning: a translucent mask dims the frame, every available slot floats above it as a labelled block (“Bottom bar · 2”), and the hovered slot gets a stronger dashed border plus a “Pin to …” tag. The dragged card is a clone of the real card, so it keeps its exact appearance. Esc cancels either mode and restores the previous order, and nothing is saved while the pointer is still moving. Unavailable slots never appear as targets, and a drag never opens the card menu or popover by accident.

Pinned cards render inside their slot's strip — horizontal for the bottom bar and the two docks, a vertical full-width block for the sidebar foot — ordered by `anchor.order`. Slot cards keep the size they are configured with. When a session slot disappears, the card follows its `fallback`: `hide` (default), `float` (its corner), or `bottom`. Legacy cards with only a `zone` load as floating; `composer-dock` cards become composer-slot cards.

`shell.bottom` is a single-occupant slot and is currently free; registering our entry takes it. If another plugin later occupies it, the two cannot coexist and the newer registration wins.

## Data model

- **Platform**: a code adapter (`builtin: true`, signed requests, host session or local data) or a user HTTP descriptor (`baseUrl`, `auth`, shared `params`, optional static `headers`). Both are materialized into the same `Preset` contract (`id`, bilingual `label`, `status`, `sourceKey`, `read`, optional `probe`; built-in adapters also expose their code-defined `interfaces`).
- **Built-in catalog**: sixteen code-supplied definitions (9 system, 7 DSH) merged ahead of the user definitions at read time and marked `locked: true` in the definitions payload. They are never written to `metrics.json`, so they cannot be edited or deleted, survive an emptied data directory, and do not count against the user's own definitions (which are no longer capped).
- **Metadata** (Chinese UI: 元信息; code and data still use `Metric`/`defs`): platform id (`preset`), the retrieval definition, extraction paths with a named derivation, data semantics (`currency`, `percent`, `tokens`, `credits`, `count`, `boolean`, `text`, `link`), display form (`text`, `bar`, `badge`, `switch`, `link`) and its own refresh interval. The retrieval definition is part of the item: a user-platform item carries a `request` (`method`, `path`, optional `query`/`body` JSON with `{param}` placeholders); an item on a built-in platform carries a `interface` id (its code-defined readout, e.g. current temperature) plus that readout's fields. A link item carries neither. A metric may also carry an optional `direction` (`up`, `down`, `flat`), which tints the readout with the host state tokens (red for a rise, green for a fall); it never changes the data semantics or the display form. A built-in readout's `text` field may also hold `{ "ref": "<metadata id>" }` instead of a literal: the Host resolves it to the referenced item's last successful display text before grouping the fetch. References are limited to those fields; user HTTP request templates still accept only literal values and `{param}` platform parameters, and existing literal data needs no migration.
- **Card**: ordered rows of cells (1–4 rows, 1–4 cells per row, at most 8 cells), optional label, one of five zones, and an optional size (`width` as `auto`/`px`/`%`, `height` as `auto`/`px`). Cells in a row share the width equally. Each cell MAY carry `contentLayout`: `inline` (the default: label left, readout right) or `stacked` (label on one line, readout on the next, both left-aligned). An auto axis reads the placement preset; an explicit axis is exact in every placement. Cards without a `height` load as `auto`. Legacy files with `metrics` + `rows`/`inline` load through a lossless mapping (rows → one cell per row, inline → one row of cells) and save back as rows only.
- **Zone**: `top-left`, `top-right`, `bottom-left`, `bottom-right`, `composer-dock`, each with its own offsets.

## Using it

Open **Info card** in the left sidebar. The plugin's **Details page is introduction-only**; platforms, metadata, cards and settings live on the sidebar page. The page is the host's centred, readable column: one title, one summary line (`N metadata · M cards · K need attention`, where the attention count filters the list), a segmented tab bar with counts (Platforms first), and the active pane below it. Platforms and metadata render as hairline rows with a status dot; cards render as a grid of previews (no placement or offset controls); settings sit in two hairline sections. The tab you pick is remembered for the session.

1. **Platforms**: the list shows every platform with its status (`Signed in`, `No credentials`, `Unverified`, `Ready`) and how many metadata items reference it. Built-in platforms open read-only — their connection and readouts are code, and the detail lists the metadata items that belong to that platform. **New platform** opens the connection dialog — name, fixed id, base URL, authentication (none/bearer/custom header/query/basic, with the secret written through the host credential service) and non-secret parameters. A create row sits under the list as well, and a user platform's row menu stays visible, so edit and remove are always reachable. A platform may be saved before its first metadata item; the request is defined when that item is created.
2. **Metadata**: **New metadata item** opens an editor dialog — pick a platform, then define how it reads: on a user platform the dialog carries the **request** (method, path, optional query and body JSON, where `{name}` refers to a platform parameter); on a built-in platform it asks for one of the code-defined **readouts** (current temperature, account balance, a host field…) and that readout's fields. A readout's text field is a combobox: focusing it lists the metadata items available to reference, typing stores a fixed value, and choosing an item stores a reference (the list excludes the item itself and link items, and is searchable); the editor shows the referenced item's current value and flags a missing target. The **Data semantics** and **Display form** selects use localized option labels. Press **Test** to preview extracted values (a reference is resolved first; raw responses never leave the Host), set the item's refresh interval (30s–24h; live clock items have none), then **Save**. Built-in entries live in a collapsed, read-only group above the user list: they expose no edit or remove action, they are not exported with the configuration, and their failures are counted on the group header rather than in the page summary. The editor hides the extraction path and derivation controls for a readout that produces the value itself. Editing an existing item opens the same dialog with its current values; closing it with unsaved edits asks before discarding. Deleting asks for confirmation first and names the cards and the metadata items that reference it. Rows stay quiet: the row itself opens the editor (Enter works too) and the `⋯` menu reveals Edit and Remove; the row summary shows the cards that use the item and the items that reference it.
3. **Cards**: **New card** opens a dialog — build rows and cells (add, remove and move rows; add or remove cells; pick one metadata item per cell; toggle each cell between side-by-side and stacked; the picker searches by name or source; at most 4 rows, 4 cells per row and 8 cells in total), set a background and text colour, set a width (`auto`/`px`/`%`) and a height (`auto`/`px`); while either axis is auto, the dialog states which placement default applies (for example “Auto — Sidebar foot: fill width × content height”) and the live preview uses that preset. When no metadata exists yet, the dialog can open the metadata editor on top of itself, so the card draft survives. The page lists every card as a live tile: only the card itself renders (scaled down when wider than the tile), with **Edit** and **Remove** always visible under it. Removing asks for confirmation. Position is not edited here: drag a card on the main view to move or pin it.
4. **Settings**: **Refresh policy** holds the request timeout and the `allowHttp` switch — the refresh interval belongs to each metadata item, not to a global setting. **Save** is enabled only while the draft differs from the stored policy, and a saved policy shows a short confirmation. **Configuration** shows the data directory and exports or imports the configuration JSON (platforms, metadata and layout).

Every field in the three editors carries a small info icon next to its label; hovering or focusing it opens a one-sentence tooltip explaining what goes in (for example “Path relative to the base URL, starting with /”).

On the panel: drag the card body to move it, sort it inside its strip, or use `Alt+↑/↓` inside a corner/slot. Clicking a normal card no longer opens a detail panel; a single link card still opens its usage page directly. The `⋯` menu offers **Edit** and **Remove**: Edit opens the card editor right over the main view (no trip to the plugin page), and Remove asks for confirmation. The menu itself is portalled outside the card, so a fixed-height card or a scrolling strip never clips it. Hovering or focusing a card also reveals a refresh button to the left of `⋯`; it forces this card's own sources immediately (never the whole library) and spins until the response lands, and cards made only of live clock items or links show no refresh button.

## Card appearance

A card is an instrument, not a decoration: a tinted glass layer (`bg-layer-2` at 88% with a 10px backdrop blur) and one hairline border — no drop shadow in either theme; the edge comes from the border and the spacing. Labels are quiet (`11/15`, secondary, tracked `0.02em`). Numeric readouts use the host code stack with `tabular-nums` at `14/18` semibold, so a live clock or a changing balance never jitters the row width; a text readout (weather, hostname, an IP) uses the interface font at `14/18` with medium weight, so prose does not read as code. The readout is the only element that carries weight, size and primary colour at once, so the eye lands on the value first and the label acts as its caption. Every card is the same box: one 12px radius, one `16×12` padding, an 8px row gap and a 12px gap between cells. By default every cell keeps its label on the left and its readout on the right; a cell set to `stacked` puts the label on the first line and the readout on the second, both left-aligned with no gap, while the readout's own bar, remaining amount and countdown still sit inline. Cells in one row share the width equally and are separated by a hairline; a stacked cell makes an auto-width card as wide as the wider of label and readout (instead of their sum) and adds one line of height. Content never leaves the box: the card clips, and a label or readout that does not fit truncates with an ellipsis instead of spilling into the surrounding layout.

The **Cards** page edits two optional style fields per card:

- **Background**: a hex color tint that keeps the glass translucency; clearing it returns to the theme layer.
- **Text color**: a hex color covering labels, values, links and the default bar fill by overriding the card-scoped label tokens; clearing it returns to the host theme.

A card with a fixed height shows its rows from the top and clips whatever does not fit. It never scrolls internally, so a short card still reads at a glance. The height applies in every placement, including slots: the card keeps its box and row structure; there is no separate inline shape to preserve. An auto axis uses the placement preset, so moving an auto card between placements can change that axis; an explicit px/% axis never changes.

The editor shows a live style preview of the card with the current metadata. Width and height are edited in the card dialog; alignment stays part of the stored layout and still applies to cards that set it. Placement is not edited here: drag the card on the main view to move or pin it.

### Grid previews

The Cards page is a grid of tiles, each showing the card itself rather than a summary row. The tile is the real card renderer — the same cells, bars, badges, switches, links and live clock ticks the main view uses — just without the three-dot menu; the preview ticks every second so clock cards keep moving. A tile renders the card with its effective placement preset: an auto axis follows that preset, `px` keeps its value, and `%` is resolved against a 360px reference width for the preview (the scale still reflects the configured percentage). The whole card is then scaled down when it is wider than the tile, so a size change is visible immediately. The scale is computed from measured layout sizes, and the tile reserves the scaled height so the grid rows stay even. Nothing else sits under the preview except the always-visible Edit and Remove actions — no name, metadata summary, size or placement caption.

### Page-level components

The page's dialogs and form controls come from a bundled component library rather than hand-written controls, so dialogs get working focus traps, Escape handling and form semantics. The three editors share one skeleton (`components/DialogSection`): titled sections separated by hairlines, a 132px label column next to the control column (`wide` fields span both), and a footer with secondary actions left and commit actions right. The content area is capped in two layers: the dialog root carries `dsh-ip-dialog`, which caps `.arco-modal` at `80vh`; inside, `.dialog` takes `max-height: calc(80vh - 190px)` (Arco's header, content padding and footer) and `overflow: auto`. That keeps the header and footer on screen and puts the scrollbar inside the body (`overscroll-behavior: contain`, stable gutter), independent of how Arco wraps its content. The page behind never grows a scrollbar. The card editor groups basics / content / appearance / size / preview; the metadata editor groups basics / data source / value / display / refresh / preview; the platform editor groups basics / authentication / parameters. The page chrome — segmented tabs, list rows, the row action menu and the save bar — is host-shaped markup styled by the pages' own CSS Modules and the shared `PageParts` module instead: the host's own primitives are not importable from a plugin, so the page copies their structure and sizing while keeping the semantics (`role="tablist"`/`role="tab"`, arrow-key tab switching, `role="menu"`, Enter on a row). The floating cards keep their own markup: they interact with frame geometry, `backdrop-filter` and the drag ghost, which a generic card component would fight.

Every colour comes from the host theme (`--dsw-alias-*`), and focus uses the host focus ring tokens. A small bridge maps the host palette onto the component layer's tokens at mount, and again whenever the host theme attribute changes, so light and dark both follow the window. Palette entries the library stores as `r,g,b` triples are resolved in the browser; the rest are mapped in CSS.

The plugin's own styles are split by ownership. `app/global.css` is the public token layer only — today the chip minimum height, appended at mount from the placement presets; the card and overlay primitives shared by several components live in `components/CardKit/kit.module.css`; the page chrome lives in `components/PageParts/index.module.css`; every other component and page owns its rules in an `index.module.css` next to its code. The build compiles each stylesheet to `dsh-ip-<local>-<hash>` classes and injects it into its own plugin-owned `<style>` tag, so a component class name can never match the host or another plugin. Interaction logic finds card controls, row menus, stacks and drag clones through `data-*` attributes rather than class names, so compiled names are free to change.

The component library stylesheet is the one global sheet: it is injected once into a plugin-owned `<style>` tag. Its `body`/`html` rules — the vendored copy includes normalize.css — are rewritten into a `dsh-ip-arco` scope class or dropped during the build, and dialogs mount into a plugin-owned popup host instead of `document.body`, so neither the styling nor the stacking context leaks into the rest of the window.

## Built-in metadata

Built-in metadata comes from a code catalog (`src/host/catalog.ts`), not from `metrics.json`: sixteen entries are resolved on every read, merged ahead of the user's definitions, and never persisted. That makes them read-only by construction, keeps them out of the user's definition count (there is no count limit any more), and lets a new release add entries without a migration.

- **System (9)** — time, date and weekday (rendered live in the browser every second from `format.live`), public IP (a fixed HTTPS endpoint under the normal request guard), hostname, the first non-loopback local IPv4, platform, timezone and location. **Location** is the city the public IP resolves to; it asks `ipinfo.io/json` first and `ipwho.is` second under the normal request guard, keeps the last city for an hour, and shows unavailable (never 0 or a fabricated city) when neither answers. Fetching entries default to 300s; location uses 3600s.
- **DSH (7)** — version (read from the install manifest), runtime profile, install directory, process uptime, RSS memory, Node and Electron versions. Process-level only: no session, model or token data. Missing facts show `—`, never a fabricated value.

The first run still seeds one user definition — **DeepSeek balance** — plus the default card, which references the built-in clock and public IP. Built-in labels and the editor's option labels follow the UI language, and a metadata row describes its source as「platform · readout」in the same language. A stored definition whose id collides with the catalog (the old `sys-*` seeds) is pruned once at startup, and the `sys-`/`dsh-` prefixes are reserved.

## Refresh

Every metadata item owns its interval (`refresh.intervalSec`, default 300s, 30s–24h), edited in the metadata dialog. Live items (current time, date, weekday) carry none and tick in the browser every second. Items whose request definitions are identical share one request, and the group becomes due at the fastest interval among them: a 60s item and a 1h item on the same request are fetched every 60s and updated together. References resolve before grouping: a donor's source is fetched in an earlier wave than the items that reference it, a literal item that resolves to the same source shares that request, and a consumer whose donor has no usable value is not fetched at all (it shows `Not configured`). When the donor value changes, the consumer is re-resolved and normally refetched in the same refresh pass; it never lags more than one of its own intervals behind the donor refresh. Settings no longer carry a global minimum interval — only the timeout and `allowHttp` remain. Every snapshot reports `nextDueAt`; the client schedules the next refresh from it (clamped to 5–60s), pauses while the window is hidden, catches up as soon as it becomes visible, and the page-header **Refresh** action forces a fetch regardless of the interval. A card's refresh button is the scoped version: it forces only that card's sources plus the upstream definitions it references, then returns the full snapshot with a `nextDueAt` computed over every item, so no other source's schedule moves. The scope is a source, not a card face — two cards reading the same request update together.

## Built-in platforms

- **System**: clock/date/weekday (live), public IP, host fields (hostname, platform, architecture, timezone, home directory, local IPv4) and location (the public IP's city). These need no credentials. The public-IP lookup tries `api64.ipify.org`, then `ipinfo.io`, then `api.ipify.org`, and reports unavailable only when all three fail. The location lookup tries `ipinfo.io/json`, then `ipwho.is`, keeps the city for an hour and reports unavailable when neither returns one.
- **DeepSeek Harness**: one platform for the running app and the account. Balance (wallet plus an optional bonus note from the existing account session) and process facts (version, runtime profile, install directory, uptime, memory, Node and Electron versions). Signed out or a missing account service shows `Not configured`, never zero; the runtime rows keep working while signed out. The platform status reflects the account sign-in state. DeepSeek's "today's spend/usage" is **not** provided: the account projection exposes only wallets, and no unpublished endpoint is used.
- **wttr.in weather**: seven code-defined readouts (current temperature, feels like, humidity, wind, condition, today high & low, tomorrow high & low). A metadata item only fills a **city**; every item of the same city shares one request, and one `format=j1` response supplies all three days. Temperatures are Celsius. The service currently returns that JSON with `content-type: text/plain`, so this adapter opts into `allowTextJson`; other requests still require a JSON media type.

- **Platforms tab**: the built-in platforms above are read-only; user HTTP platforms can be created, edited and deleted. Each platform owns its base URL, authentication, shared parameters and static headers; each metadata item owns its request. Deleting a platform reports the metadata items it will invalidate.
- **HTTP platforms (data)**: a descriptor carries `baseUrl`, `auth` (`none`/`bearer`/custom header/query/basic; the secret lives in the host credential service and only its reference is stored), optional static headers and non-secret params (`orgId`, `region`, …). The request itself lives on each metadata item: `method` GET/POST, `path`, optional `query`/`body` templates. `{name}` placeholders in the path, query, headers or body are filled from the platform params; secrets never enter a template. Responses are read by each metadata item's extraction paths with the same named derivations as every other platform.
- **Request guard**: HTTPS is mandatory (unless `allowHttp`); the Host resolves the host at platform save and again at fetch time and refuses loopback/private/link-local/metadata addresses, does not follow redirects, enforces the configured timeout and response-size cap, and requires JSON. The built-in weather adapter is the one opt-in for JSON served as `text/plain`; every other path keeps the media-type requirement. Failures surface as stable codes (`missing-parameter`, `missing-credential`, `http-error`, `not-json`, `invalid-path`).

Signed cloud APIs (Volcengine V4, Baidu BCE) are out of scope for HTTP platforms; they need a built-in adapter.

## Storage and backup

Data lives in the plugin's `data/` directory (or the configured directory, or the profile fallback when the plugin directory is read-only):

- `metrics.json`: settings, user HTTP platforms, metadata definitions, credential reference names.
- `layout.json`: zones, rows-of-cells cards, and a revision number.

Writes are atomic (temp file + rename) with one `.bak`; an unreadable file is quarantined as `*.corrupt-<timestamp>` and the plugin starts empty. Copy both files to move a setup, or use export/import. Credential **values** never appear in either file.

The same startup pass rewrites definitions written against the retired `deepseek` platform to the merged `dsh` platform (`preset: 'deepseek'` → `'dsh'`, interface `account-balance` → `balance`), so existing cards keep showing the balance without user action. The rewrite is idempotent and does not write when nothing matches.

### One-time migration to request-on-item (version 3)

The first start on this version also upgrades a version 2 document once:

1. Copy `metrics.json` to `metrics.pre-v3.json`.
2. For every metadata item on a user HTTP platform, take its platform interface and render `path`, `query` and `body` with the platform params and that item's field values, then store the result as the item's `request`; drop the item's `interface` and `fields`.
3. Strip the `interfaces` array from every user platform descriptor; the platform keeps only its connection.
4. Write `metrics.json` at version 3. The version gate is written last, so a crash re-runs the idempotent steps.

After this pass the built-in platforms keep their `interfaces` selector (a code-defined readout), while a user-platform item carries its own `request` and a link item carries neither.

### One-time migration to the platform/rows format

The first start on this version migrates a `version: 1` document once, gated by the metrics version:

1. Copy `metrics.json` to `metrics.pre-platforms.json` and `layout.json` to `layout.pre-platforms.json` before any write.
2. Move `preset: 'custom'` definitions into `legacy-custom.json` (kept as an archive, never loaded) and prune fields the platform interface does not declare.
3. Rewrite `layout.json` at version 2: legacy `metrics`/`rows|inline` cards become rows of cells, cells that referenced a removed custom item are dropped, and cards that become empty are removed.
4. Rewrite `metrics.json` at version 2 with `platforms`, `settings` (the retired global interval removed) and the remaining definitions. The version gate is written last, so a crash re-runs the idempotent steps; a second start does nothing.

Rollback is manual and includes the code: stop the plugin, copy `metrics.pre-platforms.json` and `layout.pre-platforms.json` back over `metrics.json` / `layout.json`, delete `legacy-custom.json`, then restore the previous plugin build. A version 2 document is not readable by the older Host. Credentials are never touched by the migration; references may simply become orphans.

## Security

- The browser receives only extracted values, status, timestamps and links. Credentials, cookies and raw responses stay on the Host.
- Platform credentials are written through the plugin's own channel (`credential/set`, `credential/describe`, `credential/unset`) into the host credential service; the browser only learns whether a key is configured, writable, and its provider-masked preview — never the value. Outbound requests resolve the reference once per fetch, so a rotated key applies to the next request without a restart.
- Credential references are resolved per request through the host credential service; the editor shows only configured/masked state.
- The route requires the owner principal; cross-origin and unauthenticated requests are refused.
- Logs record only metadata ids and failure codes, never amounts or secrets.

## Limitations

- Built-in metadata is read-only and is not exported with the configuration; it follows the plugin version, so a downgrade can leave a card pointing at an id that no longer exists.
- There are no charts, sparklines, history or client-side sampling: every cell shows the latest value only. Weather icons are not provided either.

- One Host process at a time: concurrent Desktop and `dsh web` instances share files without a cross-process lock; the revision only detects conflicts inside one process.
- `switch` is a read-only indicator (`aria-disabled`); no control can change a platform's state.
- No history, charts, billing analysis, or multiple accounts per platform.
- HTTP platforms support declarative extraction paths only (dot, bracket, index) and named derivations; there are no expressions, pagination or multi-request items.
- **Location is the public IP's city**: a VPN, proxy or datacenter egress can resolve to a different city, and this version has no fixed-city setting. A user HTTP platform item can provide a fixed city and be referenced instead. The location lookup asks a third party (`ipinfo.io`, then `ipwho.is`) once an hour.
- **A reference borrows display text, not a raw value**: units and formatting (for example `23°C`) travel with it, there is no expression language, and a donor change reaches consumers within one consumer refresh interval. Deleting a donor leaves the reference in place; consumers show `Not configured` until an item with that id exists again.
- Auto-sized cards follow their placement preset, so moving one can change that axis; explicit px/% sizes never change. An explicit width wider than the sidebar produces a horizontal scroll there rather than being clipped.
- Placement is persisted and applied immediately, but a browser refresh is needed to load a new client bundle after an upgrade.

## Verification

- `node --test tests/*.test.mjs`: the full suite (270 tests) covering paths, extraction, validation, stores, one-time migrations (versions 1→2 and 2→3), atomic writes, the guarded fetcher, scheduler intervals, dependency waves and `nextDueAt`, built-in adapters (including location), field references and cycle checks, the HTTP platform factory, the built-in catalog and its startup prune, the DeepSeek→DSH platform merge, placement presets, card-sizing CSS contracts, the platform handler chain, the i18n dictionaries, the localized data-semantic and display labels, the React 19 Arco adapter and the panel UI render smoke tests.
- Route probe without browser credentials: `POST /info-card/ping` returns 403.
- Slot inspection: `shell.overlay` contains the `info-card` occupant.
- Visual acceptance on Desktop and `dsh web` (five zones, themes, locales, drag, popover, placement presets, sidebar wide/rail, explicit oversize scrolling) remains manual; see the change tasks.
