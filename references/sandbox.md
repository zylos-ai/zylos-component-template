# Running in the Component Sandbox

Zylos Core can run a component in a sandbox (bubblewrap, with no network of
its own). From the Core release that makes the sandbox the default for
eligible new installs, with per-item approval and `zylos component exec`, a component
installed this way is in **Sandbox mode**; one installed the usual
way is in **Host mode**. The owner decides the mode, so write one component that works
unchanged in both.

Source of truth: the Core design document,
[component-sandbox.md](https://github.com/zylos-ai/zylos-core/blob/main/docs/component-sandbox.md).
Where this page and Core differ, Core wins.

## Rules

1. Build every Zylos path from `ZYLOS_DIR`, never from `HOME` or
   `os.homedir()`.
2. Write only to your data directory, `HOME`, `/tmp` and the working
   directory of your commands. Your code directory is read-only, and nothing
   else under `~/zylos` is there.
3. Expose every command the agent runs as a `bin` entry in `SKILL.md`, and
   document it by its command name only, the same in both modes.
4. Read input files and write output relative to the current directory.
   Core sets it, and tells the agent where to put files, so do not document
   file locations.
5. Talk to Core only through the mounted clients (`c4-receive.js`,
   `c4-send.js`, `c4-control.js`, `c4-db.js`, `c4-owner-notice.js`,
   `upgrade-request.js`). Never open `c4.db` or a host port directly.
6. Do not try to detect the sandbox. Write behavior that is correct in both
   modes (see [Do not detect the sandbox](#do-not-detect-the-sandbox)).
7. Request the access you need in the `SKILL.md` `sandbox:` section. For an
   [eligible](#when-a-component-runs-in-the-sandbox) service component, that
   section (even empty) makes Sandbox mode the default for new installs, so
   add it only once the component works in the sandbox.
8. In Sandbox mode `HOME` is cleared by default when the sandbox exits. Keep
   state the component, a CLI or an SDK must keep across runs in the data
   directory (for a tool's own state, see
   [COMPONENT-SPEC 2.3](../COMPONENT-SPEC.md#23-key-principles), principle 7).
   Declare `persistent_home: true` in the `sandbox:` section only for such
   state that can be kept only in `HOME` ([HOME](#home)).
9. Write the service entry and every hook as a Node.js script inside the
   component directory.

## When a component runs in the sandbox

There is no opt-in field. A new install goes into the sandbox by default when
all of these hold; otherwise it goes on the host:

- the machine supports the sandbox: Linux with bubblewrap and unprivileged
  user namespaces (some hosted containers do not), and Core running on
  Node.js 22.21+, 24.5+ or 25+;
- the component is a service component: `SKILL.md` has `lifecycle.service`
  with a non-empty `entry` string, and `type` is `pm2` or absent;
- `SKILL.md` has a `sandbox:` section, even an empty one;
- the `sandbox:` section has no `system_packages` key;
- `SKILL.md` has no top-level `provides`, so speech and inference providers
  always stay on the host
  ([COMPONENT-SPEC.md 3.2](../COMPONENT-SPEC.md#32-speech-provider-protocol-v1),
  [3.3](../COMPONENT-SPEC.md#33-inference-provider-protocol-v1)).

To keep a service component on the host, leave out `sandbox:`, or declare the
system software it needs under `sandbox.system_packages` (for example
`system_packages: { apt: [chromium] }`). Any value there keeps it on the host.

| Component type | v1 |
|---|---|
| Service (`lifecycle.service`) | Sandbox mode or Host mode, as above |
| Skill (no service; the agent runs its scripts) | Host mode only |
| Docs-only (only `SKILL.md`) | No code, so the sandbox does not apply |

The owner chooses the mode:

```bash
zylos add <name>             # default mode (rules above); in Sandbox mode prints a preview first
zylos add <name> --sandbox   # force Sandbox mode; error if the component is not eligible
zylos add <name> --host      # force Host mode
zylos add <name> --check     # preview the mode and the requested permissions; install nothing
zylos add <name> --approve <digest> [--decline <id>]...   # install exactly what a preview showed
zylos add <name> --yes       # with Sandbox as default: grant every item the component requests
```

`--host` and `--sandbox` cannot be combined. When the install would use
Sandbox mode and neither `--yes` nor `--approve` is given, `zylos add` prints
a preview with an approval digest. In a terminal it then asks to confirm;
without a terminal (as when the agent runs it), or with `--json`, it stops
after the preview. The digest covers exactly the selection shown, so to
leave items out, rerun the preview (`--check`, same mode) with one
`--decline <id>` per item, then install with that preview's digest and the
same `--decline` options.

An installed component is never moved automatically, not even when an
upgrade makes it eligible. The owner moves it in the Dashboard ("Run in
sandbox" / "Run on host") or with `zylos sandbox enable <name> [--approve
<digest>] [--decline <id>]...` and `zylos sandbox disable <name>`. Moving it
into the sandbox needs the same conditions as a default Sandbox install
(above), so a component without `sandbox:` can never be moved there, and the
component must run as exactly one PM2 app, the one `lifecycle.service`
names. Core reinstalls dependencies inside the sandbox, and falls back to
the host on failure. Each mode has its own `HOME`, and logins
kept there do not move between modes: after moving to a mode where it has
never logged in, the component must log in again.

What this means for you:

- Adding `sandbox:` to a released service component changes how new installs
  run. Test it in the sandbox first ([Testing](#testing)).
- A skill component keeps running on the host, but the agent still calls it
  through `zylos component exec`, with the same working directory change
  ([Agent commands](#agent-commands-exec-and-the-shared-directory)).
- Your `SKILL.md` commands are the same in both modes.

## Declaring what the component needs

The component requests access in its `SKILL.md` frontmatter. The request is
not a grant:

```yaml
bin:
  my-cli: scripts/cli.js              # agent-facing commands; see Agent commands
sandbox:
  env: [MY_COMPONENT_API_BASE]        # names from the owner's ~/zylos/.env
  domains: [api.example.com, "*.example.com"]
  dashboard_api:
    - action: groups.read
      scope: own_channel
  public_web:
    routes: [/my-component]
  persistent_home: true               # keep HOME across runs; see HOME
```

| Field | Grants | Host mode |
|---|---|---|
| `env` | These `.env` variables are passed in; all others are invisible | Not restricted |
| `domains` | Outbound hosts; `*.example.com` is supported; a bare `*` is highlighted to the owner | Not restricted |
| `dashboard_api` | Dashboard API actions. The per-channel actions `groups.read`, `groups.control` and `schedules.read` need a `scope` naming your own channel (write `scope: own_channel`) and are limited to it; no other action takes a `scope`. `instance.read` is always granted, so do not request it. Sensitive actions are marked for the owner. `terminal.control`, `conversations.send` and `conversations.mark_read` are never granted | Applied by the component's self-reported name, so not a security boundary: `instance.read` and the requested `instance.settings.request`, `groups.counts`, `usage.read`, `stt.use`, `tts.use` and `infer.use` apply by default; every other action applies only after the owner grants it |
| `public_web.routes` | Inbound paths forwarded to the component | Same as without the sandbox |
| `persistent_home` | Not a grant: `true` keeps `HOME` across runs ([HOME](#home)). Not on the approval card | No effect |

- When the agent installs a component, it shows the owner an approval card
  with each item checked by default, and the owner can uncheck any of them. Only checked items are granted; `zylos add --yes`
  in Sandbox mode grants every requested item. In Host mode only the
  Dashboard actions that need a grant are selectable, and only
  `--approve <digest>` grants them (`--yes` installs without them). The owner
  can later allow more, including domains you did not request.
- An entry Core cannot parse (a malformed name, domain or route, or a
  per-channel action whose `scope` is missing or names another channel) is
  dropped without an error, and other keys under `sandbox:` are ignored.
  Check that `zylos add <name> --check` lists every item you meant to
  request.
- On upgrade, the owner confirms only the items the new version adds. In
  Sandbox mode the owner must also approve an upgrade that changes
  `lifecycle`, `hooks`, `sandbox.hooks`, `c4`, `http_routes` or `bin`,
  changes a lifecycle hook script, or includes any hook that runs code (a
  script under `hooks` or `sandbox.hooks`, `c4.before_send`,
  `c4.session_start` with an `entry`, `c4.session_start_shards`). Until then
  the old version keeps running; an approval request expires after 30
  minutes. Items already granted stay granted, even if the new version no
  longer requests them. In Host mode an automatic upgrade whose new version
  requests a Dashboard action that needs a grant stops with
  `approval_required`; the owner upgrades it manually to review the new
  items.
- Ask only for what the component uses. A refused item must not break the
  component's core function; report the missing grant clearly.
- `dashboard_api` applies in Host mode too, so declare it even if you
  expect Host mode.
- Some access cannot be requested in `SKILL.md`: extra mounted directories,
  `control.allowActions` (ordinary `enqueue` controls),
  `control.hostedTargets`
  (controls to a hosted group) and auto-upgrade. If the component needs
  one, say so in a "Sandbox" section of its README; the owner sets it in the
  Dashboard.

## Agent commands: exec and the shared directory

Core runs every component command the agent calls through one entry point,
in both modes:

```bash
zylos component exec <component> -- <command> [args...]
```

The agent's system instructions tell it to add this prefix and to exchange
files through the component's shared directory,
`~/zylos/workspace/share/<component>/`. Your documentation does not need to
mention either. In Host mode the command runs directly on the host. In
Sandbox mode it runs inside the component's running service sandbox, with
the service's login state and grants. In both modes the working directory
is the shared directory. Core creates it, and in Sandbox mode mounts it
writable at the same path, so files there are visible to the running service
at once.

### What to write in SKILL.md

Declare each command in `bin` and document it by its command name only.
Write one form for both modes; do not mention exec, the mode or where files
go:

````markdown
## Usage

```bash
my-cli status
my-cli upload --file report.pdf
my-cli download --id <id> --output result.pdf
```
````

Do not document `node ~/zylos/.claude/skills/<component>/scripts/...` or
any other path to your own files for agent commands. Such a command runs on
the host, outside the sandbox, without any warning. Declare the script in
`bin` and document its name instead.

A communication component's `scripts/session-group.js` is a special case.
Core runs it itself, inside the service sandbox in Sandbox mode, for receive
routing, sends and scheduled tasks, so the agent rarely needs it. If you
document it for the agent, declare it in `bin` (for example
`my-component-session-group: scripts/session-group.js`) and document that
name.

### Make commands work under exec

- **Declare commands in `bin`.** In Sandbox mode, exec maps a `bin` name to
  that file inside the sandbox and runs it through its shebang line (it makes
  the file executable if needed). Other names are looked up on the sandbox
  `PATH`. Start each `bin` script with `#!/usr/bin/env node`. A name must
  match `^[a-z0-9][a-z0-9._-]*$` and must not be `pm2`, `tmux`, `git`, `npm`,
  `node`, `ps`, `zylos` or `bwrap`. The path must be relative and lead to a
  regular file inside the component directory. Core makes no command entry
  for an entry that breaks these rules, and `zylos component exec` refuses it
  with `Invalid component bin entry` (exit 125).
- **Avoid names that get no command entry.** Core also makes no command entry
  in `~/zylos/bin` for `npx`, `caddy`, `sh`, `env`, `rm`, `rmdir` or `flock`.
  Such a name still works through `zylos component exec`, but not as a bare
  command, so do not use it.
- **Ship CLIs as dependencies.** Put a third-party CLI in `package.json`
  `dependencies` and point `bin` at it, never `npm install -g`:

  ```yaml
  bin:
    lark-cli: node_modules/@larksuite/cli/scripts/run.js
  ```

- **Resolve user files against the working directory.** Inside the sandbox,
  only the shared directory and your own directories exist; other host paths,
  including the rest of the workspace, do not. Locate your own files from
  the code location, not from the working directory:

  ```javascript
  import path from 'node:path';
  import { fileURLToPath } from 'node:url';

  const input = path.resolve(process.cwd(), args.file);    // the shared directory under exec
  const codeDir = path.dirname(fileURLToPath(import.meta.url));
  const template = path.join(codeDir, '../assets/template.html');
  ```

- **Do not assume the old Host mode working directory.** Commands used to run
  in the agent's current directory. They now run in the shared directory in
  Host mode too. A command that uses relative paths, or acts on the current
  directory by default, behaves differently. The service started by PM2 is
  not affected.
- **Write outputs to the working directory.** Offer an `--output <filename>`
  option, and do not silently overwrite an existing file.
- **Do not prompt.** Commands must not wait for interactive input. Piped stdin
  is forwarded. For a login, print the authorization link and exit; complete
  the login on a second run. Keep the login in the data directory
  ([COMPONENT-SPEC 2.3](../COMPONENT-SPEC.md#23-key-principles), principle
  7); in Sandbox mode, a login that can be kept only in `HOME` survives a
  restart only when `HOME` persistence is on ([HOME](#home)).
- **Keep commands short.** In Sandbox mode a command needs the running
  service: if the service is stopped, exec fails; while it restarts, exec
  waits up to 10 seconds. A restart or upgrade waits up to 5 seconds for
  running commands, then stops them.
- **Leave the shared directory in place.** Never delete or recreate
  `share/<component>/`. In Sandbox mode, if it is replaced, exec refuses
  commands (exit 69) until the service restarts. Do not keep state there;
  use the data directory.

### Command entries and shared names

In both modes Core writes an entry for each valid `bin` name into
`~/zylos/bin`, which is on the agent's `PATH`. The entry calls `zylos
component exec` for the component that declares the name, so a bare
`my-cli status` runs in the component's current mode even when the agent
leaves out the prefix. A bare name does not always reach your command:

- When two installed components declare the same name, a direct call is
  refused. The entry runs nothing, prints one `zylos component exec
  <component> -- <name> ...` line for each of them, and exits 125. `zylos
  component exec <component> -- <name>` always runs the named component's
  own command.
- If `~/zylos/bin/<name>` is already a file Core did not write, Core leaves
  it in place and only warns, so the bare name runs that file.
- A full path to a file bypasses the entry.

Start each command name with your component name (`my-component-sync`, not
`sync`) to avoid clashes. If your component shares a name with another one,
upgrade both together: while only one of them declares the name, direct
calls go to that one. Scripts and scheduled jobs that call a shared name
must use `zylos component exec <component> -- <name>`.

### Output and exit codes

Exec returns the command's stdout, stderr and exit code unchanged. Core's own
messages go to stderr on separate lines that start with `zylos-exec:`. After
a failure Core may append one line telling the agent to put input files in
the shared directory and pass only their filenames.

Exec uses these exit codes for its own failures:

| Code | Meaning |
|---|---|
| 69 | The command did not start: the service is stopped or not reachable, the shared directory was replaced, or (in Sandbox mode) the command was not found in the sandbox. Safe to retry |
| 75 | The component is being upgraded |
| 125 | Exec itself failed before starting (bad usage, component not installed, invalid `bin` entry, or a direct call to a name that several components declare) |
| 126 | The command could not be run (for example, its file could not be made executable) |
| 127 | The command was not found (Host mode) |
| 137 | Sandbox mode: the connection to the service dropped before the exit status arrived. The command may have partly run; check before retrying |

Avoid 69, 75 and 125 to 127 as your own
exit codes, and do not print lines starting with `zylos-exec:`. A command
killed by a signal exits with 128 + the signal number, so 137 can also mean
the command was killed with `SIGKILL`.

## What the component sees

| Path inside the sandbox | What it is | Access |
|---|---|---|
| `/zylos/component` (also `/zylos/.claude/skills/<name>`) | Your installed code and dependencies | read-only |
| `/zylos/data` (also `/zylos/components/<name>`) | Your data directory, `~/zylos/components/<name>/` on the host | read-write |
| `/home/component` (`HOME`) | By default memory-backed and lost when the sandbox exits; with persistence on, `~/zylos/components/<name>/sandbox-home/` on the host ([HOME](#home)) | read-write |
| `~/zylos/workspace/share/<name>/` (same path as on the host) | Shared directory; working directory of exec commands | read-write |
| `/tmp` | Private, memory-backed; lost when the sandbox exits (for the service sandbox, when the service stops) | read-write |
| `/zylos/.claude/skills/comm-bridge/scripts/` | Core's sandbox clients (`c4-receive.js`, `c4-send.js`, `c4-control.js`, `c4-db.js`, `c4-owner-notice.js`, `upgrade-request.js`, `c4-receive-options.json`) | read-only |
| `/zylos/.env`, `/zylos/environment.json` | Generated by Core: the granted variables, the proxy variables, `NODE_USE_ENV_PROXY`, `NO_PROXY`, `ZYLOS_COMPONENT`, `ZYLOS_SKILL_DIR` and `ZYLOS_DATA_DIR` ([Environment](#environment)); not the host's `.env` | read-only |
| `/zylos/runtime/bin/node` | The Node.js that Core uses | read-only |
| `/zylos/sock/` | Core's sockets for this run, including `dashboard.sock` ([Dashboard API](#dashboard-api)) | read-only |
| `/usr`, `/bin`, `/sbin`, `/lib*`, `/etc/ssl/certs` | System files | read-only |
| Everything else, including `/` | Sandbox root | read-only |

Nothing else from the host is mounted: not the host's `~/zylos/.env`, not
`~/zylos/.zylos/config.json`, not `c4.db`, not memory, not the rest of the
workspace, not other components, not `~/.ssh`, and not the Docker or PM2
sockets. From `/etc` only `/etc/ssl/certs` is mounted, so there is no
`/etc/resolv.conf`, `/etc/hosts`, `/etc/passwd` or `/etc/localtime`. The
owner can add extra directories in the Dashboard, but a component must not
depend on them.

The service's working directory is `/zylos/component`. Exec commands run in
the shared directory; `send.js` runs in `/zylos/component`.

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
this. In the sandbox, a path built as `path.join(HOME, 'zylos', ...)` points
inside the component's own home and misses its configuration.

- Never write into your code directory; it is read-only. Writing there, or
  anywhere on the read-only root, fails with `EROFS`. Logs, caches and state
  go under the data directory, scratch files under `/tmp`.
- Core writes the service's stdout and stderr to
  `~/zylos/components/<name>/logs/` in Sandbox mode, and in Host mode when
  it starts the service from `SKILL.md` `lifecycle.service`. A component
  whose own `ecosystem.config.cjs` sets other log files gets those in Host
  mode.

## HOME

In Sandbox mode `HOME` is `/home/component`. By default it is
memory-backed and is lost when the sandbox exits.

Declare `persistent_home: true` (a YAML boolean; any other value is
ignored) under `sandbox:` when the component, a CLI or an SDK has state
it must not lose and that state can be kept only in `HOME`. State that can
be pointed elsewhere belongs in the data directory
([COMPONENT-SPEC 2.3](../COMPONENT-SPEC.md#23-key-principles), principle 7):

```yaml
sandbox:
  persistent_home: true
```

`HOME` is then stored on the host at
`~/zylos/components/<name>/sandbox-home/` and survives restarts and
upgrades. Uninstall keeps it, like the rest of the data directory, unless
the owner removes the data directory (`zylos uninstall <name> --purge`, or
answering yes when asked).

- Core turns persistence on when it installs or moves the component into
  the sandbox and the manifest declares it, and when the component is
  upgraded in Sandbox mode to a version that declares it. An upgrade never
  turns it off, so removing the
  declaration later leaves persistence on.
- The owner can turn persistence on or off for each component in the
  Dashboard. Keep anything the component cannot rebuild (its own settings,
  state) in the data directory, not in `HOME`.
- `sandbox-home/` is inside your data directory, so the component also sees
  it at `/zylos/data/sandbox-home`. Code and hooks that list, clean or
  migrate the data directory must leave it alone.
- In Host mode `HOME` is the user's home. Do not build Zylos paths from it.

## Configuration and secrets

Your own `config.json` in the data directory works the same in both modes,
including secrets collected through `config.required` and the configure hook.
That is the place for anything the component needs.

Core's own configuration (`~/zylos/.zylos/config.json`, for example
`session_mode`) cannot be read in the sandbox. When code reads it, treat a
read failure the way Core does: assume the strict case. For controls that
means always passing `--group` (see
[agent-notifications.md](./agent-notifications.md#controls-must-name-their-target-session)).

A value that lives in the owner's `~/zylos/.env` reaches the sandbox only if
the owner granted it (`env`), as an environment variable and in the generated
`$ZYLOS_DIR/.env`.

`zylos component setup <name>` reruns configuration in the component's
current mode. It takes a JSON object on stdin whose keys are names declared
in `config.required` or `config.optional` and whose values are strings; with
no input it uses an empty object.

- With a `configure` hook, Core always runs the hook and passes it the
  object; Core does not write the values to `.env`. Merge the given keys
  into your configuration and keep the others. An empty object must change
  nothing.
- Without a `configure` hook, Core writes the given values to `~/zylos/.env`,
  replacing keys that already exist and keeping keys left out.
- Core then runs `post-install` again, so it must be safe to rerun.
- Setup does not restart the service. In Sandbox mode a changed `.env` value
  reaches the service and exec commands after the service restarts.

`zylos add --json` does not run setup for a component with
`config.required`; its output names `zylos component setup <name>` as the
next step.

## Environment

The sandbox does not inherit the host environment. The process gets:

- `ZYLOS_DIR=/zylos`, `ZYLOS_COMPONENT=<name>`, `ZYLOS_SKILL_DIR=/zylos/component`,
  `ZYLOS_DATA_DIR=/zylos/data`, `HOME=/home/component`,
  `PATH=/zylos/runtime/bin:/usr/bin:/bin`, `LC_ALL=C`;
- the proxy settings: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` (and lowercase)
  set to `http://127.0.0.1:18080`, `NODE_USE_ENV_PROXY=1`,
  `NO_PROXY` and `no_proxy` set to `localhost,127.0.0.1`;
- the granted `env` variables, depending on what runs:

| What runs | Granted variables |
|---|---|
| Dependency install (`npm ci` or `npm install` in the staging directory; [details](#lifecycle-hooks-and-dependency-install)) | None |
| C4 hooks (hook scripts the component declares and the owner approves, such as `session_start` and `before_send`) | None |
| The service, and commands run through `zylos component exec` | Values as of when the service started |
| Lifecycle hooks (`configure`, `post-install`, `pre-upgrade`, `post-upgrade`, `rollback`, `pre-uninstall`) | Values as of when the hook starts |

Core takes each granted value from the owner's `~/zylos/.env`, falling back
to the environment Core itself inherited. A value missing from both is
absent, for example one the owner has not yet approved or filled in during a
first install, so code and hooks must handle a missing value. Exec commands
share the service's values; a changed value reaches them after the service
restarts. C4 hooks get no `env` variables: read what they need from the data
directory.

Nothing else is set: there is no `NODE_ENV`, no `LANG`, no `TZ` and no
`USER`. Code that needs one of them must default it.

Core starts `lifecycle.service.entry` itself, with its own Node.js
(`node <entry>`), so the entry must be a Node.js script inside the component
directory. A sandboxed
component's `ecosystem.config.cjs` is not used, so do not rely on `env` (for
example `NODE_ENV=production`), `args` or `cwd` set there.

When Core stops or restarts a sandboxed service, it first waits for running
exec commands, then sends `SIGTERM`, and kills the sandbox about 5 seconds
after the stop began. Finish shutdown (flush state, close connections) well
within that time.

## Network

There is no direct network. Outbound HTTP and HTTPS go through Core's proxy at
`127.0.0.1:18080`, and only to domains the owner granted. Core checks the
domain and resolves it on the host:

- A rule is an exact host (`api.example.com`), `*.example.com` (subdomains
  only; it does not match `example.com` itself) or `*`.
- `localhost`, `*.localhost`, and hosts that resolve to private, loopback or
  link-local addresses are refused (`NON_PUBLIC_ADDRESS`), whatever the
  rules say. The owner cannot allow them. The one exception: when the owner
  routes the sandbox through an upstream proxy and turns on
  `network.proxyResolve`, that proxy resolves the listed names and Core does
  not see the address.
- A refused HTTPS request ends with a bare status on the proxy `CONNECT`; a
  plain-HTTP request gets the status with a JSON body such as
  `{"code":"SANDBOX_PERMISSION_DENIED"}`:

  | Status | Code | Meaning |
  |---|---|---|
  | `403` | `SANDBOX_PERMISSION_DENIED` | The domain is not granted. The owner can allow it in the Dashboard |
  | `403` | `NON_PUBLIC_ADDRESS` | Local or private address; cannot be allowed |
  | `429` | | Too many requests at once from this component; retry with backoff |
  | `502` | `DNS_RESOLUTION_FAILED`, other | The name did not resolve, or the connection failed |

  Refusals appear in `zylos sandbox denied`, DNS failures in
  `zylos sandbox network-errors`.

Node's built-in `fetch` and `http(s)` use the proxy because
`NODE_USE_ENV_PROXY=1` is set (Core requires Node.js 22.21+, 24.5+ or 25+
for the sandbox). A library that ignores the proxy variables (some WebSocket
clients, raw `net` sockets) must be given the proxy explicitly, or its
connections fail.

Host services cannot be reached from the sandbox, including host `localhost`
ports, Caddy, and other components. A port the component listens on stays
inside the sandbox.

### Public web routes

To serve a public web route from a sandboxed component, declare it in
`SKILL.md` under `http_routes` with `path: /<component-name>/*`, and request
the route prefix (for example, `/my-component`) in
`sandbox.public_web.routes`. The owner approves it on the install card,
upgrade approval, or later in the Dashboard. Once the component runs with the
grant, Caddy forwards requests on that route into the sandbox through Core.

Public routes must be at `/<component-name>` or below it and must avoid
Core's reserved paths and overlaps with other components' routes. In the
sandbox Core forwards only:

- `reverse_proxy` routes whose path a granted route covers;
- with a `target` that has a port, and a literal `strip_prefix` (if any)
  that covers the path.

Requests arrive inside the sandbox at `127.0.0.1:<port>`: the `target` port,
or a custom port the owner set for the route. The service must listen on
`127.0.0.1` at the port it is configured with. All forwarded routes must use
the same port; if they do not, none of them is served. Routes without a grant
are not forwarded.

### Dashboard API

The Dashboard API serves the actions in the component's effective grants
(`dashboard_api`; see the table above for what applies in each mode), in
both modes. Reach it through the Unix socket `$ZYLOS_DIR/sock/dashboard.sock`
and send the header `X-Zylos-Component: <your component name>`. Write the
name as a constant in your code: Core starts your service with
`ZYLOS_COMPONENT` set, but commands the agent runs through exec on the host
inherit the agent's environment and may not have it.

```bash
curl --unix-socket "${ZYLOS_DIR:-$HOME/zylos}/sock/dashboard.sock" \
  -H 'X-Zylos-Component: my-component' http://localhost/api/groups/counts
```

- Host mode: Core applies the grants of the component the header names. Some
  actions, such as inference, are accepted only from the component's own PM2
  service process; see
  [inference.md](./inference.md#where-to-call).
- Sandbox mode: the socket belongs to the sandbox gateway, which identifies
  the component itself and replaces the header. Inside the sandbox
  `http://127.0.0.1:18765` reaches the same socket; that port exists only in
  the sandbox, so do not use it on the host.
- While Core installs your npm dependencies, the sandbox has neither the
  socket nor port 18765. Do not call the Dashboard API from install scripts.
- If Dashboard cannot create the host socket at startup, it logs a line and
  keeps running without it. Treat a failed connection as "Dashboard API
  unavailable" and keep the component's core function working.
- Model calls use this route; see [inference.md](./inference.md).

## C4 inside the sandbox

The C4 clients are at the usual path under `ZYLOS_DIR`, so code that resolves
them as above needs no change. They are for your component's code; the agent
never runs them (it sends with the host's `c4-send.js`, and Core then runs
your `scripts/send.js`; see [Outbound attachments](#outbound-attachments)).
They forward to Core on the host, which acts only as this component and
applies these limits:

| Client | What works | What is refused or ignored |
|---|---|---|
| `c4-receive.js` | Your own channel (`--channel <name>`, or no channel with `--no-reply`); `--endpoint`, `--content`, `--priority`, `--no-reply`, `--require-idle`, `--json` | Another channel or `--core-source`: `CROSS_CHANNEL_FORBIDDEN`. `--session-group` is dropped: Core asks your `scripts/session-group.js` for the endpoint's group, so it must match what the receiver would pass |
| `c4-send.js` | Your own channel, if the profile's `messaging.outboundChannels` includes it (the default) | Any other channel: `CROSS_CHANNEL_FORBIDDEN` |
| `c4-db.js` | `namespace get\|ensure <own component>` and `session-group <own component> [--session-group <local group>]`, with `--json`. No profile permission needed. Output and exit codes are the host's. Lookups count against the component's host requests (8 running, 16 queued; more fail with `SANDBOX_RPC_LIMIT`) | Another component: `CROSS_CHANNEL_FORBIDDEN`. `namespace register` and every other command: `INVALID_ARGS` before any request. The database file is not mounted |
| `c4-control.js` | `enqueue --content <text> --group <own group>` with `--no-ack-suffix` or `--ack-deadline <1-3600>`, and `--json`. Needs the owner's grant: profile `control.allowActions` contains `enqueue` (empty by default) | `get`, `ack`, `expire`, the host-only options and an empty `--content`: `INVALID_ARGS` before any request. `--priority` is accepted and ignored (always 3). A group that is not yours: `CROSS_CHANNEL_FORBIDDEN` |
| `c4-owner-notice.js` | Text on stdin, no arguments (at most 64 KiB): Core sends it to the owner's alert target (`alert_target`), headed "Component notice from <name>". No grant needed. Also available on the host, where it needs `ZYLOS_COMPONENT`: Core sets it for your service, not for commands run through exec | Arguments, empty text or a TTY stdin: `INVALID_ARGS`. On failure it prints the code to stderr and exits 1 |
| `upgrade-request.js` | No arguments: asks Core to upgrade this component. Prints `{"ok":true,"name":...,"opId":...,"phase":"preparing"}`. Needs the owner's auto-upgrade grant. Also available on the host | Without the grant: `AUTO_UPGRADE_DISABLED`. Prints `{"ok":false,"code":...}` and exits 1 |

"Own group" for a control means, in multi-session mode: a full group name in
your component's namespace, not `origin`, that already has a session record.
A group currently hosted by another group is refused unless the owner lists
it in the profile's `control.hostedTargets` and the instance is explicitly in
multi-session mode; the control then goes to the hosting group. A
conversation whose session has never been created cannot receive a sandbox
control yet; send an ordinary message instead. When the
instance is explicitly in single-session mode, `origin` and any group in your
namespace are accepted, and the control goes to `origin`. If Core cannot read
the session mode, the multi-session rules apply. Always pass the full group name. Get it
with the lookup in [communication.md](./communication.md#full-group-names);
it runs unchanged in the sandbox. The result does not change, so look it up once and keep it.

When the host refuses a request, the client exits 1. Without `--json` it
prints `Sandbox host request failed (<status> <code>)` (or
`Error [<code>]: ...` from `c4-control.js` and `c4-db.js`); with `--json`,
`c4-receive.js`, `c4-control.js` and `c4-db.js` print
`{"ok":false,"error":{"code":...}}`. Log the code.

| Code | Meaning | What to do |
|---|---|---|
| `SANDBOX_PERMISSION_DENIED` | The profile does not grant this (domain, `control` enqueue, outbound channel, Dashboard action) | Document the grant the owner must give; do not retry in a loop |
| `CROSS_CHANNEL_FORBIDDEN` | Another component's channel or group, `origin` (multi-session mode), a group with no session yet, or a hosted group not in `control.hostedTargets` | Fix the target; use an ordinary message or `c4-owner-notice.js` for `origin`-type notices |
| `CONTROL_ACTION_FORBIDDEN` | Control content that is only whitespace or starts with `[KEYSTROKE]` | Send plain notices only |
| `INVALID_ARGS` | An option the sandbox client does not accept, or a bad value | Pass only the options listed above |
| `ACK_DEADLINE_REQUIRED` | A control keeps the ack suffix without `--ack-deadline` | Pass `--ack-deadline` or `--no-ack-suffix` |
| `SANDBOX_POLICY_CHANGED` | The owner withdrew the grant while the request was running | Same as `SANDBOX_PERMISSION_DENIED` |
| `SANDBOX_SUSPENDED`, `SANDBOX_RUN_UNVERIFIED` | This run is being stopped, or Core can no longer verify it | Stop calling C4; Core restarts or stops the component |
| `SANDBOX_GATEWAY_UNAVAILABLE`, `SANDBOX_RPC_LIMIT`, `SANDBOX_RPC_FAILED` | Core's gateway is down, busy, or the host command failed | Retry later with backoff |

### Inbound attachments

A communication component saves received files under its data directory's
`media/` and reports them in the message it passes to `c4-receive.js`. In
the sandbox the path it writes is a sandbox path (`/zylos/data/media/...`),
which the agent cannot read on the host, so Core translates it to the host
path. Core translates only:

- `---- file:` and `---- image:` entries after the last `</current-message>`
  closing tag, as `formatMessage()` in the scaffold writes them;
- paths under this component's own `/zylos/data/` or
  `/zylos/components/<name>/` that resolve to a regular file under `media/`
  (no symlinks, no hard links).

Put the user's text between `<current-message>` and `</current-message>` and
the attachment entries after it. A message without the closing tag is passed
through unchanged and its attachment paths stay unreadable for the agent; no
error is reported. Save each attachment as a regular file anywhere under
`media/` (subdirectories are fine). Core replaces any other attachment entry
in that part of the message (a symlink, a hard link, a file outside
`media/`) with:

```
---- attachment rejected: not a file in the component's media directory
```

### Outbound attachments

The agent does not run `send.js`; it sends with the host's `c4-send.js`, and
Core runs your `send.js`. When the agent sends a file, Core checks it on the
host, copies it into `.c4-outbound/<id>/` under your data directory, and
gives `send.js` the sandbox path `/zylos/data/.c4-outbound/<id>/<filename>`.
Core deletes the copy about an hour later, or at once if the send fails. In
Sandbox mode
`send.js` runs inside the running service sandbox through the exec bridge, in
`/zylos/component`, with the service's `env` values:

- read attachments from the path in the packet; do not assume a host path;
- do not move, keep or clean `.c4-outbound/`; Core manages it;
- sending fails while the service is stopped, so report a failed send with a
  non-zero exit.

## Lifecycle hooks and dependency install

In Sandbox mode, `configure`, `post-install`, `pre-upgrade`, `post-upgrade`,
`rollback` and `pre-uninstall` run in a temporary sandbox with the same
mounts as the service, and the granted variables as of when the hook starts
([Environment](#environment)). C4 hooks also run in a temporary sandbox with
the same mounts, but with no `env` variables.

- The `zylos` command is not usable there (a `zylos` file may exist under
  `/usr/bin`, but it cannot reach Core). Never run it from a hook, for
  example `zylos --version` to check the Core version. Declare the minimum
  Core version in `SKILL.md` `engines.zylos` instead
  ([COMPONENT-SPEC.md 3.1.1](../COMPONENT-SPEC.md#311-minimum-core-version-engineszylos)).
  Older Core ignores that field.
- `pre-upgrade` runs from the staged new version mounted at
  `/zylos/component`.
- `rollback` is the new version's hook. Core runs it when an upgrade fails
  after it has started replacing the old version (in Sandbox mode: when
  `post-upgrade` fails or the upgraded service does not stay up), before it
  restores the old version. It may run although `post-upgrade` never did.
- Time limits: `configure` 30 seconds; `pre-upgrade`, `post-upgrade` and
  `rollback` 60 seconds each. After an upgrade the service must keep running
  for 5 seconds within 30 seconds, or the upgrade is rolled back.
- Core runs every lifecycle hook as `node <script>`, in both modes, so each
  hook must be a Node.js script; a shell script fails.
- Write hook paths and the service `entry` relative to the component
  directory without `./` (`hooks/post-install.js`), pointing at a regular
  file, not a symlink. Sandbox upgrades refuse `./hooks/post-install.js` with
  `INVALID_UPGRADE_SCRIPT`.
- The hook rules in [COMPONENT-SPEC.md](../COMPONENT-SPEC.md#5-hooks-specification)
  apply unchanged.

Dependencies are installed in a separate temporary sandbox before any hook:

- Core runs `npm ci` when the package has a `package-lock.json`, otherwise
  `npm install --no-package-lock`, always with `--omit=dev`, within 300
  seconds. Put everything the component needs at run time in
  `dependencies`. `devDependencies` are not installed, so publish built
  output instead of building during install.
- Dependency install scripts (such as `postinstall`) run inside this
  sandbox.
- It mounts only the staging directory (writable, the working directory).
  `HOME` and the npm cache are in `/tmp`. There is no data directory, no
  persistent `HOME`, no shared directory and no `env` variable.
- Network reaches only Core's npm registry and the domains the owner
  granted. A package whose install script downloads from elsewhere (for
  example native binaries from GitHub) fails unless you either list those
  hosts in `domains` or bundle the files in the published package.
- Install scripts must not prompt.
- After install the staging directory becomes the code directory, so do not
  record absolute paths during install.

## Do not detect the sandbox

Core sets no marker for it. On the host, Core also sets `ZYLOS_COMPONENT`
for your service, and `ZYLOS_COMPONENT` / `ZYLOS_*_DIR` for some hooks. Do not
branch on these variables, on `HOME`, on `/zylos` existing, or on a failed
host read. Instead write the one behavior that is
right in both modes:

- resolve paths from `ZYLOS_DIR`;
- resolve user files against the working directory, your own files from the
  code location;
- pass `c4-control.js` only the options the sandbox accepts (they mean the same
  on the host), and do not depend on `c4-control.js get`;
- reach the Dashboard API through `$ZYLOS_DIR/sock/dashboard.sock`;
- treat an unreadable Core file as the strict case, the way Core does;
- handle a refused request by logging its code.

## Known limits

- **Symlinks in writable directories.** The agent reads and writes the
  shared directory on the host, and Core does not stop it from following
  symlinks there. Never create symlinks in the shared directory, the data
  directory (including `media/`) or `HOME`; write regular files.
- **Programs from other components.** Programs that other components install
  on the host are not in the sandbox, for example `~/zylos/bin/transcribe`
  from voice-asr. A component that looks for such a program finds it missing
  and must behave as if that feature is not installed (for voice messages:
  tell the sender to send text). Components already installed in Host mode
  keep it; an owner who needs it can move the component back to the host.
  Voice transcription for sandboxed components is tracked in
  [zylos-core#2240](https://github.com/zylos-ai/zylos-core/issues/2240).
- **Files left in the shared directory** stay readable by the running
  service until someone deletes them. Do not treat them as private, and do
  not rely on them staying there. Uninstalling the component, even with
  `--purge`, does not delete the shared directory.
- **Resources.** v1 limits only time, not CPU or memory.

## Testing

On a test instance, not a production one (Linux with bubblewrap and
unprivileged user namespaces, Node.js 22.21+, 24.5+ or 25+):

```bash
zylos add <name> --sandbox           # Sandbox mode; review the preview
zylos add <name> --sandbox --approve <digest>   # install what the preview showed
zylos list                           # shows each component's install mode
zylos component exec <name> -- <bin-command> ...   # each documented command
printf '%s\n' '{}' | zylos component setup <name>   # rerun configuration; must keep the existing configuration
zylos sandbox status
zylos sandbox profile <name>         # what was granted
zylos sandbox denied                 # requests the sandbox refused
zylos sandbox network-errors         # DNS failures
```

Other owner commands you may need while testing: `zylos sandbox disable
<name>` and `zylos sandbox enable <name>` (move to the host and back),
`zylos sandbox upgrade-status <name>` and `zylos sandbox upgrade-approve
<name> <opId> [--decline <id>]...` (sandboxed upgrades), and
`zylos sandbox grant <id>` (allow a refused request).

Then install it in Host mode (`zylos add <name> --host` on a clean instance,
or move it back to the host in the Dashboard) and run the same commands.
Without flags, `zylos add <name>` must pick the mode you expect.

Read the service logs in `~/zylos/components/<name>/logs/`.

## Acceptance

- No path in code or hooks is built from `HOME` or `os.homedir()` without
  `ZYLOS_DIR` first.
- State the component, a CLI or an SDK must keep across runs is still
  there after a service restart in Sandbox mode: kept in the data
  directory, or, when it can be kept only in `HOME`, with
  `persistent_home: true` declared in `SKILL.md`.
- The component works in Sandbox mode and in Host mode; in both, it reads its
  config, writes its data, and its C4 calls succeed.
- Every agent command in `SKILL.md` is a `bin` entry, documented by its
  name only, the same in both modes, without exec, the mode or file
  locations.
- Commands work with the shared directory as the working directory, do not
  prompt, and do not use exec's exit codes (69, 75, 125 to 127) for their own
  errors.
- Inbound attachments are regular files under `media/`, listed after
  `</current-message>`; the agent can open them in Sandbox mode.
- Install and hooks need no network beyond the npm registry and the granted
  domains, and never call `zylos`.
- The service entry and every hook are Node.js scripts inside the component
  directory, with the service entry and hook paths written without `./`.
- `zylos component setup <name>` with an empty object leaves the
  configuration unchanged.
- `SKILL.md` gives the agent no path to the component's own files; every
  command goes through a `bin` name.
- `zylos sandbox denied` shows nothing the component needs for its core
  function; every refusal it does show is documented as an optional grant.
- Every access the component needs is in `SKILL.md` `sandbox:`, or, where
  `SKILL.md` cannot express it, in the README's "Sandbox" section.
