# Info card

Turn anything you can query — DeepSeek balance, time, public IP, token usage and quotas — into floating cards. Platforms are namespaces for parameters and metadata; each metadata item reads through a platform parameter, a whitelisted function or its own request, with request-level signers for authentication. Build rows of cells, drag cards anywhere, pin them to layout regions, and choose which metadata and colors each card shows. The Host collects and normalizes; the browser renders only extracted values.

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

- **Host** (`host.js`, `lib/`): metadata definitions and layout stores, the platform runtime registry, the whitelisted function registry, the guarded HTTP fetcher, per-source scheduler, and a private route.
- **Route**: `POST /info-card/<endpoint>` on the host web server. The server admits the route itself (default `required`, browser Host/Origin fence plus signed cookie) and hands the admitted `Peer` to the handler; the route only checks `principal.kind === 'owner'`. `connection.admit` stays as the fallback for carriers that pass no `Peer`. Unauthenticated requests are refused before the handler.
- **Client** (`client.js` generated from `src/client/**`): one snapshot store shared by all cards, five placement zones, card/popover rendering, and the builder page.

Design note: the design originally used `connection.rpc.handle`. That API is unusable in DSH `0.2.2-rc.5` because its internal owner context does not inject `webServer`; the equivalent raw prefix route implements the same owner-only contract.

## Source layout

- **Host model**: `src/host/core/functions.ts` is the whitelist (pure functions, host functions and signers); `core/params.ts` evaluates platform parameters and templates; `core/request.ts` builds and signs requests; `core/read.ts` turns a fetch group into metrics. `presets/index.ts` declares the built-in platform namespaces and materializes every stored platform into one runtime contract. Platform-neutral result builders live in `lib/metric-result.js`.
- **Client assembly**: `src/client/index.tsx` is the only assembly point (store creation, slot registration, sidebar entry, stylesheet and component-theme injection). `pages/` holds the panel shell and the Metadata/Cards/Settings pages; `components/` holds the editor dialogs, the card runtime, the shared card preview and the error boundary; `app/` holds the snapshot store, hooks, i18n, the Arco theme bridge, placement presets and constants; `ui/` holds the component entry point and the form layout helper.
- **Placement presets**: `app/placement-presets.ts` is the single source of truth for each placement's auto width/height, container axis, alignment, viewport cap and overflow; the card runtime, slots, stack and preview all consume its resolver.
- **Layer rules** (enforced by `tests/architecture.test.mjs`): pages do not import each other except through the `BuilderSection` shell, `components/` and `ui/` never import a page, and the pure modules (`constants`, `i18n`, `format`, `styles`, `placement-presets`, `components/style`, `ui/preview`) stay free of React and DOM access.
- **Extending it**: a new value source is a whitelisted function (one entry in `src/host/core/functions.ts`, with its parameter schema) or a per-item request — no handler or validator change. A new signature protocol is one entry in `src/host/core/signers.ts`, reusable by every request. Platforms themselves are data: a namespace with named parameters, created on the Platforms tab.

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

