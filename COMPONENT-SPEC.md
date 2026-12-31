# Zylos Component Development Specification

> **Note**: This is the full reference specification. For daily development, see [CLAUDE.md](./CLAUDE.md).
> This file is deleted when creating a new component.

**Version**: 1.0.0
**Date**: 2026-02-04
**Status**: Released

This document defines the development specification for Zylos components, based on v2 hooks mode.

---

## 1. Component Types

| Type | Description | Examples |
|------|-------------|----------|
| **communication** | Communication channels for external platforms | telegram, lark, discord |
| **capability** | Capability components extending Agent functionality | browser, knowledge-base |
| **provider** | Local services implementing Core capability protocols | speech-to-text, text-to-speech |
| **utility** | Utility components for helper functions | custom tools |

---

## 2. Directory Structure

### 2.1 Skills Directory (Code)

```
~/zylos/.claude/skills/<component>/
├── SKILL.md              # Component metadata (required)
├── README.md             # Documentation (required)
├── CHANGELOG.md          # Change log (required)
├── LICENSE               # Open source license
├── .gitignore            # Git ignore rules
├── .gitattributes        # export-ignore for tests (keeps them out of the install archive)
├── package.json          # Dependencies
├── ecosystem.config.cjs  # PM2 config (if service, CommonJS required by PM2)
├── docs/                 # Development and design documents, not agent-facing runtime context
│   └── DESIGN.md         # Architecture/design notes for maintainers and reviews
├── scripts/
│   ├── send.js           # C4 send interface (communication only)
│   └── session-group.js  # Endpoint → session group lookup (communication only)
├── hooks/                # Lifecycle hooks
│   ├── post-install.js   # Post-install hook
│   ├── pre-upgrade.js    # Pre-upgrade hook
│   ├── post-upgrade.js   # Post-upgrade hook
│   └── rollback.js       # Optional rollback hook
├── src/                  # Source code
│   ├── index.js          # Main entry point
│   └── lib/              # Module directory
│       ├── config.js     # Config loader
│       ├── c4.js         # C4 receive arguments and option gating
│       ├── format.js     # Inbound message assembly (communication only)
│       └── session-group.js  # Session-group mapping (communication only)
└── test/                 # Tests, helpers, fixtures (development-only, never installed)
```

### 2.2 Data Directory

```
~/zylos/components/<component>/
├── config.json           # Runtime configuration
├── media/                # Media files (if needed)
└── logs/                 # Log directory
```

### 2.3 Key Principles

1. **Code in Skills**: `~/zylos/.claude/skills/<component>/`
2. **Data in Data**: `~/zylos/components/<component>/`
3. **Secrets in config.json**: `~/zylos/components/<component>/config.json` (mark `sensitive: true` in SKILL.md)
4. **Code can be overwritten on upgrade, data is preserved**
5. **Tests never ship**: zylos installs from the GitHub source archive, and `.gitattributes` `export-ignore` keeps `test/` (and any `__tests__/`, `*.test.js`) out of it, so fake tokens and mock binaries in fixtures never reach users' security scanners. Runtime code must not read anything under `test/`
6. **Paths from `ZYLOS_DIR`**: resolve `~/zylos` as `process.env.ZYLOS_DIR` with a `~/zylos` fallback, never from `HOME` alone. In the component sandbox the code is mounted read-only at `/zylos/component`, the data directory read-write at `/zylos/data` (both also under their usual names below `/zylos`), and nothing else from the host; see [references/sandbox.md](./references/sandbox.md)
7. **Tool state in Data**: when the component runs a CLI or SDK that keeps its own config, logins or other state it must not lose, point that state at a subdirectory of the component's data directory, `path.join(ZYLOS_DIR, 'components', '<component>', '<tool>')` (resolve `ZYLOS_DIR` as in principle 6), usually through the tool's config-directory environment variable or flag. Use the same helper in the service, in every lifecycle hook that runs the tool, and in the `bin` entry that wraps it. Do not rely on the tool's default location under `HOME`: components that run as the same host user may write to the same default directory, so one can overwrite or delete another's state; for the same reason, never use a tool mode that replaces entries the component does not own. The same path works in Sandbox mode, where it is the component's data directory (`/zylos/data/<tool>`): it survives restarts and upgrades and is removed only when uninstall also removes the data directory

---

## 3. SKILL.md Specification (v2)

SKILL.md uses YAML frontmatter to define component metadata:

```yaml
---
name: <component-name>
version: x.y.z
description: Component description
type: communication | capability | utility | provider

engines:
  zylos: ">=x.y.z"                      # Optional: minimum Zylos Core version (top level)

lifecycle:
  npm: true                              # Whether npm install needed
  service:
    type: pm2                            # Service manager
    name: zylos-<component>              # PM2 service name
    entry: src/index.js                  # Entry file
  data_dir: ~/zylos/components/<component>
  hooks:
    configure: hooks/configure.js
    post-install: hooks/post-install.js
    pre-upgrade: hooks/pre-upgrade.js
    post-upgrade: hooks/post-upgrade.js
    rollback: hooks/rollback.js
  preserve:                              # Files preserved during upgrade
    - config.json
    - data/

upgrade:
  repo: zylos-ai/zylos-<component>
  branch: main

config:
  required:
    - name: API_KEY
      description: API key
      sensitive: true

dependencies: []                          # Dependencies on other installable components

http_routes:                              # Optional: browser-facing HTTP routes managed by Zylos Caddy
  - path: /<component>/*
    type: reverse_proxy
    target: localhost:3000
    strip_prefix: /<component>

sandbox:                                  # Optional: access requested for the component sandbox; see references/sandbox.md
  env: [<COMPONENT>_API_BASE]             # .env variables passed in
  domains: [api.example.com]              # outbound hosts
  dashboard_api:                          # Dashboard API actions
    - action: groups.read
      scope: own_channel
  public_web:
    routes: [/<component>]                # inbound paths forwarded to the component
  persistent_home: true                   # keep HOME across runs (only for state that can be kept only in HOME)
  # system_packages: { apt: [chromium] }  # system software it needs; keeps the component on the host
---

# Component Name

Component documentation...
```

### 3.1 Field Description

