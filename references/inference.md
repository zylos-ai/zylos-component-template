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
[COMPONENT-SPEC 2.3](../COMPONENT-SPEC.md#23-key-principles).

- **On the host** this is `~/zylos/sock/dashboard.sock`, and the header
  `X-Zylos-Component: <component-name>` names the caller. Discovery and
  inference calls are checked against the connecting process: Core accepts them only from
  the component's own PM2 service, running as a single Node.js process in
  fork mode, on a connection that process opened itself. A CLI script, a
  child process or a command the agent runs gets 403
  `COMPONENT_PEER_MISMATCH`; have such code ask the service to make the
  call. See Core's
  [Unix socket peer checks](https://github.com/zylos-ai/zylos-core/blob/main/skills/dashboard/docs/api.md#unix-socket-peer-checks-for-full-access)
  for the conditions and remedies.
- **In the sandbox** `ZYLOS_DIR` is `/zylos`, and
  `/zylos/sock/dashboard.sock` goes through Core's gateway, which identifies
  the component itself and drops the header.

The same code works in both places:

```js
// dashboard-client.js
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const COMPONENT = 'my-component'; // replace with the component name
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
      res.on('error', reject);
      res.on('close', () => { if (!res.complete) reject(new Error('Dashboard response interrupted')); });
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

`POST /api/capabilities/v1/infer` with a JSON body of at most 8 MiB.

| Field | Notes |
|---|---|
| `provider`, `model` | Required, from discovery |
| `effort` | Required when the model lists efforts; rejected when it lists none |
| `system` | Optional string |
| `messages` | Optional array of `{role, content}`; `content` is a string or blocks: `{"type":"text","text":"…"}` or `{"type":"image_base64","media_type":"image/jpeg"\|"image/png","data":"<base64>"}` |
| `max_tokens` | Optional positive integer; `core` models ignore it |
| `response_format` | `"text"` (default) or `"json"`. For JSON, also ask for a JSON object in the prompt |
| `timeout_ms` | 1–60000, default 15000. Covers the model call itself |

For `core` models, use only the roles `user` and `assistant`, put images
only in `user` messages, and send a non-empty `system` or at least some
message content; anything else returns 400 `invalid_request`. External
providers may have their own limits and report them the same way.

Runtime CLIs take several seconds to start, so use `timeout_ms` of at least
30000 for `core` models. Before the call, Core may spend up to 5 seconds
reading provider metadata; set the client timeout to `timeout_ms` plus a
margin (for example, 10 seconds).

```js
import { dashboard } from './dashboard-client.js';

// provider and model come from the owner's choice, checked against discovery.
const request = {
  provider: 'core',
  model: 'claude/sonnet',
  effort: 'low',
  system: 'Reply with a JSON object {"summary": string}.',
  messages: [{ role: 'user', content: 'Summarize this ticket: ...' }],
  response_format: 'json',
  timeout_ms: 30_000,
};
// dashboard() rejects when the socket is missing, the connection breaks or the
// client timeout passes; in a service, catch that and retry later with backoff.
const { status, retryAfter, data } = await dashboard('POST', '/api/capabilities/v1/infer', request,
  (request.timeout_ms ?? 15_000) + 10_000);
if (status === 200) console.log(data.json.summary);
else console.error('[my-component] inference failed', status, data?.error?.code ?? data?.code, retryAfter);
```

A success is HTTP 200:

```json
{"ok": true, "text": "{\"summary\":\"...\"}", "json": {"summary": "..."}, "backend": "sonnet", "latency_ms": 5400, "usage": {"input_tokens": 120, "output_tokens": 18}}
```

`backend` is the model that answered: the runtime's own model ID for `core`,
or the provider's upstream model. `json` is present only when the request
asked for `"json"`.

## Errors and retries

Responses come from three places, in three shapes. Read the code from
`data.error.code`, or from `data.code` for the sandbox gateway's own
refusals.

**Access refusals** come from the access checks, not the inference route.
`SANDBOX_POLICY_CHANGED` is checked again after the route answers, so the
model may already have run. Do not retry them; report the cause.

| HTTP | Shape | Code | Meaning |
|---|---|---|---|
| 403 | Host: `{ok:false,error:{code,message}}`; sandbox: `{code}` | `API_NOT_REGISTERED` | `infer.use` is not granted. Tell the owner which grant is missing |
| 403 | `{code}` | `SANDBOX_POLICY_CHANGED` | Sandbox gateway: the owner withdrew the grant while the request was running |
| 403 | `{code}` | `SANDBOX_SUSPENDED`, `SANDBOX_RUN_UNVERIFIED` | Sandbox gateway: the run is suspended or stopping (see [sandbox.md](./sandbox.md#c4-inside-the-sandbox)) |
| 403 | `{ok:false,error:{code,message}}` | `COMPONENT_PEER_MISMATCH` | Host: the call did not come from the component's service process (see [Where to call](#where-to-call)) |
| 403 | `{ok:false,error:{code,message}}` | `COMPONENT_IDENTITY_REQUIRED`, `COMPONENT_IDENTITY_INVALID` | Host: missing or wrong `X-Zylos-Component` |
| 403 | `{ok:false,error:{code,message}}` | `API_NOT_ALLOWED` | Host: the grant was withdrawn while the request was being admitted |
| 403 | `{ok:false,error:{code,message}}` | `INVALID_SANDBOX_PROFILE` | Host: the component's saved profile cannot be read or is invalid |
| 413 | `{code}` | `REQUEST_BODY_TOO_LARGE` | Sandbox gateway: body over 8 MiB |

The sandbox gateway can also return 429 `{code:"SANDBOX_OPERATION_LIMIT"}`
(too many Dashboard calls from this component at once; the default limit is
8) and 502 `{code:"DASHBOARD_RPC_UNAVAILABLE"}`. Retry these later, with
backoff.

**Inference errors** use
`{"ok":false,"error":{"code":"…","message":"…","recoverable":…}}`. Retry
only when `recoverable` is true, with backoff and a small limit; never retry
in a tight loop.

| HTTP | Code | What to do |
|---|---|---|
| 400 | `invalid_request` | Fix the request: missing provider or model, an `effort` that does not match the model, an image for a non-vision model, a role or block the model cannot take, a `profile` field |
| 403 | `insufficient_scope` | The caller lacks `infer.use`; as for access refusals |
| 404 | `model_not_found` | The provider or model no longer exists. Discover again and ask the owner to choose |
| 413 | `input_too_long` | Shorten the input |
| 415 | `unsupported_format` | The model cannot read this input; do not retry |
| 429 | `rate_limited` | Wait, then retry (see below) |
| 429 | `quota_exceeded` | The provider's vendor quota is used up. Not recoverable: call again only after the quota resets or the owner changes the configuration |
| 502 | `provider_auth_failed` | The runtime is signed out or the provider's credentials are rejected; tell the owner |
| 502 | `provider_unreachable`, `provider_error`, `output_not_json` | Retry later; for `output_not_json`, make the prompt ask for JSON more clearly |
| 503 | `provider_not_configured` | The selected runtime or provider is not usable; choose another model |
| 504 | `provider_timeout` | Raise `timeout_ms` or retry later |

**`rate_limited`** comes from the component's quota, the instance-wide limit
on concurrent runtime calls, or the provider's vendor. When Core produces
it, `Retry-After` is a number of seconds (1 when no better value is known).
A provider's own non-empty `Retry-After` is passed through unchanged and may
not be a number of seconds. Parse it as seconds when you can, and otherwise
use your own backoff. The sandbox gateway keeps the header. Core's counters
are in memory and reset when Dashboard restarts.