- **Platform**: a namespace that declares named parameters and hosts metadata items. It owns no address, authentication, headers, interfaces or type. Parameter kinds are `text`, `boolean`, `select`, `secret` (a host credential reference), `env` and `expression`. Built-in namespaces (`system`, `dsh`) are code-supplied with fixed parameter sets; user namespaces are created by the user, optionally from a built-in template, with editable parameters and metadata. All are materialized into one runtime contract (`id`, `label`, `builtin`, `params`, `sourceKey`, `read`, optional `probe`).
- **Built-in catalog**: twenty code-supplied definitions (9 system, 11 DSH) merged ahead of the user definitions at read time and marked `locked: true` in the definitions payload. They are expressions, never written to `metrics.json`, survive an emptied data directory, and do not count against the user's own definitions. Ark and weather metadata are not built in and are never preinstalled; the built-in Ark and Weather templates create them as ordinary user metadata when a user creates a platform.
- **Metadata** (Chinese UI: 元信息; code and data still use `Metric`/`defs`): platform id (`platform`), exactly one value source, data semantics (`currency`, `percent`, `tokens`, `credits`, `count`, `boolean`, `text`, `link`), display form (`text`, `bar`, `badge`, `switch`, `link`) and its own refresh interval. The source is either an **expression** (`$fn(...)`, `$platform.param`, `$env.NAME`, literals and record field access) or a **request** (`method`, absolute `url`, optional `headers`/`query`/`body` with `{param:name}` and `{env:NAME}` templates). Request items carry extraction paths and may carry a `sign` spec; expression items produce their value directly. A link item carries neither. A metric may also carry an optional `direction` (`up`, `down`, `flat`); it never changes the data semantics or the display form.
- **Card**: ordered rows of cells (1–4 rows, 1–4 cells per row, at most 8 cells), an optional title (stored as `label`, shown on the top border; blank or missing means no title line and no reserved space), one of five zones, and an optional size (`width` as `auto`/`px`/`%`, `height` as `auto`/`px`). Each cell may carry an optional `label` display name; a non-blank value replaces its metadata's name, while a blank or missing value falls back to the metadata label (or the metadata id when the item is missing). A single-cell card follows the same rule and its title never replaces the cell label. Cells in a row share the width equally. Each cell MAY carry `contentLayout`: `inline` (the default: label left, readout right) or `stacked` (label on one line, readout on the next, both left-aligned). An auto axis reads the placement preset; an explicit axis is exact in every placement. Cards without a `height` load as `auto`. Legacy files with `metrics` + `rows`/`inline` load through a lossless mapping (rows → one cell per row, inline → one row of cells) and save back as rows only.
- **Zone**: `top-left`, `top-right`, `bottom-left`, `bottom-right`, `composer-dock`, each with its own offsets.

## Using it

Open **Info card** in the left sidebar. The plugin's **Details page is introduction-only**; platforms, metadata, cards and settings live on the sidebar page. The page is the host's centred, readable column: one title, one summary line (`N metadata · M cards · K need attention`, where the attention count filters the list), a quiet line tab bar with counts (Platforms first), and the active pane below it. Platforms and metadata render as hairline rows with a status dot; cards render as a grid of previews (no placement or offset controls); settings sit in two hairline sections. The tab you pick is remembered for the session.

1. **Platforms**: the list shows every platform with its parameter state (`Ready` or `Credentials not configured`) and how many metadata items reference it. Built-in platforms open read-only — their parameter sets and expressions are code, and the detail lists the metadata items that belong to that platform and each item's source. **New platform** opens the dialog: when creating, choose a built-in template (Weather, Volcengine Ark or Blank platform) at the top. A template fills in the suggested id, name and parameter list and previews the metadata items that will be created with it; its parameter keys and types are locked, while labels and values stay editable. Without a template the dialog offers the manual name, id and parameter list (text, boolean, select, secret, environment variable or expression). Saving a template creates the platform and its metadata together; both remain ordinary editable data with no template-origin field. The picker appears only on creation; editing an existing platform opens the manual editor. Secrets are written through the host credential service; the data file keeps only the reference. A create row sits under the list as well, and a user platform's row menu stays visible, so edit and remove are always reachable. A platform may be saved before its first metadata item.
2. **Metadata**: **New metadata item** opens an editor dialog — pick a platform, then pick one value source: an **expression** or a **request**. The expression editor triggers completion when you type `$`: functions show their signature and `→ output type`, platforms show their parameters after a dot (`$demo.region`). Inserting a function writes `$fn()` at the caret and lists its input parameters below; every argument position accepts another expression. A request source carries the method, absolute URL, optional headers/query/body JSON (templates use `{param:name}` and `{env:NAME}`), and an optional signer with its credential bindings; it also carries extraction paths. The **Data semantics** and **Display form** selects use localized option labels. Press **Test** to run the same evaluation path and preview the value (raw responses never leave the Host), set the item's refresh interval (30s–24h; live clock items have none), then **Save**. Built-in entries live in a collapsed, read-only group above the user list: they expose no edit or remove action, they are not exported with the configuration, and their failures are counted on the group header rather than in the page summary. Editing an existing item opens the same dialog with its current values; closing it with unsaved edits asks before discarding. Deleting asks for confirmation first and names the cards that use it. Rows stay quiet: the row itself opens the editor (Enter works too) and the `⋯` menu reveals Edit and Remove.
3. **Cards**: **New card** opens a dialog — set an optional title (leave it blank to hide it), build rows and cells (add, remove and move rows; add or remove cells; each cell shows a “Metadata” field that picks one metadata item and a “Display label” field that optionally overrides its name, where a blank value uses the metadata name; toggle each cell between side-by-side and stacked; the picker searches by name or source; at most 4 rows, 4 cells per row and 8 cells in total), set a background and text colour, set a width (`auto`/`px`/`%`) and a height (`auto`/`px`); while either axis is auto, the dialog states which placement default applies (for example “Auto — Sidebar foot: fill width × content height”) and the live preview uses that preset. When no metadata exists yet, the dialog can open the metadata editor on top of itself, so the card draft survives. The page lists every card as a live tile: only the card itself renders (scaled down when wider than the tile), with **Edit** and **Remove** always visible under it. Removing asks for confirmation. Position is not edited here: drag a card on the main view to move or pin it.
4. **Settings**: **Refresh policy** holds the request timeout and the `allowHttp` switch — the refresh interval belongs to each metadata item, not to a global setting. **Save** is enabled only while the draft differs from the stored policy, and a saved policy shows a short confirmation. **Configuration** shows the data directory and exports or imports the configuration JSON (platforms, metadata and layout).

