# Platform verification

Status: **no unverified built-in platforms remain.** The project ships three built-in platforms — System, DeepSeek Harness and wttr.in. Volcengine Ark is no longer a built-in platform: it is a **user adapter platform type** (see below). Baidu Qianfan and the stock quote adapter were removed.

## Verified built-in platforms

### wttr.in weather

Probed from the plugin host on 2026-12-11:

- `https://wttr.in/北京?format=j1` → HTTP 200, JSON, `request[0].query = "Lat 39.91 and Lon 116.39"`: **Chinese city names resolve**.
- `https://wttr.in/Shanghai?format=j1` → HTTP 200, JSON, resolves to Shanghai.
- One response carries `current_condition[0]` plus three days under `weather[]` (roughly 15–20 KB), so today and tomorrow high/low come from the same request.
- The adapter sends the city percent-encoded, requires HTTPS and JSON (the request guard), and maps a 503, a non-JSON body or a missing field to `unavailable` with a reason.
- Grouping: `sourceKey` is the lowercased city, so every metadata item of the same city shares one fetch. Temperatures are reported in Celsius.
- Re-probed on 2026-12-14: the same endpoint answered HTTP 200 with **`content-type: text/plain`** and a valid JSON body. The adapter opts into `allowTextJson` so the request guard still decodes it; every other platform keeps the JSON media-type requirement. A live location→weather reference returned `Shanghai` and `9°C`.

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

- **Baidu Qianfan Token Plan**: its official quota endpoint was never verified, and its console-only page is not usable as an API. The link-only adapter was removed.
- **Stock quotes**: relied on the unofficial Eastmoney JSON endpoint (`push2.eastmoney.com`), which can throttle or rename fields. Removed from the built-in catalog; it is no longer maintained here.

## Volcengine Ark Coding Plan (user adapter platform)

A `Volcengine Ark` platform type asks for `Region`, `AccessKey ID` and `SecretAccessKey`, fixes `https://open.volcengineapi.com`, and signs `GetCodingPlanUsage` (service `ark`, `Version=2024-01-01`, body `{}`) with Volcengine V4. The signer is pinned to two vectors produced by `volc-sdk-golang` (`tests/volc-sign.test.mjs`): `AKLTexample` / `cn-beijing` / `GetCodingPlanUsage` → `deb80c…c047`, and `AKLTexample` / `cn-shanghai` / `GetAFPUsage` → `8a241b…bb23`. **No live AK/SK with Ark read permission was available in this environment**, so the HTTP exchange itself was not exercised; the parser, adapter orchestration, missing-credential, no-plan and permission/signature paths are covered by fixtures and unit tests. The ARK inference API key is rejected by the control plane and is never sent.

## Known platform notes

- **DeepSeek account usage**: verified read-only on 2026-12-14 against the signed-in account. The Platform session token (header `x-dsh-auth-token`, host-only) reads `GET /api/v0/usage/by_api_key/amount` and `.../cost`; the Platform usage page's own bundle uses the same endpoints with `start`/`end` (whole days) and `tz` (whole-hour seconds). The account, DSH (`key_type: DSH`) and one-`tracking_id` scopes aggregate as documented; sanitized fixtures live in `tests/fixtures/deepseek-usage/`. This is a private, unpublished surface, so it stays best-effort: a failure is `Not configured` or a stable error, never `0`.
