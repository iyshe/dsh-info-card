# Platform verification

Status: **no unverified endpoints remain.** The project ships two built-in platforms — System and DeepSeek Harness — a bundled `wttr` weather preset that the installer materializes as a normal editable and deletable stored platform, and built-in templates for Volcengine Ark and wttr that create additional custom platforms and their metadata on demand. Neither weather nor Ark is a built-in platform type; preset and template-created platforms are ordinary user data. Baidu Qianfan and the stock quote adapter were removed.

## Verified endpoints

### wttr.in weather (bundled preset and built-in platform template)

Probed from the plugin host on 2026-12-11:

- `https://wttr.in/北京?format=j1` → HTTP 200, JSON, `request[0].query = "Lat 39.91 and Lon 116.39"`: **Chinese city names resolve**.
- `https://wttr.in/Shanghai?format=j1` → HTTP 200, JSON, resolves to Shanghai.
- One response carries `current_condition[0]` plus three days under `weather[]` (roughly 15–20 KB), so today and tomorrow high/low come from the same request.
- The weather scripts created by the template send the city percent-encoded, require HTTPS, and turn a 503, a non-JSON body or a missing field into a stable error.
- Grouping: identical final `ctx.request` calls share one fetch; with the default empty `city` the URL is `https://wttr.in/?format=j1`, and changing the platform's `city` parameter changes the URL for every weather item at once. Temperatures are reported in Celsius.
- Re-probed on 2026-12-14: the same endpoint answered HTTP 200 with **`content-type: text/plain`** and a valid JSON body. The weather scripts pass `acceptTextJson: true` so the request guard still decodes it; every other request keeps the JSON media-type requirement.

Preset installation is recorded once per install in the `appliedPresets` ledger in `metrics.json` (keyed by preset id, with outcome `seeded` or `existing`). Editing the `wttr` platform keeps its `preset` source and the ledger entry; deleting the platform or its metadata does not recreate them on later startups. An install that already has a `wttr` platform, or metadata still pointing at `wttr`, is only recorded as `existing` and is never overwritten, filled in or retroactively tagged as preset. The ledger is not part of configuration export/import.

### Public IP providers

Probed on 2026-12-11:

- `https://api.ipify.org?format=json` failed from this host (connection reset after ~2.5s).
- `https://api64.ipify.org?format=json` returned `{"ip":"..."}` in ~0.5s.
- `https://ipinfo.io/json` returned JSON with an `ip` field in ~0.5s.
- The System adapter tries `api64.ipify.org`, then `ipinfo.io`, then `api.ipify.org`; one lookup serves the whole fetch group and only an all-provider failure reports unavailable.

### Location providers

Probed from the plugin host on 2026-12-14:

- `https://ipinfo.io/json` → HTTP 200, JSON with `"city":"Shanghai"`: **used first**.
- `https://ipwho.is/` → HTTP 200, JSON with `"city":"Shanghai"`: **used as the fallback**.
- `https://ipapi.co/json/` → HTTP 403, an HTML Cloudflare challenge page: **not used**, even though it normally returns a `city`.
- `https://ifconfig.co/json` and `https://api.ip.sb/geoip` also returned a `city`; kept as manual fallbacks if both production providers fail later.
- The adapter keeps the first non-empty `city`, ignores provider responses without one, and reports unavailable only when every provider fails. One lookup serves the group; the built-in `sys-location` entry refreshes hourly.

## Removed built-in platforms

- **Weather**: retired in version 6. It is now the `wttr` preset platform created automatically on first startup, and is also available as a custom platform from the Weather template; the retired `weather` function stays registered for migrated scripts but is hidden from the editor catalog.
- **Baidu Qianfan Token Plan**: its official quota endpoint was never verified, and its console-only page is not usable as an API. The link-only adapter was removed.
- **Stock quotes**: relied on the unofficial Eastmoney JSON endpoint (`push2.eastmoney.com`), which can throttle or rename fields. Removed from the built-in catalog; it is no longer maintained here.

## Volcengine Ark Coding Plan (user platform template)

The `Volcengine Ark` template platform asks for `Region`, `AccessKey ID` and `SecretAccessKey`, fixes `https://open.volcengineapi.com`, and signs `GetCodingPlanUsage` (service `ark`, `Version=2024-01-01`, body `{}`) with Volcengine V4 through `ctx.integration.ark.codingPlanUsage`. The signer is pinned to two vectors produced by `volc-sdk-golang` (`tests/volc-sign.test.mjs`): `AKLTexample` / `cn-beijing` / `GetCodingPlanUsage` → `deb80c…c047`, and `AKLTexample` / `cn-shanghai` / `GetAFPUsage` → `8a241b…bb23`. **No live AK/SK with Ark read permission was available in this environment**, so the HTTP exchange itself was not exercised; the parser, host-function orchestration, missing-credential, no-plan and permission/signature paths are covered by fixtures and unit tests. The ARK inference API key is rejected by the control plane and is never sent.

## Known platform notes

- **DeepSeek account usage**: verified read-only on 2026-12-14 against the signed-in account. The Platform session token (header `x-dsh-auth-token`, host-only) reads `GET /api/v0/usage/by_api_key/amount` and `.../cost`; the Platform usage page's own bundle uses the same endpoints with `start`/`end` (whole days) and `tz` (whole-hour seconds). The account, DSH (`key_type: DSH`) and one-`tracking_id` scopes aggregate as documented; sanitized fixtures live in `tests/fixtures/deepseek-usage/`. This is a private, unpublished surface, so it stays best-effort: a failure is `Not configured` or a stable error, never `0`.