Every field in the three editors carries a small info icon next to its label; hovering or focusing it opens a one-sentence tooltip explaining what goes in (for example “Path relative to the base URL, starting with /”).

On the panel: drag the card body to move it, sort it inside its strip, or use `Alt+↑/↓` inside a corner/slot. Clicking a normal card no longer opens a detail panel; a single link card still opens its usage page directly. The `⋯` menu offers **Edit** and **Remove**: Edit opens the card editor right over the main view (no trip to the plugin page), and Remove asks for confirmation. The menu itself is portalled outside the card, so a fixed-height card or a scrolling strip never clips it. Hovering or focusing a card also reveals a refresh button to the left of `⋯`; it forces this card's own sources immediately (never the whole library) and spins until the response lands, and cards made only of live clock items or links show no refresh button.

## Card appearance

A card is an instrument, not a decoration: a tinted glass layer (`bg-layer-2` at 88% with a 10px backdrop blur) and one hairline border — no drop shadow in either theme; the edge comes from the border and the spacing. An optional title sits on the top border at the left, centered across the line on a patch of the card surface, at `10/14` medium in secondary text; it takes no height inside the card, stops before the hover actions and truncates with an ellipsis when narrow. A blank title renders no node and reserves nothing. The card shell itself does not clip; an inner body carries the `16×12` padding and clips overflow, and stacks, slot strips and grid tiles reserve 7px of top clearance only when a title is present. Labels are quiet (`11/15`, secondary, tracked `0.02em`). One label rail per card: a card measures its widest cell label — the custom display name when one is set, otherwise the metadata name — off the card surface with the same label typography, and every label in that card takes that width, capped at the 120px label limit. Values and progress bars therefore start at the same point even when the labels differ in length. The width is recomputed when the labels, their locale or the loaded web fonts change, is never stored in the layout, and a card too narrow for the rail still shrinks and truncates its labels instead of overflowing. Cards stay display-only: the rail is a card-scoped CSS property, not a form layout, and the editors' Arco forms are the only place labels behave as form labels. Numeric readouts use the host code stack with `tabular-nums` at `14/18` semibold, so a live clock or a changing balance never jitters the row width; a text readout (weather, hostname, an IP) uses the interface font at `14/18` with medium weight, so prose does not read as code. The readout is the only element that carries weight, size and primary colour at once, so the eye lands on the value first and the label acts as its caption. Every card is the same box: one 12px radius, one `16×12` content padding, an 8px gap between rows and a 12px gap between cells. By default every cell keeps its label on the left and its readout on the right; a cell set to `stacked` puts the label on the first line and the readout on the second, both left-aligned with no gap, while the readout's own bar, remaining amount and countdown still sit inline. Cells in one row share the width equally and rely on cell padding for separation, without a hairline divider; a stacked cell makes an auto-width card as wide as the wider of label and readout (instead of their sum) and adds one line of height. Content never leaves the box: the body clips, and a label or readout that does not fit truncates with an ellipsis instead of spilling into the surrounding layout.

