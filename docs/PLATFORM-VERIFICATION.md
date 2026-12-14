# Platform verification

Status: **no unverified built-in platforms remain.** The project ships three built-in platforms — System, DeepSeek Harness and wttr.in. Volcengine Ark, Baidu Qianfan and the stock quote adapter were removed from the built-in catalog.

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

- **Volcengine Ark Coding Plan** and **Baidu Qianfan Token Plan**: their official quota endpoints were never verified, and their console-only pages are not usable as an API. The link-only adapters were removed. Anyone with a confirmed official JSON endpoint can recreate them as a user HTTP platform on the Platforms tab.
- **Stock quotes**: relied on the unofficial Eastmoney JSON endpoint (`push2.eastmoney.com`), which can throttle or rename fields. Removed from the built-in catalog; it is no longer maintained here.

## Known platform notes

- **DeepSeek (the DSH platform's balance interface)**: only wallet balances are available through the host account service; no usage numbers are exposed.
