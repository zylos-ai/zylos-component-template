# Calling Inference

A component can make one-shot model calls through Core instead of holding its
own model credentials. Core offers its built-in provider `core`, which runs
the instance's runtime CLIs (Claude Code, Codex, Antigravity) on the owner's
account, and any installed inference providers
([COMPONENT-SPEC 3.3](../COMPONENT-SPEC.md#33-inference-provider-protocol-v1)).
The caller picks a provider and one of its models.

This page describes the API of **Core 1.3.0-beta.1 and later**. Core 1.2.2
used a `profile` field instead; newer Core rejects requests that contain
`profile` with 400. Source of truth: Core
[`skills/dashboard/docs/api.md`, "Inference capability (v1)"](https://github.com/zylos-ai/zylos-core/blob/main/skills/dashboard/docs/api.md#inference-capability-v1).

## Request access in SKILL.md

```yaml
sandbox:
  dashboard_api:
    - action: infer.use
      quota: { rpm: 60, concurrency: 2 }   # optional
```

- **On the host**, `infer.use` is granted automatically when SKILL.md
  requests it. **In the [sandbox](./sandbox.md)**, it is shown to the owner
  as a request and works only after the owner grants it.
- Without an approved quota, Core allows 30 requests per rolling minute and 2
  concurrent requests per component. `quota` only asks for more: RPM 1–600,
  concurrency 1–8, both integers; Core ignores an invalid request. The owner
  approves it with
  `zylos component access <name> grant infer.use --rpm 60 --concurrency 2`
  and sees the effective and requested values with
  `zylos component access <name> show`. Ask only for what the component
  needs, and keep working on the default quota.

## Where to call

Call the Dashboard API over its Unix socket at
`$ZYLOS_DIR/sock/dashboard.sock`, with `ZYLOS_DIR` resolved as in
[COMPONENT-SPEC 2.3](../COMPONENT-SPEC.md#23-key-principles). On the host
this is `~/zylos/sock/dashboard.sock`, and the header
`X-Zylos-Component: <component-name>` names the caller. In the sandbox
`ZYLOS_DIR` is `/zylos`, and `/zylos/sock/dashboard.sock` goes through
Core's gateway, which identifies the component itself and drops the header.
The same code therefore works in both places.

```js
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const COMPONENT = 'my-component';
const ZYLOS_DIR = process.env.ZYLOS_DIR || path.join(os.homedir(), 'zylos');
const SOCKET = path.join(ZYLOS_DIR, 'sock', 'dashboard.sock');

export function dashboard(method, pathname, body, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      socketPath: SOCKET, method, path: pathname, timeout: timeoutMs,
      headers: {
        'X-Zylos-Component': COMPONENT,
        ...(payload && { 'Content-Type': 'application/json', 'Content-Length': payload.length }),
      },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
        resolve({ status: res.statusCode, retryAfter: res.headers['retry-after'], data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Dashboard request timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}
```

## Choose a provider and model

`GET /api/capabilities/v1` returns `infer` for a caller holding `infer.use`
(and `stt`/`tts` entries only with their own grants).

```json
{
  "infer": {
    "available": true,
    "providers": [
      {
        "id": "core", "available": true,
        "runtimes": [
          {"id": "claude", "default": true, "available": true},
          {"id": "codex", "available": false, "reason": "not_signed_in"}
        ],
        "models": [
          {"id": "claude/sonnet", "runtime": "claude", "vision": true, "efforts": ["low", "medium", "high", "xhigh", "max"]}
        ]
      },
      {
        "id": "model-provider", "available": true,
        "models": [{"id": "fast-vision", "vision": true, "efforts": []}]
      }
    ]
  }
}
```

- `core` comes first, then installed providers in registration order. A
  provider is `available` when it has at least one selectable model;
  otherwise it has a `reason` (`no_runtime_available`, `no_models`,
  `provider_unreachable`). When nothing is available, `infer.available` is
  false with a `reason` such as `provider_not_configured`.
- Core's models exclude runtimes that are unavailable or signed out. Their
  IDs have the form `<runtime>/<model ID>`. Treat every model ID as an opaque
  string: external providers choose their own IDs, which may also contain
  `/`.
- Use a model with `vision: true` for images. When `efforts` is non-empty,
  send one of its values as `effort`; when it is empty, omit `effort`.
- Do not hardcode provider or model IDs. They differ between instances and
  change when the owner installs, signs out or reconfigures something. Let
  the owner choose (for example, `provider` and `model` in the component's
  `config.json`) and check the choice against discovery. Calls to `core` use
  the owner's runtime account and count toward **Other** in Dashboard usage,
  so do not default to it silently when the owner has another provider.
- Discovery is cached for up to 60 seconds, and credentials can expire
  between discovery and the call; handle the errors below instead of
  assuming the list is current.

## Make a call

`POST /api/capabilities/v1/infer` with a JSON body up to 8 MiB:

```json
{
  "provider": "core",
  "model": "claude/sonnet",
  "effort": "low",
  "system": "Reply in one sentence.",
  "messages": [{"role": "user", "content": "Summarize this ticket: ..."}],
  "response_format": "json",
  "timeout_ms": 30000
}
```

| Field | Notes |
|---|---|
| `provider`, `model` | Required, from discovery |
| `effort` | Required when the model lists efforts; rejected when it lists none |
| `system` | Optional string |
| `messages` | Optional array of `{role, content}`; `content` is a string or blocks: `{"type":"text","text":"…"}` or `{"type":"image_base64","media_type":"image/jpeg"\|"image/png","data":"<base64>"}` |
| `max_tokens` | Optional positive integer; `core` models ignore it |
| `response_format` | `"text"` (default) or `"json"`. For JSON, also ask for a JSON object in the prompt |
| `timeout_ms` | 1–60000, default 15000. Covers the model call itself |

Runtime CLIs take several seconds to start, so use `timeout_ms` of at least
30000 for `core` models. Before the call, Core may spend up to 5 seconds
reading provider metadata; set the client timeout to `timeout_ms` plus a
margin (for example, 10 seconds).

```js
const { status, retryAfter, data } = await dashboard('POST', '/api/capabilities/v1/infer', request,
  request.timeout_ms + 10_000);
```

A success is HTTP 200:

```json
{"ok": true, "text": "{\"summary\":\"...\"}", "json": {"summary": "..."}, "backend": "sonnet", "latency_ms": 5400, "usage": {"input_tokens": 120, "output_tokens": 18}}
```

`backend` is the model that answered: the runtime's own model ID for `core`,
or the provider's upstream model. `json` is present only when
the request asked for `"json"`.

## Errors and retries

Failures use `{"ok":false,"error":{"code":"…","message":"…","recoverable":…}}`.
Retry only recoverable errors, with backoff and a small limit. Never retry in
a tight loop.

| HTTP | Code | What to do |
|---|---|---|
| 400 | `invalid_request` | Fix the request: missing provider or model, an `effort` that does not match the model, an image for a non-vision model, a `profile` field |
| 403 | `API_NOT_ALLOWED` (host socket), `SANDBOX_PERMISSION_DENIED` (sandbox), `insufficient_scope` | `infer.use` is not granted. Report the missing grant to the owner; do not retry |
| 404 | `model_not_found` | The provider or model no longer exists. Discover again and ask the owner to choose |
| 413 | `input_too_long` | Shorten the input |
| 429 | `rate_limited` | Wait for `Retry-After` seconds, then retry. Comes from the component's quota, the instance-wide limit on concurrent runtime calls, or the provider's vendor |
| 429 | `quota_exceeded` | The provider's vendor quota is used up; do not retry soon |
| 502 | `provider_auth_failed` | The runtime is signed out or the provider's credentials are rejected; tell the owner |
| 502 | `provider_unreachable`, `provider_error`, `output_not_json` | Retry later; for `output_not_json`, make the prompt ask for JSON more clearly |
| 503 | `provider_not_configured` | The selected runtime or provider is not usable; choose another model |
| 504 | `provider_timeout` | Raise `timeout_ms` or retry later |

Core's counters are in memory and reset when Dashboard restarts.