The `bar` display form uses the bundled Arco Progress component: 4px high, with no built-in percentage text and the same threshold colours. In a cell with spare width the bar fills the span between the label and the value, keeping a 48px minimum; in a stacked cell it fills the readout line. The value text, remaining amount and countdown stay at their natural width.

The **Cards** page edits two optional style fields per card:

- **Background**: a hex color tint that keeps the glass translucency; clearing it returns to the theme layer.
- **Text color**: a hex color covering the title, labels, values, links and the default bar fill by overriding the card-scoped label tokens; clearing it returns to the host theme.

A card with a fixed height shows its rows from the top and clips whatever does not fit; its title stays on the top border, outside the clipped body. It never scrolls internally, so a short card still reads at a glance. The height applies in every placement, including slots: the card keeps its box and row structure; there is no separate inline shape to preserve. An auto axis uses the placement preset, so moving an auto card between placements can change that axis; an explicit px/% axis never changes.

The editor shows a live style preview of the card with the current metadata. Width and height are edited in the card dialog; alignment stays part of the stored layout and still applies to cards that set it. Placement is not edited here: drag the card on the main view to move or pin it.

### Grid previews

The Cards page is a grid of tiles, each showing the card itself rather than a summary row. The tile is the real card renderer — the same title and cells, bars, badges, switches, links and live clock ticks the main view uses — just without the three-dot menu; the preview ticks every second so clock cards keep moving. A tile renders the card with its effective placement preset: an auto axis follows that preset, `px` keeps its value, and `%` is resolved against a 360px reference width for the preview (the scale still reflects the configured percentage). The whole card is then scaled down when it is wider than the tile, so a size change is visible immediately. The scale is computed from measured layout sizes, and the tile reserves the scaled height so the grid rows stay even. Nothing else sits under the preview except the always-visible Edit and Remove actions — no name, metadata summary, size or placement caption.

### Page-level components

The page's dialogs and form controls come from a bundled component library rather than hand-written controls, so dialogs get working focus traps, Escape handling and form semantics. The three editors use the bundled component library's Form for field layout: titled sections, a fixed 132px label column supplied by `labelCol` with left-aligned labels, a flexible control column, help tooltips and field hints from `Form.Item`, and a footer with secondary actions left and commit actions right. Draft values stay in each editor's own state rather than in the Form store. Labels wrap inside the column rather than squeezing controls, and at narrow widths fields switch to a stacked label-above-control layout. The content area is capped in two layers: the dialog root carries `dsh-ip-dialog`, which caps `.arco-modal` at `80vh`; inside, `.dialog` takes `max-height: calc(80vh - 190px)` (Arco's header, content padding and footer) and `overflow: auto`. That keeps the header and footer on screen and puts the scrollbar inside the body (`overscroll-behavior: contain`, stable gutter), independent of how Arco wraps its content. The page behind never grows a scrollbar. The card editor groups basics / content / appearance / size / preview; the metadata editor groups basics / data source / value / display / refresh / preview; the platform editor groups basics and then either the platform type's connection (fixed URL, fields and fixed values) or HTTP authentication and parameters. The page chrome — tabs, list rows, row action menus, buttons, empty and loading states and the save bar — uses the same bundled component library: tabs render through Tabs with the page's tablist role, roving focus and arrow-key switching kept in a wrapper; lists render through List with Dropdown/Menu row actions; empty and loading states use Empty and Skeleton. The wrappers keep the page's keyboard, focus-return and hover-reveal contracts. Controls with no equivalent component (the expression completion popup, the card row/cell builder and the drag surfaces) stay as plugin markup styled with the host token set. Floating cards keep their own markup: they interact with frame geometry, `backdrop-filter` and the drag ghost, which a generic card component would fight.