| Field | Required | Description |
|-------|----------|-------------|
| name | Yes | Component name |
| version | Yes | Version number (semver) |
| description | Yes | Short description |
| type | Yes | Component type |
| engines.zylos | No | Minimum Zylos Core version, as a quoted `">=x.y.z"` (see 3.1.1) |
| lifecycle.npm | No | Whether npm install needed, default true |
| lifecycle.service.type | No | Service manager (pm2) |
| lifecycle.service.name | No | PM2 service name |
| lifecycle.service.entry | No | Entry file path |
| lifecycle.data_dir | No | Data directory path |
| lifecycle.hooks | No | Lifecycle hooks. `configure` is the non-interactive config storage hook |
| lifecycle.preserve | No | Files to preserve during upgrade |
| upgrade.repo | Yes | GitHub repository (org/repo) |
| upgrade.branch | No | Tracking branch, default main |
| config.required | No | Required config items (collected on install) |
| config.optional | No | Optional config items (with defaults) |
| next-steps | No | Top-level string: what the installer (agent or person) should do after `zylos add`, for example asking the user for a token. `zylos add --json` passes it to the agent as `skill.nextSteps`. Not under `lifecycle`, which holds only what zylos runs itself. |
| dependencies | No | Dependencies on other components |
| http_routes | No | Browser-facing HTTP routes managed by Zylos Caddy |
| bin | No | Commands the agent runs, as `name: relative/script/path`. Names match `^[a-z0-9][a-z0-9._-]*$` and are not `pm2`, `tmux`, `git`, `npm`, `node`, `ps`, `zylos` or `bwrap`. Document them by name only; Core runs them for the agent in the component's current mode (see [references/sandbox.md](./references/sandbox.md#agent-commands-exec-and-the-shared-directory)) |
| provides | No | Local provider protocol declaration, required for speech and inference providers (see 3.2 and 3.3) |
| sandbox | No | Access the component requests for the component sandbox: `env`, `domains`, `dashboard_api` and `public_web.routes`. A request, not a grant: the owner approves each item. `persistent_home: true` keeps the sandbox `HOME` across runs; it is not a permission item. For an eligible service component, the section (even empty) makes Sandbox mode the default for new installs. Separately, `system_packages` declares system software the component needs and keeps it on the host. Fields and rules: [references/sandbox.md](./references/sandbox.md#declaring-what-the-component-needs) |

#### 3.1.1 Minimum Core version (`engines.zylos`)

Declare the oldest Zylos Core the component works with at the top level of
the frontmatter, not under `c4:` or `lifecycle:`:

```yaml
engines:
  zylos: ">=x.y.z"
```

Declare it only when the component cannot work on an older Core, and keep a
component working on older Core where you can, so owners can upgrade it
without upgrading Core first. Core releases from before this check ignore the
field, so it cannot make their owners upgrade Core; only releases that
implement the check act on it.

- The only accepted form is `>=` followed by a full SemVer version
  `X.Y.Z`, optionally with a prerelease or build suffix; a space after `>=`
  is allowed. Quote the value: an unquoted value starting with `>` is YAML
  block syntax and the frontmatter fails to parse. It means "this version or
  later". Versions compare by SemVer precedence, so Core `X.Y.Z-beta.1` is
  older than `>=X.Y.Z`; to support a prerelease Core, declare
  `>=X.Y.Z-beta.1`.
- Core releases that implement the check run it on `zylos add`
  and on every upgrade, after downloading the package and before any of its
  code, hooks or dependency installs run, on the host and in the sandbox
  alike.
  A Core older than the declared version refuses with
  `CORE_VERSION_TOO_OLD` and leaves the installed version untouched; the
  owner runs `zylos upgrade --self` first. Moving an installed component
  into the sandbox does not check it again.
- Anything else under `engines.zylos` (`^`, `~` or `>` ranges, a bare
  version, a version without its patch number such as `>=2.0`, a `v` prefix,
  a number, `null`) is refused with `INVALID_ENGINES_ZYLOS`, and so is an
  `engines` that is not a mapping. Other keys under `engines`, such as
  `node`, are ignored.
- If Core cannot read its own version, or the version it reads is not valid
  SemVer, a component with a valid `engines.zylos` is refused with
  `CORE_VERSION_UNREADABLE` rather than skip the check.
- There is no check when `engines` is absent, or when it is a mapping without
  `zylos`. Frontmatter that fails to parse skips this check and is reported
  by the install or upgrade itself.
- Older Core ignores the field. Do not check the
  Core version from a hook instead: hooks cannot run `zylos` in the sandbox
  (see [5.1](#51-file-format)).

### 3.2 Speech Provider Protocol v1

A speech provider declares its local HTTP service in SKILL.md.

```yaml
type: provider
provides:
  protocol: 1
  target: localhost:3110
  capabilities: [stt, tts]
```

`type: provider` classifies the component. Core recognises providers by
`provides`. Protocol 1 accepts a non-empty list of distinct capabilities
(`stt`, `tts`, and `infer` as described in 3.3) and a target of `localhost:<port>` or `127.0.0.1:<port>`,
with a port from 1 to 65535. Core validates this declaration on install and
upgrade. A component with `provides` always runs on the host: a default
install puts it there even if it has a `sandbox:` section, and Core rejects
it through `zylos add --sandbox`, sandboxed upgrades and
`zylos sandbox enable`. The requirement to run unchanged under the
[component sandbox](./references/sandbox.md) excludes providers. Older Core versions ignore
`provides` and install the component normally.

The service listens on the declared loopback address. Use the existing
configuration and lifecycle hooks to collect vendor credentials and manage
the service. Provider registration follows installation, upgrade and
uninstallation. Core selects the default separately for each capability.

| Endpoint | Required | Contract |
|---|---|---|
| GET /v1/info | Always | Runtime metadata |
| POST /v1/stt/transcribe | If `stt` declared | Batch transcription |
| WS /v1/stt/stream | If `stt.stream` is true | Native streaming transcription |
| POST /v1/tts/synthesize | If `tts` declared | Batch synthesis and native streaming when `tts.stream_output` is true |

The info response specifies the capabilities that the component declares.

```json
{
  "protocol": 1,
  "stt": {
    "batch": true,
    "stream": false,
    "interim": false,
    "endpointing": "client",
    "input_formats": ["audio/wav", "audio/ogg", "audio/webm", "audio/mp4", "audio/mpeg"],
    "stream_input": {"encoding": "pcm_s16le", "rates": [16000]},
    "languages": ["zh", "en"],
    "max_seconds": 30,
    "timestamps": "unknown"
  },
  "tts": {
    "batch": true,
    "stream_output": false,
    "output_formats": ["wav", "mp3"],
    "voices": [{"id": "default", "languages": ["zh"]}],
    "max_chars": 500,
    "instructions": false
  }
}
```

Batch support is mandatory for each declared capability. Features may be
`true`, `false` or `"unknown"`. A missing feature means `"unknown"`.
Empty language lists mean unknown languages. Core reads info on demand and
caches it for 60 seconds. Every STT provider accepts batch WAV (16-bit PCM),
OGG (Opus), WebM (Opus), MP4 and MPEG. Every TTS provider outputs WAV.

#### Batch

- STT receives the audio as the HTTP request body with its MIME type in
  `Content-Type`. Optional query parameters are `language`, `model`,
  `timestamps` and JSON `provider_options`. Return JSON with `text`
  and optional `language`, `duration_ms`, `segments` and `warnings`.
- TTS receives JSON with `text` (up to 4096 characters), optional `voice`,
  `language`, `format` (default `wav`), `speed`, `instructions`,
  `stream` and `provider_options`. Batch returns the requested audio file.
  Core sends `stream:true` only for native streaming providers.
- Core forwards the selected component's `provider_options` object without
  the outer component-name key. If no entry exists for the selected component,
  Core omits the field. The provider receives it in the query for STT batch,
  the JSON body for TTS, or the STT stream start event.
- Core omits caller authorization headers and cookies. Unsupported standard
  parameters produce an `unsupported_option` warning with the field name.
  STT returns `warnings[]` containing objects with `code`, optional `field`
  and optional `message`. TTS batch returns `X-Zylos-Warnings` containing
  an ASCII-only JSON array of objects with `code` and optional `field`.
  Escape non-ASCII characters as Unicode escapes and omit the header when
  there are no warnings. Core merges provider and Core warnings, discarding
  exact duplicates.

#### Native STT streaming

Text WebSocket frames contain JSON events with the following fields. Binary
frames carry mono 16 kHz signed 16-bit little-endian PCM (at most 64 KB per
frame).

| Direction | Event | Fields |
|---|---|---|
| Core to provider | start | format `{encoding:"pcm_s16le", rate:16000, channels:1}`, language?, interim?, endpointing?, provider_options? |
| Core to provider | commit | End current segment |
| Core to provider | end | Finalise remaining audio |
| Provider to Core | ready | session, effective {native, interim, endpointing}, warnings[] |
| Provider to Core | partial | seg, text |
| Provider to Core | final | seg, text, start_ms?, end_ms? |
| Provider to Core | error | code, message, recoverable |
| Provider to Core | done | text |

Segment numbers start at zero and increase. Each partial replaces the whole
text for its segment. Each segment has exactly one immutable final, and
finals arrive in segment order. The complete transcript concatenates the final
texts. Client endpointing segments only on commit. With auto endpointing the
provider may also segment on pauses if supported. Resample internally when
the upstream service requires another sample rate.

#### Native TTS streaming

Return server-sent events using the following event types.

| Event | Fields |
|---|---|
| start | format `{encoding:"pcm_s16le", rate, channels}`, warnings[] |
| audio | seg, data (base64 PCM) |
| segment_end | seg, text |
| error | code, message, recoverable |
| done | — |

Core supplies streaming emulation for batch-only providers. It buffers STT
segments as WAV and transcribes each, or splits synthesis into sentences and
streams PCM from their WAV results. Providers must implement batch even if
they support native streaming.

#### Errors

HTTP errors use `{"error":{"code":"invalid_request","message":"…","recoverable":false}}`.
Use these provider error codes where applicable.

| Code | HTTP | Recoverable |
|---|---|---|
| invalid_request | 400 | false |
| unsupported_format | 415 | false |
| input_too_long | 413 | false |
| rate_limited | 429 | true |
| quota_exceeded | 429 | false |
| provider_auth_failed | 502 | false |
| provider_error | 502 | true |

Core handles provider selection, unreachable services, batch timeouts (120
seconds), consumer authorization, and the streaming lifecycle. See the
[Core speech capability contract](https://github.com/zylos-ai/zylos-core/issues/2155).

### 3.3 Inference Provider Protocol v1

An inference provider serves one-shot model calls to other components and
Dashboard API callers through Core. It uses the same `provides` declaration
as a speech provider, with the `infer` capability. A component may combine
`infer` with `stt` and `tts`.

```yaml
type: provider
provides:
  protocol: 1
  target: localhost:3120
  capabilities: [infer]
```

The declaration, the loopback target, host-only installation and
registration follow 3.2. Core 1.2.2 is the first version that accepts
`infer`; earlier versions that validate `provides` reject it on install and
upgrade. The provider ID is the component name. There is no default
inference provider: callers choose a provider and a model.

This section describes Core 1.3.0 and later. The wire protocol between
Core and the provider (`/v1/info` and `POST /v1/infer`) is the same on Core
1.2.2; the differences there are what callers see (see
[On Core 1.2.2](#on-core-122) below).

| Endpoint | Required | Contract |
|---|---|---|
| GET /v1/info | Always | Runtime metadata, including the provider's models |
| POST /v1/infer | Always | One-shot inference |

#### Info

```json
{
  "protocol": 1,
  "infer": {
    "batch": true,
    "profiles": [
      {"name": "fast", "vision": false},
      {"name": "vision", "vision": true}
    ]
  }
}
```

`infer.batch` must be `true`. `infer.profiles` is an array of the models the
provider offers. Each entry has a string `name` that is not empty or only
whitespace, and a boolean `vision` that states whether the model accepts
images. Names must be unique within the provider, compared exactly as
written. Core ignores other profile fields and never changes the name:
callers see it as the model ID and Core sends it back as `profile`. Treat it
as the provider's own opaque identifier; it may contain `/`.

Core checks the whole info response against every capability the component
declares. A combined speech and inference provider therefore also needs
valid `stt`/`tts` entries as in 3.2, or Core cannot read any of its
capabilities. Core reads info with a 5-second timeout and caches successful
reads for 60 seconds, so a changed model list appears within a minute.

Callers see the provider in discovery after Core's built-in provider `core`,
in registration order, as `{id, available, reason?, models?}`. Each model is
`{id: <name>, vision, efforts: []}`. An empty `profiles` list makes the
provider unavailable with reason `no_models` (with `models: []`). Info that
is unreachable or fails the checks makes it unavailable with reason
`provider_unreachable`, and `models` is left out.
Core reserves the ID `core` and ignores an external provider with that name.

#### Request

Core validates the caller's request, resolves the model and sends
`POST /v1/infer` with a JSON body.

| Field | Presence | Meaning |
|---|---|---|
| `profile` | Always | The selected model: one of the provider's profile names |
| `timeout_ms` | Always | The caller's timeout (1–60000, default 15000) |
| `deadline_ms` | Always | Absolute Unix time in milliseconds by which Core needs the answer |
| `system` | When the caller sent it | System prompt string |
| `messages` | When the caller sent it | Array of `{role, content}`; `role` is a non-empty string and `content` is a string or an array of blocks |
| `max_tokens` | When the caller sent it | Positive safe integer output limit |
| `response_format` | When the caller sent it | `"text"` or `"json"` |

A text block is `{"type":"text","text":"…"}`. An image block is
`{"type":"image_base64","media_type":"image/jpeg"|"image/png","data":"<base64>"}`.
Core sends images only to profiles with `vision: true` and rejects other
image requests itself. Core does not forward caller credentials, the
caller's `provider`, `model` or `effort` (external models list no efforts),
or fields it does not know. Core passes roles through unchanged; reject
roles or block combinations the upstream model cannot take with
`invalid_request`. The caller's request body is limited to 8 MiB; the body
Core forwards is re-serialized with `profile` and `deadline_ms` added.

Stop the upstream call by `deadline_ms`. Core abandons the request at the
deadline and returns `provider_timeout` to the caller, even if the provider
answers later.

#### Response

```json
{"ok": true, "text": "Summary", "backend": "vendor-model-2", "usage": {"input_tokens": 8, "output_tokens": 1}}
```

The success body needs `ok: true`, a string `text`, a string `backend` (the
upstream model that answered) and `usage` whose `input_tokens` and
`output_tokens` are non-negative safe integers. Core treats any other
success body as `provider_error`, drops extra fields and adds its own
`latency_ms`. When the request has `response_format: "json"`, Core runs
`JSON.parse` on `text` and returns `output_not_json` to the caller if that
fails. Return a JSON object as the `text` string, using the vendor's JSON
mode when it has one.

#### Errors

Errors use the envelope from 3.2,
`{"error":{"code":"…","message":"…","recoverable":false}}`. Core accepts a
provider error only if `code` is in the table below, `message` is a string,
`recoverable` is a boolean, and the HTTP status matches the code. Anything
else reaches the caller as `provider_error`. Core reports its own
`recoverable` value from the table to the caller.

| Code | HTTP | Recoverable | Use for |
|---|---|---|---|
| invalid_request | 400 | false | A request the provider cannot accept |
| unsupported_format | 415 | false | An input type the model cannot read |
| input_too_long | 413 | false | Input over the model's context |
| profile_not_found | 404 | false | A profile that no longer exists (callers see `model_not_found`) |
| rate_limited | 429 | true | Vendor rate limit. Send `Retry-After` in seconds; Core passes a non-empty value to the caller unchanged |
| quota_exceeded | 429 | false | Vendor quota exhausted |
| provider_auth_failed | 502 | false | Vendor credentials missing or rejected |
| provider_unreachable | 502 | true | Vendor service unreachable |
| provider_error | 502 | true | Any other vendor failure |
| output_not_json | 502 | true | The vendor did not return JSON when asked |
| provider_not_configured | 503 | false | The provider has no usable configuration |
| provider_timeout | 504 | true | The vendor did not answer by the deadline |

Core handles caller authorization, per-caller quotas, request validation and
the deadline. The provider does not need to authenticate callers, but it must
listen only on its declared loopback address.

#### On Core 1.2.2

The provider side is unchanged; callers see the following differences:

- Discovery returns a flat `infer.profiles` list instead of providers and
  models. Callers select an external provider's profile by name alone with
  `profile` (the built-in `runtime` profile also needs `model`).
- A provider whose info cannot be read is left out of the list.
- A profile name that the built-in `runtime` profile or an
  earlier-registered provider already uses is listed as unavailable
  (`name_conflict`). Choose distinctive names if the provider supports 1.2.2.
- Callers receive the provider's `profile_not_found` unchanged instead of
  `model_not_found`.

Components call inference as described in
[references/inference.md](./references/inference.md). See Core's
[Inference capability (v1)](https://github.com/zylos-ai/zylos-core/blob/main/skills/dashboard/docs/api.md#inference-capability-v1)
for the caller contract.

---

## 4. HTTP Routes and Base Path Compatibility

Components that expose a browser-facing HTTP service must support both direct local access and Caddy proxy access.

### 4.1 Caddy Route Declaration

Declare routes in `SKILL.md` frontmatter:

```yaml
http_routes:
  - path: /<component>/*
    type: reverse_proxy
    target: localhost:3000
    strip_prefix: /<component>
```

When `strip_prefix` is set, Zylos core generates a Caddy route equivalent to:

```caddy
redir /<component> /<component>/ permanent
handle /<component>/* {
    uri strip_prefix /<component>
    reverse_proxy localhost:3000 {
        header_up X-Forwarded-Prefix /<component>
    }
}
```

The component receives root-internal requests such as `/`, `/login`, and `/_assets/app.js`. The external browser path remains `/<component>/...`.

### 4.2 Component Routing Rules

HTTP components must follow these rules:

1. **Root-internal routes**: serve the app at `/` internally. Do not mount route handlers under `/<component>`.
2. **No hardcoded external prefix**: application code must not hardcode `/<component>` into links, forms, assets, redirects, or APIs.
3. **Proxy-aware browser base**: use `X-Forwarded-Prefix` when present to generate browser-facing absolute paths.
4. **Relative local fallback**: when `X-Forwarded-Prefix` is absent, generate relative URLs so direct local access works without Caddy.
5. **Strict forwarded-prefix validation**: treat `X-Forwarded-Prefix` as untrusted. Accept only a clean path prefix and reject query/fragment, whitespace/control chars, backslashes, protocol-like or protocol-relative values, dot segments, percent-encoded input, and HTML metacharacters before using it in templates or redirects.
6. **Safe redirects**: validate `next` and similar redirect params against the current browser base. Reject external URLs, dot-segment escapes such as `/<component>/../admin`, and paths outside the component prefix.
7. **Browser-base-aware caching**: if cached HTML contains links, forms, scripts, or API URLs derived from the browser base, cache entries must include the browser base in the key or render those parts after cache lookup. File watchers or other invalidators must clear every browser-base variant for the same underlying resource.

### 4.3 URL Generation Pattern

Recommended behavior:

| Request context | Browser base | Link/form/action examples |
|-----------------|--------------|---------------------------|
| Direct localhost, no `X-Forwarded-Prefix` | relative | `./login`, `./_assets/app.js`, `login?next=.%2F` |
| Caddy proxy with `X-Forwarded-Prefix: /<component>` | absolute prefix | `/<component>/login`, `/<component>/_assets/app.js`, `/<component>/login?next=%2F<component>%2F` |

Normalize `X-Forwarded-Prefix` before use:

- It must start with `/`.
- It must not start with `//`.
- It must not end with `/`, except the root prefix `/`.
- It must not contain query strings, fragments, spaces, control characters, backslashes, protocols, `.` / `..` path segments, percent-encoded input, or HTML metacharacters (`"`, `'`, `` ` ``, `<`, `>`, `&`).
- Ignore invalid values and fall back to relative local URLs.

### 4.4 Test Requirements

HTTP components with `http_routes.strip_prefix` must include tests for:

- Direct access to `/` without proxy headers.
- Proxied access with `X-Forwarded-Prefix: /<component>`.
- Login/logout or other redirects preserving the correct browser base.
- Template links, form actions, assets, and API URLs generated under the correct base.
- Rejection of unsafe `X-Forwarded-Prefix` values, including protocol-relative prefixes (`//evil.test`), query/fragment injection, and HTML metacharacters.
- Rejection of unsafe `next` targets, including absolute URLs, paths outside the current prefix, and dot-segment escapes such as `/<component>/../admin`.
- Cache invalidation across all browser-base variants when rendered HTML is browser-base-specific.
- `X-Robots-Tag: noindex, nofollow` present on page responses AND error responses (see 4.5).
- `<meta name="robots" content="noindex, nofollow">` present in rendered HTML, including 404/error pages (see 4.5).
- `GET /robots.txt` returns a disallow-all policy (see 4.5).

HTTP components with cookie-authenticated writes must include tests for [§4.7](#47-cookie-authenticated-http-writes), including when `http_routes.strip_prefix` is disabled:

- A same-origin browser write succeeds behind a proxy that rewrites `Host` (e.g. `Host: localhost` with the public `Origin` and `Sec-Fetch-Site: same-origin`).
- A write with no `Sec-Fetch-Site` succeeds with an allowlisted `Origin` or a valid session-bound CSRF token, for each fallback the component supports.
- A write with a foreign, unallowlisted `Origin`, no `Sec-Fetch-Site`, and no valid CSRF token returns `403`.
- A write with any `Sec-Fetch-Site` value other than `same-origin` returns `403`, including `cross-site`, `same-site`, and `none`. An allowlisted origin or valid token, where supported, cannot override the rejection.
- A write with no `Sec-Fetch-Site`, no `Origin`, and no CSRF token returns `403`.

HTTP components with WebSocket or SSE endpoints must also include tests for (see 4.6):

- Unauthenticated stream requests are rejected (WebSocket: plain HTTP status before the upgrade completes).
- (WebSocket) A cookie-authenticated handshake from a foreign `Origin` without a valid ticket or allowlisted origin is rejected.
- (WebSocket) A handshake carrying any `Sec-Fetch-Site` value other than `same-origin` (including `same-site` from a sibling subdomain) is rejected even with a valid ticket.
- (WebSocket) A legitimate browser handshake succeeds when `Host` is rewritten by the proxy (e.g. `Host: localhost` with the public `Origin`) and no `Sec-Fetch-*` headers are sent.
- (WebSocket, if tickets are used) Expired, forged, and replayed tickets are rejected.
- (SSE) The response carries `Content-Type: text/event-stream` and `Cache-Control: no-store`, is not compressed, and emits heartbeats.
- (SSE) After the request has been fully read, the stream keeps delivering events and heartbeats (cleanup must not fire on request completion).
- Per-connection timers and listeners are released when the client really disconnects (WebSocket `close`; SSE response `close`).

### 4.5 Search Engine Isolation (noindex)

Zylos components are internal tools by default. Any browser-facing HTTP component
MUST prevent search engine indexing at the mechanism level — enforced by the
component itself, never dependent on content authors remembering to add tags.
Shared links, no-login member links, and tokened URLs are the motivating threat:
once indexed, an internal page becomes publicly searchable.

Required, all three layers:

1. **Response header**: every HTTP response carries
   `X-Robots-Tag: noindex, nofollow`, set in a global middleware alongside other
   security headers (covers HTML, JSON, assets, and error responses).
2. **HTML meta**: every HTML template — including 404 and error templates —
   includes `<meta name="robots" content="noindex, nofollow">` in `<head>`.
3. **robots.txt**: the component serves `/robots.txt`:

   ```
   User-agent: *
   Disallow: /
   ```

Notes:

- Non-HTTP surfaces (WebSocket, raw TCP relays) are out of scope; do not alter
  their behavior.
- The header layer is authoritative; meta and robots.txt are defense in depth
  (robots.txt alone does not prevent indexing of already-known URLs).
- **Exception**: a component whose explicit purpose is publicly indexable
  content may omit this, and must state that exception and its rationale in
  SKILL.md and README.md. Absence of a statement means isolation is required.

Reference implementation: [zylos-pages#123](https://github.com/zylos-ai/zylos-pages/pull/123).

### 4.6 Long-Lived Connections (WebSocket and SSE)

Components that push live data to the browser use WebSocket (bidirectional) or
Server-Sent Events (server → browser only; prefer SSE when the browser never
sends on the stream). Both run behind the same Caddy route and must follow the
routing rules in 4.2–4.4 plus the rules below. SSE responses are ordinary HTTP
responses and keep the 4.5 headers; WebSocket handshakes stay out of 4.5's scope. Caddy's `reverse_proxy` passes WebSocket
upgrades and streams SSE without extra route configuration.

**Shared rules (WebSocket and SSE):**

1. **Root-internal endpoint, browser-base URL**: mount the endpoint at an internal path such as `/ws` or `/events` and build its browser URL from the browser base (4.3), never from a hardcoded host, port, scheme, or `/<component>` prefix. For WebSocket, derive the scheme from the page: `https:` → `wss:`, `http:` → `ws:`.
2. **Authenticate every connection**: run the same auth as the HTTP API before the stream opens. A component behind Caddy is reachable from the public domain, so an unauthenticated stream is a public data feed.
3. **No long-lived secrets in URLs**: do not put session tokens, API keys, or passwords in the stream URL or query string — access logs and proxies record URLs. Use the session cookie, an `Authorization` header (non-browser clients), or a short-lived single-use ticket (see WebSocket rule 2).
4. **Heartbeat below proxy idle timeouts**: send a heartbeat at least once every 30 seconds so idle streams are not cut by proxies or the platform edge, and so dead peers are detected.
5. **Clean up on disconnect**: when the client goes away, clear timers, unsubscribe listeners, and release per-connection resources. Leaked intervals and listeners in a long-running PM2 service accumulate until the process degrades. Bind cleanup to the event that really means the connection ended:
   - **WebSocket**: the WebSocket connection's `close` event.
   - **SSE (Node `http`)**: the `ServerResponse` `close` event (`res.on('close')`). Do **not** use the request's `close` (`req.on('close')`): since Node 16 it fires once the request has been fully read — for a body-less SSE `GET` that is right after the stream opens — so cleanup bound to it stops heartbeats and subscriptions while the browser still shows a live connection.
   - Put cleanup in one idempotent function and call it from `close`, `error`, and shutdown alike.
6. **Bound resources**: cap concurrent connections (per principal and in total) and apply backpressure — when a client cannot keep up, drop or coalesce updates or close the connection instead of buffering without limit.
7. **Client reconnect**: the browser client reconnects with exponential backoff plus jitter, and resynchronizes state after reconnecting (full snapshot or resume from the last seen event). Disconnects are routine, not just failure handling: by default a Caddy config reload closes all proxied long-lived connections immediately, and installing or upgrading any component reloads Caddy.
8. **Graceful shutdown**: on SIGTERM/SIGINT (PM2 restart or upgrade), close streams cleanly — WebSocket close code `1001` (going away), end SSE responses — so clients reconnect promptly instead of waiting for a timeout.

**WebSocket rules:**

1. **Reject before upgrading**: perform auth and origin checks in the HTTP `upgrade` handler and refuse with a plain HTTP status (`401`, `403`, `404`) before completing the handshake. Do not accept the upgrade and close it afterwards.
2. **Check the browser origin explicitly (Cross-Site WebSocket Hijacking)**: browsers send cookies with WebSocket handshakes and CORS does not apply, so any website can open a cookie-authenticated socket to your component unless the server checks where the handshake came from. For cookie-authenticated handshakes:
   - As in [§4.7](#47-cookie-authenticated-http-writes), matching `Origin` against `Host` alone is insufficient. Reject a handshake carrying any `Sec-Fetch-Site` value other than `same-origin`, even with a ticket.
   - Do **not** rely on Fetch Metadata alone. Chromium omits `Sec-Fetch-*` on WebSocket handshakes. A `same-origin` value still requires the allowlist check below. The §4.7 CSRF-token fallback applies only to HTTP writes.
   - Require an allowlist match for the browser origin or a **short-lived, single-use ticket** minted by an authenticated, origin-checked HTTP endpoint, bound to the principal and the target resource, and presented in the handshake via `Sec-WebSocket-Protocol` (not the URL). Reject the ticket once it has been used or has expired. A ticket may substitute for the origin check only when `Sec-Fetch-Site` is absent. An `Origin` outside a configured allowlist is always rejected.
   - Bearer-token (non-browser) handshakes are not subject to the origin check.
3. **Validate subprotocols**: accept only subprotocol tokens that match the formats the component defines — fixed protocol names exactly, variable tokens such as tickets by a strict pattern — and reject unknown or repeated tokens. The `Sec-WebSocket-Protocol` response header echoes only the component's fixed protocol name — never a ticket or lease token.
4. **Limit message size**: set a maximum inbound message size (e.g. `maxPayload` in `ws`) and validate every inbound message as untrusted input.
5. **Ping/pong liveness**: the server sends protocol-level pings and terminates connections that miss a pong within the heartbeat window.
6. **Backpressure**: check the socket's buffered amount before sending; skip or coalesce frames for slow consumers, and close connections whose buffer stays over a limit.

**SSE rules:**

1. **Response headers**: `Content-Type: text/event-stream`, `Cache-Control: no-store`, and `X-Accel-Buffering: no`, plus the global `X-Robots-Tag` header from 4.5.
2. **No compression or buffering on the stream**: exclude `text/event-stream` responses from compression middleware and flush after every event — compression and buffering hold events back until a chunk fills.
3. **Comment heartbeats**: send a comment line (`: ping`) followed by a blank line at least every 30 seconds.
4. **Resumable events**: give events an `id:` and honor the `Last-Event-ID` request header on reconnect; if the server cannot resume from that id, send an explicit resync event telling the client to reload a full snapshot. Set `retry:` to a sensible reconnect delay.
5. **Same-origin cookie auth**: `EventSource` cannot set request headers, so browser SSE uses the session cookie on a same-origin URL. Do not enable credentialed CORS for the stream.
6. **One stream per page**: browsers allow only about six HTTP/1.1 connections per origin. Multiplex event types over a single stream per page instead of opening one stream per widget.

Reference implementation (WebSocket ticket behind a `Host`-rewriting proxy):
[zylos-dashboard#327](https://github.com/zylos-ai/zylos-dashboard/pull/327).

### 4.7 Cookie-Authenticated HTTP Writes

Protect every state-changing HTTP request authenticated by a session cookie,
including `POST`, `PUT`, `PATCH`, and `DELETE` from the component's web UI.
Keep safe methods (`GET`, `HEAD`, and `OPTIONS`) free of state changes.

1. If `Sec-Fetch-Site` is present, only `same-origin` passes this check. Return `403` for
   every other value, including `same-site`, `cross-site`, and `none`, even
   when an origin or token would otherwise pass.
2. If `Sec-Fetch-Site` is absent, require either an `Origin` on the configured
   browser-origin allowlist or a valid session-bound CSRF token (a synchronizer
   token or a session-bound double-submit token). Return `403` if neither check
   passes.

Matching `Origin` against `Host` alone is insufficient. A reverse proxy can
rewrite `Host` to `localhost` while the browser sends the public `Origin`.
`SameSite` cookies add defense in depth. They can still accompany requests
from same-site sibling hosts, so apply the write check independently.

Browsers that implement Fetch Metadata send it only to potentially trustworthy
request URLs, such as HTTPS or localhost. Plain HTTP on a LAN address can
therefore require an origin or CSRF-token fallback.
[W3C Fetch Metadata](https://www.w3.org/TR/fetch-metadata/#fetch-integration)

Page scripts cannot set `Sec-Fetch-*` headers because they are forbidden
request headers. Non-browser clients that authenticate with the session cookie
should send `Sec-Fetch-Site: same-origin` explicitly.
Requests authenticated by a Bearer token are exempt from this check.
WebSocket handshakes follow the additional rules in [§4.6](#46-long-lived-connections-websocket-and-sse).

---

## 5. Hooks Specification

### 5.1 File Format

Every hook is a Node.js script inside the component
directory. Core runs each one as `node <script>`, on the host and in the
sandbox, so a shell script fails. Write the path relative to the component
directory without `./` (`hooks/post-install.js`), and the same for the
service `entry`; sandboxed upgrades refuse `./hooks/post-install.js` with
`INVALID_UPGRADE_SCRIPT`.

Hooks must not run the `zylos` command. It cannot reach Core inside the
component sandbox, so a hook that calls it, for example `zylos --version`
to check the Core version, fails there. Declare the minimum Core version in
`engines.zylos` (3.1.1) instead.

When a hook declared in `lifecycle.hooks` fails, exit with a nonzero status
and print a short reason to stderr without sensitive values. Leave reporting
the failure to Core or to whoever ran the operation; do not send an owner
notice from the hook.

### 5.2 configure.js

Executed after zylos collects `config.required` values and before `post-install`.

Contract:
- Input is a JSON object on stdin, keyed by SKILL.md config item name.
- The hook is non-interactive and must not prompt.
- The component owns storage and should write to `~/zylos/components/<component>/config.json`.
- Sensitive values must not be printed.
- Exit non-zero if input is invalid or config cannot be written.
- If the configure hook exits non-zero, zylos logs a warning and continues installation. The component may still need manual configuration before service start succeeds.
- `configure` is install-time only. Upgrade-time config migrations belong in `post-upgrade`, where the component can map old keys or storage formats into the current `config.json` schema.

```javascript
#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const zylosDir = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const configPath = path.join(zylosDir, 'components/<component>/config.json');
const input = await new Promise((resolve, reject) => {
  let data = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { data += chunk; });
  process.stdin.on('end', () => resolve(data));
  process.stdin.on('error', reject);
});

// JSON.parse errors quote part of the input, which may hold secrets.
function parseJson(text, what) {
  try { return JSON.parse(text); }
  catch { console.error(`[configure] ${what} is not valid JSON`); process.exit(1); }
}

const collected = parseJson(input, 'Configure input');
const config = fs.existsSync(configPath)
  ? parseJson(fs.readFileSync(configPath, 'utf8'), configPath)
  : { enabled: true };

for (const [key, value] of Object.entries(collected)) {
  config[key.toLowerCase()] = value;
}

fs.mkdirSync(path.dirname(configPath), { recursive: true });
fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
console.log('[configure] Complete!');
```

### 5.3 post-install.js

Executed after installation, used for:
- Creating data subdirectories
- Generating default config file
- Checking config.json fields
- Configuring PM2 service

```javascript
#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ZYLOS_DIR = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const DATA_DIR = path.join(ZYLOS_DIR, 'components/<component>');

const DEFAULT_CONFIG = {
  enabled: true,
  // ... default config
};

// 1. Create subdirectories
fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });

// 2. Create default config
const configPath = path.join(DATA_DIR, 'config.json');
if (!fs.existsSync(configPath)) {
  fs.writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2));
}

// 3. Verify config has required fields
// ...

console.log('[post-install] Complete!');
```

### 5.4 pre-upgrade.js

Core runs the target release's `pre-upgrade` from its staged directory before
switching the installed files. Use it to back up critical data and validate
upgrade prerequisites. A nonzero exit aborts the upgrade.

The optional `rollback` hook undoes effects of a failed upgrade before Core
restores the previous files. Non-sandbox upgrades run it from the same
staged release directory. Sandboxed upgrades run it from the switched
target tree inside the sandbox.

Both hooks and the local modules they import must use only built-in modules
available on the component's supported Node.js versions. Keep the hooks
independent of third-party packages from `package.json` because the
non-sandbox path executes the staged code before dependencies are installed
there.

### 5.5 post-upgrade.js

Core runs the target release's `post-upgrade` after switching the installed
files and installing dependencies. This hook can use component dependencies.
Use it for:
- Config schema migrations
- Data format updates

```javascript
#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const zylosDir = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const configPath = path.join(zylosDir, 'components/<component>/config.json');

if (fs.existsSync(configPath)) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    // JSON.parse errors quote part of the file, which may hold secrets.
    console.error(`[post-upgrade] ${err instanceof SyntaxError ? 'config.json is not valid JSON' : err.message}`);
    process.exit(1);
  }
  let migrated = false;

  // Migration: Add new field
  if (config.newField === undefined) {
    config.newField = 'default';
    migrated = true;
  }

  if (migrated) {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    console.log('[post-upgrade] Config migrated');
  }
}

console.log('[post-upgrade] Complete!');
```

### 5.6 Session-start context injection

On **Zylos Core 1.1.0 and later**, declare up to four shards in the
component's `SKILL.md` frontmatter.

```yaml
c4:
  session_start_shards:
    - name: my-component
      order: 10
      entry: scripts/emit-context.mjs
      budget: { maxChars: 10000, maxTokens: 2200 }
```

Core 1.0.0 through 1.0.5 check `c4:` on every outbound message of a
communication component and reject this field, so a communication component
that declares it can no longer send there; other components keep working but
get no shard. Core 1.1.0-beta.1 through beta.6 also reject it. Before
publishing a component that uses the field, update instances on those versions
to Core 1.1.0 or later. A communication component that must keep working on
Core 1.0.x uses only the legacy registration below.

Use a unique shard name of 1–32 lowercase letters, digits, underscores, or
hyphens, starting with a letter or digit. Core names are reserved. The order
must be an integer of at least 10. The entry must be a regular source file
relative to the component root. Core rejects traversal, symlinks, and entries
under `node_modules`. Positive budgets above the caps are clamped.

The emitter reads one SessionStart JSON packet from stdin and prints one
JSON object with `version: 1` and a `text` string. Core synchronizes runtime
hooks after installation, upgrade, and removal. Changes apply at the next
session start. Sandboxed components require owner approval for each shard.
Inspect the installed declaration with
`zylos sandbox hooks inspect my-component session_start:my-component`
and follow the [Core approval guide](https://github.com/zylos-ai/zylos-core/blob/main/docs/component-hooks.md).
A manifest declaration takes precedence over a legacy declaration of the
same name.

### Legacy shards.d registration

For Core versions before 1.1.0 (including the 1.1.0 betas), which lack
manifest-based shards, use the installed Core version to select the
compatible registration format.

The legacy instructions below apply to **Zylos Core 1.0.0 and later**.
Core 0.9.6 also supports `shards.d` and the 5,500 ms emit cap,
but migration behavior, the built-in shard count and hook synchronization paths
differ. For 0.9.6, consult the corresponding version of the Core documentation.

- **Keep emission within 5,500 ms.** This fixed core emit cap cannot be extended by a declaration; `budget` limits output size, not execution time.
- **Slow shards affect startup.** They can delay the first response, and later context or the startup prompt can overtake them when predecessor waits expire.
- **Preload a local cache.** Fetch and prepare external data before session start; the emitter should only read local cached data and return promptly. If the cache is missing or stale, return an explicit refresh instruction instead of silently waiting.

Register component context in `~/zylos/.zylos/shards.d/<name>.json`:

```json
{
  "name": "my-component",
  "order": 10,
  "emitter": "skills/my-component/scripts/emit-context.js",
  "budget": { "maxChars": 10000, "maxTokens": 2200 }
}
```

When replacing a legacy SessionStart hook with a shard, the component's own
`post-upgrade` must remove its exact old command from **both**
`<ZYLOS_DIR>/.claude/settings.json` and `<ZYLOS_DIR>/.codex/hooks.json`, even if
only one runtime is currently active. Preserve unrelated hooks, events, matcher groups
and group metadata. For example:

```js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = process.env.ZYLOS_DIR || path.join(os.homedir(), 'zylos');
// Use the exact command this component previously installed, including quoting.
const legacyCommand = `node "${path.join(root, '.claude/skills/my-component/scripts/legacy-session-start.js')}"`;

for (const relative of ['.claude/settings.json', '.codex/hooks.json']) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) continue;
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    // JSON.parse errors quote part of the file, which may hold secrets.
    throw err instanceof SyntaxError ? new Error(`${relative} is not valid JSON`) : err;
  }
  if (!Array.isArray(config.hooks?.SessionStart)) continue;
  let changed = false;
  config.hooks.SessionStart = config.hooks.SessionStart.map(group => {
    if (!Array.isArray(group?.hooks)) return group;
    const hooks = group.hooks.filter(hook =>
      !(hook?.type === 'command' && hook.command === legacyCommand));
    if (hooks.length === group.hooks.length) return group;
    changed = true;
    return { ...group, hooks };
  });
  if (changed) fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}
```

Use the exact historical command, including quoting; if the runtimes installed
different commands, match each file's command separately. The example is
idempotent: missing files and already-migrated commands are no-ops; JSON and
filesystem errors fail the hook. It retains empty groups and writes only changed
files. Do not remove a whole group or match a command by path substring.

After this cleanup and after installing, updating, or removing the declaration,
run the installed Core's hook synchronization and check that generated hooks
contain `--shard <name>` (or no longer contain it after removal). See the Core
reference below for the command, its installed-package path, and restart effects.
Core preserves component and user hooks on both runtimes. Old declarations with
`claimHooks` still load if otherwise valid, but Core ignores that field and emits
a session-start warning: it no longer removes legacy hooks on the component's
behalf.

See the authoritative Core [session-start shard reference](https://github.com/zylos-ai/zylos-core/blob/main/skills/activity-monitor/references/session-start-shards.md) for validation, synchronization and restart behavior in both session modes, runtime differences, diagnostics, and lifecycle details.

---

## 6. Configuration Specification

### 6.1 config.json Structure

```json
{
  "enabled": true,
  "feature_flags": {},
  "settings": {}
}
```

### 6.2 Secrets

Secrets live in `config.json` alongside runtime config. Mark sensitive fields with `sensitive: true` in SKILL.md `config.required` and declare `lifecycle.hooks.configure` so zylos can collect values and hand them to the component for storage:

```json
{
  "enabled": true,
  "api_key": "xxx",
  "settings": {}
}
```

Components read secrets from `config.json` — they never need to know the secret's origin. When vault is introduced, the platform layer populates `config.json` from vault; component code stays unchanged.

Legacy components without `lifecycle.hooks.configure` remain supported by zylos-core's `.env` compatibility path. New components should use the configure hook so the component owns its storage format.

---

## 7. Communication Component Specification

Communication components need to implement the C4 interface.

### 7.1 send.js Interface

Location: `scripts/send.js`

The template's SKILL.md declares `c4.delivery: stdin`, so Core runs
`send.js` with no arguments and one JSON delivery packet on stdin. Older Core
passes the endpoint and message as arguments instead; `send.js` accepts both.

```bash
# Stdin delivery (current Core)
echo '{"version":1,"c4_id":123,"channel":"<name>","endpoint_id":"12345","session_group":"<name>:dm-12345","content":"Hello"}' \
  | node scripts/send.js

# Argument delivery (older Core)
node scripts/send.js <endpoint_id> "<message>"

# Return
# 0: Success
# non-0: Failure
```

With `c4_capabilities.attachments: true` (top level of the frontmatter, not
inside `c4:`), files the agent sends arrive in the same packet as
`attachments: [{ "kind": "image" | "file", "path": "<normalized abs path>", "name": "<file name the agent gave>" }]`
(1-10 entries) and `content` is the body alone, possibly empty. Core's
[content protocol](https://github.com/zylos-ai/zylos-core/blob/main/docs/c4-content-protocol.md#post-storage-stdin-delivery)
is authoritative. `src/lib/outbound.js` parses both inputs and checks every
file; a component that publishes or registers files must also pass an
`allowAttachment` location check from `send.js`; see
[references/communication.md](./references/communication.md#message-sending-scriptssendjs).

### 7.2 Message Format

**Receiving (External → Claude)**: built by `formatMessage()` in
`src/lib/format.js`; full convention in
[references/channel-standards.md 11.6](./references/channel-standards.md#116-message-format-convention-c4-protocol).
```
[TG GROUP:Dev Team]
<group-context>
[alice]: earlier message
</group-context>

<current-message>
howardzhou said: @bot please check
</current-message>
```

**Sending (Claude → External)**: `content` (or the argument message) is the
text to send. A single `[MEDIA:<kind>]<path>` line is one media file; this
is the legacy form, and what Core sends one file at a time to components
that do not declare `c4_capabilities.attachments`.
```bash
# Plain text
scripts/send.js "12345" "Hello"

# Media files (with prefix)
scripts/send.js "12345" "[MEDIA:image]/path/to/image.jpg"
scripts/send.js "12345" "[MEDIA:file]/path/to/document.pdf"
```

### 7.3 Prewarming a session group and eviction exemption

Requires **Zylos Core 1.0.0 or later** in multi-session mode. Use these sparingly: every exempt session keeps a slot that other conversations may need.

- **When to prewarm.** `zylos group start --group <group> [--timeout <seconds>]` starts a session group without a message, for a component whose own session must be ready in advance (for example, before a scheduled voice call). Pass the [full group name](./references/communication.md#full-group-names) to `--group`. Start only your component's own groups.
- **When to exempt.** Add `--evict-exempt` only when stopping the session midway would cause real loss (for example, a live call in progress). Plain prewarming must not use it.
- **Cost.** An exempt session holds its slot and is never evicted to free room for another group. When every slot is held by exempt sessions, other groups' new messages wait and new start requests get `no_capacity`.
- **Limits.** The exemption skips capacity eviction only; memory-pressure reclaim and TTL reclaim still apply. It ends when the group's slot record is removed (TTL reclaim, eviction, release and so on).
- **When the critical work ends.** Clear the exemption at once (for example, at hang-up) instead of holding the slot until TTL: `zylos group evict-exempt clear --group <group>` with the same full group name (requires **Zylos Core 1.0.2 or later**). The session keeps running and becomes evictable like any other once capacity is needed. Components cannot release a session from outside; if the session itself should end, have the agent in it request release (see [Core's release request](https://github.com/zylos-ai/zylos-core/blob/main/skills/activity-monitor/references/multi-session-reclaim.md#multi-session-reclaim-configuration)).
- **Results.** Each command prints one JSON line. `group start` exits `started` 0, `already_running` 3, `no_capacity` 4, `timeout` 5 (1 for errors). `no_capacity` is not queued and nothing starts later; the component decides whether to retry or give up. `timeout` only stops waiting: the start continues but the exemption is not applied, so run the same command again after the group is up (it answers `already_running`) to apply it. `evict-exempt clear` exits `cleared` 0 (also when the mark was already clear) or `not_running` 6 when the group has no running session (1 for errors).

The authoritative rules are in Core's [multi-session reclaim reference](https://github.com/zylos-ai/zylos-core/blob/main/skills/activity-monitor/references/multi-session-reclaim.md); follow it where details differ.

---

## 8. PM2 Service Configuration

### 8.1 ecosystem.config.cjs

```javascript
const path = require('path');
const os = require('os');

const zylosDir = process.env.ZYLOS_DIR || path.join(os.homedir(), 'zylos');

module.exports = {
  apps: [{
    name: 'zylos-<component>',
    script: 'src/index.js',
    cwd: path.join(zylosDir, '.claude/skills/<component>'),
    env: {
      NODE_ENV: 'production'
    },
    autorestart: true,
    max_restarts: 10,
    restart_delay: 5000,
    error_file: path.join(zylosDir, 'components/<component>/logs/error.log'),
    out_file: path.join(zylosDir, 'components/<component>/logs/out.log'),
    log_date_format: 'YYYY-MM-DD HH:mm:ss'
  }]
};
```

---

## 9. Version Management

### 9.1 Version Number Convention

Use [Semantic Versioning](https://semver.org/):
- MAJOR.MINOR.PATCH
- Example: 1.0.0, 1.1.0, 1.1.1

### 9.2 CHANGELOG.md Convention

```markdown
# Changelog

## [x.y.z] - YYYY-MM-DD

### Added
- New features

### Changed
- Changes

### Fixed
- Fixes

### Upgrade Notes
Upgrade notes
```

---

## 10. Acceptance Criteria

- [ ] SKILL.md contains complete metadata
- [ ] README.md is clear
- [ ] CHANGELOG.md records version history
- [ ] hooks/post-install.js correctly creates data directory and config
- [ ] hooks/post-upgrade.js handles config migrations
- [ ] Browser-facing HTTP routes support both direct localhost access and Caddy proxy access
- [ ] Browser-facing HTTP responses carry search engine isolation (X-Robots-Tag header + robots meta + robots.txt), unless the component is explicitly declared public-indexable
- [ ] WebSocket/SSE endpoints authenticate every connection, keep secrets out of URLs, send heartbeats, clean up on disconnect, and (WebSocket) check the browser origin explicitly without relying on `Origin` == `Host` (see 4.6)
- [ ] Configuration separated from code (config.json in data directory)
- [ ] PM2 can manage start/stop (if service)
- [ ] `zylos add <component>` completes installation in fresh environment
- [ ] `zylos upgrade <component>` preserves user configuration

---

## 11. Reference Implementations

- [zylos-telegram](https://github.com/zylos-ai/zylos-telegram) - Telegram communication component
- [zylos-lark](https://github.com/zylos-ai/zylos-lark) - Lark/Feishu communication component

---

*End of document*
