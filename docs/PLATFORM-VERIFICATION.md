# Platform verification

Status: **pending for Volcengine Ark and Baidu Qianfan.** Both presets currently expose a usage-page link only and never report a number.

## What to capture for one platform

Open the plan/quota page in the platform console, then:

1. DevTools → Network → Fetch/XHR; reload the page.
2. Find the request whose response carries the quota/remaining values.
3. Record:
   - HTTP method and full URL;
   - request header **names** only (never paste cookies or keys);
   - a response sample with numeric values replaced by placeholders;
   - whether the origin is an official API domain (`ark.cn-beijing.volces.com`, `qianfan.baidubce.com`, ...) or a console-only domain (`console.volcengine.com`, `console.bce.baidu.com`, ...).
4. If the origin is console-only, the platform stays `link` — cookie replay is intentionally out of scope.
5. If an official API exists, record its authentication (AK/SK signature, plan-specific bearer key) and the action/version or endpoint path.

## Acceptance for adding a `quota` preset

- Endpoint and authentication documented above.
- One recorded response drives a fixture test in the repository.
- The adapter maps every available window separately (for example 5 hours / week / month for Volcengine, monthly credits and an optional 7-day window for Baidu).
- Missing or renamed fields degrade to `link`, never to zero.
- `docs/DETAIL.md` updated with the change.

## Known platform notes

- **Volcengine Ark Coding Plan**: quota windows are 5 hours, week and month. Whether an official OpenAPI exposes them is unconfirmed.
- **Baidu Qianfan Token Plan**: monthly credits; the product page states the previous three-tier rate limits were removed and the 7-day cap is temporarily lifted, so a window may disappear from the response. The plan uses a dedicated API key, isolated from pay-as-you-go billing.
- **DeepSeek**: only wallet balances are available through the host account service; no usage numbers are exposed.