Every colour comes from the host theme (`--dsw-alias-*`), and focus uses the host focus ring tokens. A small bridge maps the host palette onto the component layer's tokens at mount, and again whenever the host theme attribute changes, so light and dark both follow the window. The same palette is applied to the popup host and to the page subtree that renders inline controls; the scoped stylesheet and the runtime bridge together keep the component library's default palette from leaking into either surface. Palette entries the library stores as `r,g,b` triples are resolved in the browser, including focus, disabled and tint steps derived from the host colours; the rest are mapped in CSS.

The plugin's own styles are split by ownership. `app/global.css` is the public token layer only — today the chip minimum height, appended at mount from the placement presets; the card and overlay primitives shared by several components live in `components/CardKit/kit.module.css`; the page chrome lives in `components/PageParts/index.module.css`; every other component and page owns its rules in an `index.module.css` next to its code. The build compiles each stylesheet to `dsh-ip-<local>-<hash>` classes and injects it into its own plugin-owned `<style>` tag, so a component class name can never match the host or another plugin. Interaction logic finds card controls, row menus, stacks and drag clones through `data-*` attributes rather than class names, so compiled names are free to change.

The component library stylesheet is the one global sheet: it is injected once into a plugin-owned `<style>` tag. Its `body`/`html` rules — the vendored copy includes normalize.css — are rewritten into a `dsh-ip-arco` scope class or dropped during the build, and dialogs mount into a plugin-owned popup host instead of `document.body`, so neither the styling nor the stacking context leaks into the rest of the window.

## Built-in metadata

Built-in metadata comes from a code catalog (`src/host/catalog.ts`), not from `metrics.json`: twenty entries are resolved on every read, merged ahead of the user's definitions, and never persisted. They are expressions over platform parameters and whitelisted functions, so they are read-only by construction and a new release can add entries without a migration.

- **System (9)** — time, date and weekday (rendered live in the browser every second from `format.live`), public IP, hostname, local IPv4, system, timezone and location. The fetching entries read the `system` namespace's parameters, backed by `getIp`, `ipToLocation` and `hostInfo`; location asks `ipinfo.io/json` first and `ipwho.is` second, keeps the city for an hour, and shows unavailable (never 0 or a fabricated city) when neither answers. Live entries carry no interval; fetching entries default to 300s and location to 3600s.
- **DSH (11)** — seven process facts (version, runtime profile, install directory, process uptime, RSS memory, Node and Electron versions) through `hostInfo`, plus four account-usage entries (spend today, tokens today, Harness-key spend today and Harness-key tokens today) through `dshUsage`. Missing facts show `—`; an unavailable usage read shows `Not configured` or a failure, never `0`.

### First-run metadata and platform templates

A fresh install creates one ordinary user definition — **DeepSeek balance** — and the default card, which references the built-in clock and public IP. It creates no user platforms and no weather or Ark metadata. Built-in labels follow the current UI language, template labels are localized when the platform is created, and a metadata row describes its source as「platform · expression/request」. A stored definition whose id collides with the catalog is pruned once at startup, and only the `sys-` and `dsh-` prefixes are reserved; `weather-` and `ark-` are ordinary ids.

- **Weather template** (`wttr`, one `city` text parameter, empty means "locate by IP") — when a user creates a platform from it, seven ordinary metadata items are created: current temperature, feels like, humidity, wind, condition, today high & low and tomorrow high & low. Each item carries `GET https://wttr.in/{param:city}?format=j1`, `acceptTextJson` because wttr serves its j1 JSON as `text/plain`, and an extraction path; the wind and high/low items also carry a text template for their composite readouts. Items whose requests are identical share one fetch per wave. The retired `$weather` function stays registered so stored expressions keep evaluating, but it is hidden from the editor catalog and its built-in metadata is gone.
- **Volcengine Ark template** (`ark`, parameters `region`, `accessKeyId` and `secretAccessKey`) — creates the 5-hour, weekly and monthly Coding Plan items through `$arkUsage(window: "...", measure: "used")`, with a percent bar and reset countdown. Each platform instance gets its own secret reference.
- **Templates are code data** — built-in JSON documents carry the platform parameters and metadata definitions; they are not read from the data directory and leave no template-origin field in the created platform. The created platform and metadata remain ordinary editable and deletable user data.

