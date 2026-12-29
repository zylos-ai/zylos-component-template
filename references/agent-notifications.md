# Notifying the Agent

Applies to every component type (communication, capability, utility) that tells
the agent something on its own initiative: a status change, a reminder, an
instruction to act. Replies to user messages are covered by
[communication.md](./communication.md).

Source of truth: zylos-core `skills/comm-bridge/references/c4-receive.md` and
`skills/comm-bridge/references/c4-control.md`.

## Ordinary message or control

Ask one question: **should this notice become part of the agent's memory?**

| Answer | Send it as | Why |
|---|---|---|
| Yes: something the agent should remember later (for example, the owner changed) | Ordinary message, `c4-receive.js` | Memory Sync reads conversation records |
| No: a one-time operational prompt (for example, "check unread messages in this chat", "stop the current step") | Control, `c4-control.js enqueue` | Controls are not conversation records and Memory Sync never reads them |

## Ordinary messages without a reply address

A notice that nobody replies to does not need a reply address. Call
`c4-receive.js` with `--no-reply` and no `--channel`; Core files it under the
`system` channel, and in multi-session mode it goes to the `origin` session.
The scheduler sends its notices this way.

```javascript
import { execFile } from 'node:child_process';
import { getC4ReceivePath } from './lib/c4.js';

execFile(process.execPath,
  [getC4ReceivePath(), '--no-reply', '--json', '--content', '[My Component] Owner changed to alice'],
  (err, stdout) => { /* parse the JSON result; on rejection log the code */ });
```

## Controls must name their target session

Once `<ZYLOS_DIR>/.zylos/config.json` contains `session_mode` (multi mode, or
single mode after migration), Core rejects a control without `--group` with
`CONTROL_TARGET_REQUIRED` and queues nothing. Core treats a config it cannot
read the same way, and in the [component sandbox](./sandbox.md) the config is
not visible and `--group` is always required. So pass `--group` unless the
config is readable and has no `session_mode`; only such an install accepts a
control without `--group`, and you do not pass it there. Read the config at
send time, not once at startup: the owner can switch modes while the component
runs.

**Which session.** A control goes to the session it relates to, because a
control usually only makes sense in one specific conversation:

- browser-remote's Escape interrupt goes to the session the user is
  interrupting;
- openmax's "unread DM" reminder goes to the session of that DM.

Use `origin` only for a notice that genuinely belongs to no session. In
Sandbox mode a control to `origin` is accepted only when the instance is
explicitly in single-session mode, and it still needs the `enqueue` grant (see
[sandbox.md](./sandbox.md#c4-inside-the-sandbox)). A notice that belongs
to no session is usually better as an ordinary message without a reply
address (above), which works in both places. In single mode after migration
the only target is `origin`.

**Full group name.** Resolve the [full group name](./communication.md#full-group-names)
before passing it to `--group`: run `c4-db.js namespace ensure <component>`
once, then `c4-db.js session-group <component> --session-group <local group>`.
Do not use `namespace get`, and do not build the name from the component name:
Core may assign a different namespace. The same commands work on the host and
in the [component sandbox](./sandbox.md#c4-inside-the-sandbox).

**Acknowledgement deadline.** A targeted control that keeps the ack suffix must
pass `--ack-deadline <seconds>`; otherwise Core rejects it with
`ACK_DEADLINE_REQUIRED`. Use `--no-ack-suffix` only for clean slash commands.
Keep the deadline at 3600 seconds or less: the sandbox accepts 1–3600.

**Options that work in both places.** The sandbox `c4-control.js` accepts only
`enqueue` with `--content`, `--group`, `--no-ack-suffix`, `--ack-deadline`,
`--priority` (ignored there: always 3) and `--json`. Use only these, and the
same call runs on the host and in the sandbox. A sandboxed component also needs
the owner to grant `control.allowActions: ["enqueue"]` in its profile; see
[sandbox.md](./sandbox.md#c4-inside-the-sandbox).

**Delivery is not guaranteed.** Controls are delivered only to a running
session. A control for a session that is not running stays pending until that
session next starts, and that start marks it `timeout` without delivering it.
Do not assume a control arrived. If the outcome matters, send an ordinary
message instead; `c4-control.js get --id <id>` exists only on the host.

```javascript
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { getC4ReceivePath } from './lib/c4.js';

const zylosDir = process.env.ZYLOS_DIR || path.join(os.homedir(), 'zylos');

// Same rule as Core: a target is optional only when the config is readable
// and has no session_mode.
function controlNeedsGroup() {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(zylosDir, '.zylos/config.json'), 'utf8'));
    return Object.hasOwn(config, 'session_mode');
  } catch {
    return true;
  }
}

const args = [path.join(path.dirname(getC4ReceivePath()), 'c4-control.js'), 'enqueue',
  '--content', '[My Component] New unread messages in this chat; check them.',
  '--ack-deadline', '600', '--json'];
if (controlNeedsGroup()) args.push('--group', fullGroupName);
execFile(process.execPath, args, (err, stdout, stderr) => { /* log rejections with their code */ });
```

## Acceptance

- Every `c4-control.js enqueue` call passes `--group`, with the session the
  control relates to, unless the config is readable and has no `session_mode`.
- Controls use only the options the sandbox client accepts, with
  `--ack-deadline` of at most 3600, and nothing depends on `c4-control.js get`.
- On a multi-session test instance, each control appears in `control_queue`
  under the intended `session_group`, and no call fails with
  `CONTROL_TARGET_REQUIRED` or `ACK_DEADLINE_REQUIRED` in the component's logs.
- Notices the agent must remember arrive as conversation records, not controls.
