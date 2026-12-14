# Running in the Component Sandbox

Applies to every component type. From Zylos Core 1.1.0 the owner can run a
component's service and its lifecycle hooks in a sandbox (bubblewrap, with its
own network namespace): `zylos add <name> --sandbox`, or later
`zylos sandbox enable <name>`. Whether a component is sandboxed is the owner's
choice, so write one component that runs unchanged on the host and in the
sandbox.

Source of truth: zylos-core `cli/lib/sandbox/` (`mounts.js`, `runner.js`,
`profile.js`, `c4-host-routes.js`) and the "In a Component Sandbox" sections
of `skills/comm-bridge/references/c4-control.md` and `c4-db.md`. Where this
page and Core differ, Core wins.

## Rules

1. Build every Zylos path from `ZYLOS_DIR`, never from `HOME` or `os.homedir()`.
2. Read and write only your own code and data directories; nothing else under
   `~/zylos` is there.
3. Talk to Core only through the mounted `c4-receive.js`, `c4-send.js`,
   `c4-control.js` and `c4-db.js`. Never open `c4.db` or a host port directly.
4. Do not try to detect the sandbox. Write behavior that is correct in both
   places (see [Do not detect the sandbox](#do-not-detect-the-sandbox)).
5. Declare the access you need in `SKILL.md` (`sandbox:`); the owner grants it.

## What the component sees

| Path inside the sandbox | What it is | Access |
|---|---|---|
| `/zylos/component` (also `/zylos/.claude/skills/<name>`) | Your installed code | read-only |
| `/zylos/data` (also `/zylos/components/<name>`) | Your data directory, `~/zylos/components/<name>` on the host | read-write |
| `/zylos/.claude/skills/comm-bridge/scripts/` | Core's sandbox C4 clients (`c4-receive.js`, `c4-send.js`, `c4-control.js`, `c4-db.js`, `c4-receive-options.json`) | read-only |
| `/home/component` (`HOME`) | Temporary by default. The sandbox discards its contents on exit unless the owner enables `persistentHome`. | read-write |
| `/tmp` | Fresh tmpfs | read-write |
| Other paths, including `/` and other directories under `/zylos` | Sandbox root outside the writable mounts | read-only |
| `/usr`, `/bin`, `/lib*`, `/etc/ssl/certs` | System files | read-only |

The working directory is `/zylos/component`. Nothing else from the host is
mounted: not `~/zylos/.env`, not `~/zylos/.zylos/config.json`, not `c4.db`, not
other components, and no `/etc` files apart from the CA certificates. An owner
can add extra read-only or read-write mounts to the profile, but a component
must not depend on them.

## Paths

`ZYLOS_DIR` is `/zylos` in the sandbox and may be unset on the host, so
resolve it with a fallback and build everything from it:

```javascript
import os from 'node:os';
import path from 'node:path';

const zylosDir = process.env.ZYLOS_DIR || path.join(os.homedir(), 'zylos');
const dataDir = path.join(zylosDir, 'components', 'my-component');
const c4Receive = path.join(zylosDir, '.claude/skills/comm-bridge/scripts/c4-receive.js');
```

The scaffold's `src/lib/config.js`, `src/lib/c4.js` and `hooks/*.js` already do
this. A path built as `path.join(HOME, 'zylos', ...)` points inside the
component's own home and misses its configuration.

By default, `$HOME` is writable and temporary. The sandbox clears it when
the run ends. Keep settings and other persistent files in `dataDir`. If a
tool must keep files in `$HOME` across runs, ask the owner to enable
`persistentHome`. With the default temporary home, Core mounts a read-only
`$HOME/README-TEMPORARY`. Tools that clean `$HOME` must skip this file.
Changing it fails with `EROFS`, and removing it fails with `EBUSY` because
it is a mount point.

By default, write only to the data directory, `/tmp` or `$HOME`. Writing to
the read-only root fails with `EROFS` (read-only file system). Surface the
error and move the write to the data directory for persistent files or
`/tmp` for scratch files.

- Never write into your code directory; it is read-only. Logs, caches and
  state go under the data directory, scratch files under `/tmp`.
- Core writes the service's stdout and stderr to
  `~/zylos/components/<name>/logs/` in both modes.

## Configuration and secrets

Your own `config.json` in the data directory works the same in both places,
including secrets collected through `config.required` and the configure hook.
That is the place for anything the component needs.

Core's own configuration (`~/zylos/.zylos/config.json`, for example
`session_mode`) cannot be read in the sandbox. When code reads it, treat a
read failure the way Core does: assume the strict case. For controls that
means always passing `--group` (see
[agent-notifications.md](./agent-notifications.md#controls-must-name-their-target-session)).

A value that lives in the owner's `~/zylos/.env` reaches the sandbox only as an
environment variable the owner allowed (`env` below).

## Environment

The sandbox does not inherit the host environment. The process gets:

- `ZYLOS_DIR=/zylos`, `ZYLOS_COMPONENT=<name>`, `ZYLOS_SKILL_DIR=/zylos/component`,
  `ZYLOS_DATA_DIR=/zylos/data`, `HOME=/home/component`,
  `PATH=/zylos/runtime/bin:/usr/bin:/bin`;
- the proxy settings: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` (and lowercase)
  set to `http://127.0.0.1:18080`, `NODE_USE_ENV_PROXY=1`,
  `NO_PROXY=localhost,127.0.0.1`;
- each variable the owner allowed in the profile (`env.allowNames`), with its
  value from `~/zylos/.env`.

Core starts `lifecycle.service.entry` itself. A sandboxed component's
`ecosystem.config.cjs` is not used, so do not rely on `env`, `args` or `cwd`
set there.

## Network

There is no direct network. Outbound HTTP and HTTPS go through Core's proxy at
`127.0.0.1:18080`, and only to domains the owner allowed:

- A rule is an exact host (`api.example.com`), `*.example.com` (subdomains
  only; it does not match `example.com` itself) or `*`.
- Hosts that resolve to private, loopback or link-local addresses are refused
  (`NON_PUBLIC_ADDRESS`), whatever the rules say.
- A refused HTTPS request ends with a bare `403 Forbidden` on the proxy
  `CONNECT`; a refused plain-HTTP request gets `403` with
  `{"code":"SANDBOX_PERMISSION_DENIED"}`. Both are recorded for the owner
  (`zylos sandbox denied`).

Node's built-in `fetch` and `http(s)` use the proxy because
`NODE_USE_ENV_PROXY=1` is set (Core requires Node.js 22.21+ or 24.5+ for the
sandbox). A library that ignores the proxy variables (some WebSocket clients,
raw `net` sockets) must be given the proxy explicitly, or its connections fail.

Host services cannot be reached from the sandbox, including host
`localhost` ports, Caddy, and other components. A port the component
listens on stays inside the sandbox.

To serve a public web route from a sandboxed component, declare it in
`SKILL.md` under `http_routes` with `path: /<component-name>/*`. Request
the route prefix (for example, `/my-component`) in
`sandbox.public_web.routes` in the same file. The installation preview
shows the request to the owner. The owner grants the route in Dashboard's
Public Web (`publicWeb`) sandbox settings. Routes requested by a new version
appear in upgrade approval. After the component restarts with the grant, Caddy
forwards authorized requests into the sandbox through Core.

Public routes must be at `/<component-name>` or below it and must avoid
Core's reserved paths and overlaps with other components' routes. All authorized
routes for a component must use the same listening port inside the sandbox.
Routes without an owner grant are unavailable through Caddy.

The Dashboard API is available read-only at `http://127.0.0.1:18765` for the
actions the owner granted (`dashboard_api` below).

## C4 inside the sandbox

The C4 clients are at the usual path under `ZYLOS_DIR`, so code that resolves
them as above needs no change. They forward to Core on the host, which applies
these limits:

| Client | What works | What is refused or ignored |
|---|---|---|
| `c4-receive.js` | Your own channel (`--channel <name>`, or no channel with `--no-reply`); `--endpoint`, `--content`, `--priority`, `--no-reply`, `--require-idle`, `--json` | Another channel or `--core-source`: `CROSS_CHANNEL_FORBIDDEN`. `--session-group` is dropped: Core asks your `scripts/session-group.js` for the endpoint's group, so it must match what the receiver would pass |
| `c4-send.js` | Your own channel, if the profile's `messaging.outboundChannels` includes it (the default) | Any other channel: `CROSS_CHANNEL_FORBIDDEN` |
| `c4-db.js` | `namespace get\|ensure <own component>` and `session-group <own component> [--session-group <local group>]`, with `--json`. No profile permission needed. Output and exit codes are the host's. Lookups count against the component's host requests (8 running, 16 queued; more fail with `SANDBOX_RPC_LIMIT`) | Another component: `CROSS_CHANNEL_FORBIDDEN`. `namespace register` and every other command: `INVALID_ARGS` before any request. The database file is not mounted |
| `c4-control.js` | `enqueue --content <text> --group <own group>` with `--no-ack-suffix` or `--ack-deadline <1-3600>`, and `--json`. Needs the owner's grant: profile `control.allowActions` contains `enqueue` (empty by default) | `get`, `ack`, `expire` and the host-only options: `INVALID_ARGS` before any request. `--priority` is accepted and ignored (always 3). A group that is not yours: `CROSS_CHANNEL_FORBIDDEN` |

"Own group" for a control means: a full group name in your component's
namespace, not `origin`, that already has a session record, and that is not
currently hosted by another group. A conversation whose session has never been
created cannot receive a sandbox control yet; send an ordinary message
instead. Get the full group name with the lookup in
[communication.md](./communication.md#full-group-names); it runs unchanged in
the sandbox. The result does not change, so look it up once and keep it.

When the host refuses a request, the client exits 1. Without `--json` it
prints `Sandbox host request failed (<status> <code>)` (or
`Error [<code>]: ...` from `c4-control.js` and `c4-db.js`); with `--json`,
`c4-receive.js`, `c4-control.js` and `c4-db.js` print
`{"ok":false,"error":{"code":...}}`. Log the code.

| Code | Meaning | What to do |
|---|---|---|
| `SANDBOX_PERMISSION_DENIED` | The profile does not grant this (domain, `control` enqueue, outbound channel, Dashboard action) | Document the grant the owner must give; do not retry in a loop |
| `CROSS_CHANNEL_FORBIDDEN` | Another component's channel or group, `origin`, or a group with no session yet | Fix the target; use an ordinary message for `origin`-type notices |
| `CONTROL_ACTION_FORBIDDEN` | Empty control content or content starting with `[KEYSTROKE]` | Send plain notices only |
| `INVALID_ARGS` | An option the sandbox client does not accept, or a bad value | Pass only the options listed above |
| `ACK_DEADLINE_REQUIRED` | A control keeps the ack suffix without `--ack-deadline` | Pass `--ack-deadline` or `--no-ack-suffix` |
| `SANDBOX_POLICY_CHANGED` | The owner withdrew the grant while the request was running | Same as `SANDBOX_PERMISSION_DENIED` |
| `SANDBOX_SUSPENDED`, `SANDBOX_RUN_UNVERIFIED` | This run is being stopped, or Core can no longer verify it | Stop calling C4; Core restarts or stops the component |
| `SANDBOX_GATEWAY_UNAVAILABLE`, `SANDBOX_RPC_LIMIT`, `SANDBOX_RPC_FAILED` | Core's gateway is down, busy, or the host command failed | Retry later with backoff |

## Declaring what the component needs

The profile (`~/zylos/sandbox/profiles/components/<name>.json`) belongs to the
owner. A component asks for access in its `SKILL.md` frontmatter:

```yaml
sandbox:
  env: [MY_COMPONENT_API_BASE]        # names from the owner's ~/zylos/.env
  domains: [api.example.com, "*.example.com"]
  commands: [bin/my-component]
  persistent_home: true
  dashboard_api:
    - instance.read
    - action: groups.read
      scope: own_channel
  public_web:
    routes: [/my-component]
```

- The sandboxed install preview includes requested commands and persistent
  home in the profile the owner approves. When assigning an installed
  component to the sandbox from Dashboard, the owner selects its requests.
  On a sandboxed upgrade, new requests appear in the owner's upgrade approval.
- Ask only for what the component uses. A request the owner refuses must not
  break the component's core function; report the missing grant clearly.
- Some access cannot be requested in `SKILL.md`: `control.allowActions`
  (needed for any control), `messaging.outboundChannels` beyond your own
  channel and extra mounts. If the component needs one, say
  so in a "Sandbox" section of its README; the owner sets it in the Dashboard.

### Agent commands

List executable paths relative to the component package in `sandbox.commands`.
The owner can review and change the approved list in the component's
Dashboard profile, including for components that run on the host. Core
requires both the current manifest declaration and the owner's grant.

```sh
zylos component exec my-component -- bin/my-component status --json
```

Ship executable files or package-local executable symlinks. Use a portable
shebang such as `#!/usr/bin/env node` for Node scripts. Core runs the executable
in the component's code directory and passes arguments literally. The command
can read redirected or piped stdin and write to stdout and stderr. CLI
invocations run without a terminal, so split authorization flows into commands
that print a link or code and commands that consume the resulting authorization.

Declare commands with a specific purpose and validate their arguments. Avoid
general-purpose interpreters and wrappers that execute caller-supplied commands.
Approving those entries grants arbitrary execution with the component's access.

The entry forwards command exit codes on normal exit. Startup failures include
a diagnostic on stderr. On the host, Core checks for an upgrade before spawning
the command. A subsequent upgrade can replace package files while it runs.

Ask for `sandbox.persistent_home: true` when a tool must keep files under
`HOME` between sandbox runs. Approval mounts a component-specific home.

## Lifecycle hooks

`configure`, `post-install`, `pre-upgrade`, `post-upgrade`, `rollback` and
`pre-uninstall` run in the sandbox with the same mounts and environment as the
service. `pre-upgrade` runs from the staged new version mounted at
`/zylos/component`. Dependencies are installed in a separate step that can
reach only the npm registry, so install scripts must not download anything
else. The hook rules in [COMPONENT-SPEC.md](../COMPONENT-SPEC.md#5-hooks-specification)
apply unchanged.

## Do not detect the sandbox

Core sets no marker for it, and the `ZYLOS_COMPONENT` / `ZYLOS_*_DIR`
variables also appear in host-run hooks. Do not branch on `HOME`, on `/zylos`
existing, or on a failed host read. Instead write the one behavior that is
right in both places:

- resolve paths from `ZYLOS_DIR`;
- pass `c4-control.js` only the options the sandbox accepts (they mean the same
  on the host), and do not depend on `c4-control.js get`;
- treat an unreadable Core file as the strict case, the way Core does;
- handle a refused request by logging its code.

## Testing

On a test instance, not a production one (Linux with bubblewrap and user
namespaces, Node.js 22.21+ or 24.5+):

```bash
zylos add <name> --sandbox          # shows the profile; approve it
zylos sandbox enable <name>         # or sandbox an installed component (restarts it)
zylos sandbox status
zylos sandbox profile <name>
zylos sandbox denied                # requests the sandbox refused
zylos sandbox disable <name>        # back to the host
```

Read the service logs in `~/zylos/components/<name>/logs/`.

## Acceptance

- No path in code or hooks is built from `HOME` or `os.homedir()` without
  `ZYLOS_DIR` first.
- The component runs with the sandbox enabled and disabled; in both, it reads
  its config, writes its data, and its C4 calls succeed.
- `zylos sandbox denied` shows nothing the component needs for its core
  function; every refusal it does show is documented as an optional grant.
- Every access the component needs is in `SKILL.md` `sandbox:`, or, where
  `SKILL.md` cannot express it, in the README's "Sandbox" section.