## Refresh

Every metadata item owns its interval (`refresh.intervalSec`, default 300s, 30s–24h), edited in the metadata dialog. Live items (current time, date, weekday) carry none and tick in the browser every second. Platform parameters are evaluated on demand inside a refresh wave through one global resolver, memoized once per wave, and carry no interval or status of their own; a parameter failure surfaces on the item that consumes it as `Not configured`. Expressions can reference any platform's parameters as `$platform.parameter` (including secrets) and identical expressions on the same platform share one evaluation per wave. Items whose request definitions are identical share one request, and the group becomes due at the fastest interval among them. Settings carry only the timeout and `allowHttp`. Every snapshot reports `nextDueAt`; the client schedules the next refresh from it (clamped to 5–60s), pauses while the window is hidden, catches up as soon as it becomes visible, and the page-header **Refresh** action forces a fetch regardless of the interval. A card's refresh button is the scoped version: it forces only that card's sources, then returns the full snapshot with a `nextDueAt` computed over every item.

## Platforms

- **System** (built-in): the parameter namespace behind the clock, IP and host entries. Its parameters call `getIp`, `ipToLocation` and `hostInfo`; no credentials are needed. The public-IP lookup tries `api64.ipify.org`, then `ipinfo.io`, then `api.ipify.org`, and reports unavailable only when all three fail.
- **DeepSeek Harness** (built-in): the namespace behind the process facts, balance and account usage. Balance uses the host account session; usage uses the Platform session (`x-dsh-auth-token`, host-only) and the private usage endpoints. Signed out or a missing account service shows `Not configured`, never zero; the process facts keep working while signed out. Platform status only reflects parameter completeness — sign-in state appears on the item.
- **wttr** (user platform created from the built-in Weather template): the namespace behind the seven weather items. Its only parameter is `city`, empty by default so wttr.in locates by IP; setting it to a name (or `$system.location`) changes every weather item because their requests reference `{param:city}`. The items declare `acceptTextJson` because wttr.in serves its JSON as `text/plain`.
- **Ark** (user platform created from the built-in Ark template): `region`, `accessKeyId` and `secretAccessKey` parameters; the template creates the 5-hour, weekly and monthly Coding Plan metadata. A user-created expression `$arkUsage(window: "session")` signs `GetCodingPlanUsage` with Volcengine V4 on `https://open.volcengineapi.com` and returns `{ value, limit, resetsAt }`; the ARK inference API key is rejected.

### Expressions

Metadata values and platform parameters can be expressions: `$fn(args)`, `$platform.parameter`, `$env.NAME`, literals and `$fn(...).field` for record outputs. There are no arithmetic operators or user-defined functions; nesting depth, length and argument count are bounded, and static checks run on save. Functions declare typed inputs and an output (`number`, `text`, `boolean`, `time`, `any` or a `record` with named fields); `sum`, `randomInt`, `number`, `text` and `boolean` join the built-ins. `$randomInt` is volatile (each call is evaluated separately), while identical expressions on the same platform share one evaluation per wave. The editor triggers completion on `$`, inserts `$fn()` with its input parameter placeholders, and shows the inferred output type.

Platform parameters are addressed with a qualified name: any expression can read `$platform.parameter`, including secret parameters, and the global resolver detects cycles across platforms. This version deliberately adds no masking or taint layer for values derived from secrets; the host never logs them and the data file stores only the reference.

### Requests and signers

A request item carries `method`, an absolute `url` and optional `headers`, `query` and `body`. Templates accept `{param:name}` (a platform parameter) and `{env:NAME}` (an environment variable); secrets never enter a template. A request may declare `acceptTextJson: true` when the endpoint serves its JSON body as `text/plain`; only that media type is then accepted for it and every other guard stays unchanged — the media type is part of the fetch-group key. A text item may also carry `format.template` with `{value}` and `{limit}` slots for composite readouts (for example `{value} km/h {limit}`); a missing slot field is a failure, never an empty string. A request may add `sign`, which names a whitelisted signer (`volc-v4`, `aws-v4`, `hmac-auth`, `basic`), binds its roles to platform parameters, and receives the fully resolved request — so canonicalization and payload hashes never appear in user data. The request guard still requires HTTPS (unless `allowHttp`), resolves the host before every fetch, refuses loopback/private/link-local/metadata addresses, does not follow redirects, enforces the timeout and size cap, and requires JSON unless the request opted into text JSON. Failures surface as stable codes (`missing-parameter`, `missing-credential`, `http-error`, `not-json`, `invalid-path`).

### DeepSeek account usage

The `dshUsage` function has three scopes: `account` (every key, matching the Platform usage page's "all keys"), `dsh` (the `key_type: DSH` Harness key) and `key` (one `tracking_id`). The account scope **includes** the Harness key, so the two are never summed for display. Each item picks a window (`today` or `month`) and a metric (`cost` or `tokens`).

- **Window**: today is the host's local midnight through the next local midnight; this month is the local first of the month through the end of today. The adapter sends `start`/`end` as Unix seconds and `tz` as the host offset in seconds; the endpoint requires a whole-day range (a partial day answers `INVALID_PARAM`) and a `tz` that is a multiple of 900.
- **Amounts**: tokens are the sum of every `*_TOKEN` field (response plus prompt cache hit/miss); `REQUEST` and `FUNCTION_CALL` are counts, not tokens. Costs are decimal strings summed per currency group (`CNY` preferred), and tool (`function_series`) usage is part of the same scope.
- **Private endpoint**: these are unpublished Platform endpoints, read with the account session token and never with an API key. They can change without notice; keeping the parsing in one pure module and never fabricating a zero is the mitigation.
- **No matching key**: a scope with no matching series reads as `0` for that window because the request succeeded; a request failure or an unreadable envelope is a failure or `Not configured`.

The four built-in entries are spend today, tokens today, Harness-key spend today and Harness-key tokens today. They are code-only catalog entries, so a fresh install, an emptied data directory and an upgrade all show them without a migration, and their failures count on the built-in group header rather than the user summary.

## Storage and backup

Data lives in the plugin's `data/` directory (or the configured directory, or the profile fallback when the plugin directory is read-only):

- `metrics.json`: settings, user platforms, metadata definitions, credential reference names.
- `layout.json`: zones, rows-of-cells cards, and a revision number.

Writes are atomic (temp file + rename) with one `.bak`; an unreadable file is quarantined as `*.corrupt-<timestamp>` and the plugin starts empty. Copy both files to move a setup, or use export/import. Credential **values** never appear in either file.

The same startup pass rewrites definitions written against the retired `deepseek` platform to the merged `dsh` platform (`preset: 'deepseek'` → `'dsh'`, interface `account-balance` → `balance`), so existing cards keep showing the balance without user action. The rewrite is idempotent and does not write when nothing matches.

### One-time migration to the parameter/value model (version 4)

The first start on this version upgrades a version 3 document once:

1. Copy `metrics.json` to `metrics.pre-v4.json` and `layout.json` to `layout.pre-v4.json` before any write.
2. Drop the old built-in platform records (`system`, `dsh`, `deepseek`, `wttr`); they are code namespaces now. Keep user platforms as namespaces: drop `baseUrl`, `auth`, `headers`, `kind`, `adapter` and `interfaces`; turn a stored platform auth secret into a `secret` parameter; keep non-secret parameters.
3. Rewrite each definition into a value source: a request item gets an absolute `url` from the old base URL and path (legacy `{name}` placeholders become `{param:name}`; platform auth becomes a header template or a `basic` signer); built-in readouts become `now`, `getIp`, `ipToLocation`, `hostInfo`, `dshBalance`, `dshUsage`, `weather` or `arkUsage` function sources; a definition whose readout is unknown stays visible but disabled (`env: LEGACY_DISABLED`) and is archived in `legacy-v4.json`.
4. Ensure the legacy `ark` platform exists and write `metrics.json` at version 4. The version gate is written last, so a crash re-runs the idempotent steps; a second start does nothing.
5. Rollback: restore the two `.pre-v4.json` backups and the previous build. Credentials are never touched.

The earlier version 3 (request-on-item) and version 2 (platform/rows) upgrades remain in the code for very old documents.

### One-time migration to expressions (version 5)

The first start on this version upgrades a version 4 document once:

1. Copy `metrics.json` to `metrics.pre-v5.json` and `layout.json` to `layout.pre-v5.json` before any write.
2. Platform parameters of type `function` become `type: 'expression'`; their `fn` and `args` are rendered as `$fn(...)` with `$platform.parameter` / `$env.NAME` / literal arguments. Secret arguments reuse an existing secret parameter or create one.
3. Metadata `value.kind` `param` / `env` / `function` becomes `kind: 'expression'` (`$platform.parameter`, `$env.NAME`, `$fn(name: literal, ...)`); `fields` and expression-type `extract` are removed. `request` and link items are unchanged.
4. The built-in catalog becomes expression-based and drops the three Ark entries. The `ark-` prefix stops being reserved. For each Ark id that a card still references and that has no user definition, a normal user metadata item is created (percent bar with reset countdown); new installs get none.
5. Write `metrics.json` at version 5. The version gate is written last, so a crash re-runs the idempotent steps.
6. Rollback: restore the two `.pre-v5.json` backups and the previous build. Credentials are never touched.

### One-time migration to the wttr weather platform (version 6)

The first start on this version upgrades a version 5 document once:

1. Copy `metrics.json` to `metrics.pre-v6.json` and `layout.json` to `layout.pre-v6.json` before any write.
2. Seed the `wttr` user platform (unless it already exists) and its seven weather items; an item whose id already exists is never overwritten. An existing `wttr` platform that lacks the `city` parameter gets it added.
3. Move stored definitions whose `platform` is `weather` to `wttr` and delete the stored `weather` platform record. Cards need no change because the weather items keep the retired catalog ids (`weather-*`). Definitions that an earlier version had already disabled (`value.expression` is `$env.LEGACY_DISABLED`) are left untouched: they stay visible as `Not configured` and the user re-points them; the migration never guesses a city or an extraction path to revive them.
4. Write `metrics.json` at version 6. The version gate is written last, so a crash re-runs the idempotent steps; a second start does nothing and a deleted preset item stays deleted.
5. Rollback: restore the two `.pre-v6.json` backups and the previous build. Credentials are never touched.

Fresh installs do not run this migration and create no platforms; the Weather template is the user-facing path when weather data is wanted.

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
- Request items support declarative extraction paths only (dot, bracket, index and an equality selector) plus named derivations; anything more belongs in a whitelisted function.
- **Location is the public IP's city**: a VPN, proxy or datacenter egress can resolve to a different city, and this version has no global fixed-city setting. The `wttr` platform's `city` parameter can pin one, and a weather item can also be edited to use its own request. The location lookup asks a third party (`ipinfo.io`, then `ipwho.is`) once an hour.
- **Platform parameters are global by qualified name**: any expression can read `$platform.parameter`, including secrets, and the resolver evaluates them on demand per wave. This version deliberately adds no interception or masking for secret values that a user chooses to display.
- Auto-sized cards follow their placement preset, so moving one can change that axis; explicit px/% sizes never change. An explicit width wider than the sidebar produces a horizontal scroll there rather than being clipped.
- Placement is persisted and applied immediately, but a browser refresh is needed to load a new client bundle after an upgrade.

## Verification

- `node --test tests/*.test.mjs`: the Host entry smoke test, template catalog and instantiation tests (localized parameters and metadata, validation, per-instance secret refs and unique ids), fresh-install seed behavior, and the weather-platform suite (request fingerprints, the `text/plain` opt-in, text templates, one-fetch grouping, the deprecated function, and the version 6 migration with its backup, idempotence and no-overwrite checks).
- Route probe without browser credentials: `POST /info-card/ping` returns 403.
- Slot inspection: `shell.overlay` contains the `info-card` occupant.
- Visual acceptance on Desktop and `dsh web` (five zones, themes, locales, drag, popover, placement presets, sidebar wide/rail, explicit oversize scrolling) remains manual; see the change tasks.
