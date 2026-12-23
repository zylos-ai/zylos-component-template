---
name: {{COMPONENT_NAME}}
version: 0.1.0
description: >
  {{COMPONENT_DESCRIPTION}}. Use when ...
  (Include trigger patterns: what user requests should activate this component.
  Keep it within about 400 bytes; config paths and command details go in the body.)
type: {{COMPONENT_TYPE}}  # communication | capability | utility | provider

# Minimum Zylos Core version, checked by Core 1.3.0+ on install and upgrade
# (older Core ignores it). Only a quoted ">=x.y.z" is accepted. Keep it at
# the top level. Hooks must not run `zylos --version` for this.
# engines:
#   zylos: ">=1.3.0"

lifecycle:
  npm: true
  service:
    type: pm2
    name: zylos-{{COMPONENT_NAME}}
    entry: src/index.js
  data_dir: ~/zylos/components/{{COMPONENT_NAME}}
  hooks:
    configure: hooks/configure.js
    post-install: hooks/post-install.js
    pre-upgrade: hooks/pre-upgrade.js
    post-upgrade: hooks/post-upgrade.js
  preserve:
    - config.json
    - data/

# For HTTP services exposed through Zylos Caddy, prefer a root-internal app:
# - The component listens on localhost and serves internal routes at /.
# - Caddy exposes it at /{{COMPONENT_NAME}}/*, strips that prefix, and forwards
#   X-Forwarded-Prefix. Browser URLs should be relative by default and should
#   use X-Forwarded-Prefix when present.
# http_routes:
#   - path: /{{COMPONENT_NAME}}/*
#     type: reverse_proxy
#     target: localhost:3000
#     strip_prefix: /{{COMPONENT_NAME}}

# Component sandbox (Core 1.1.0+): access to request from the owner when the
# component runs sandboxed. Requests are shown at install, never auto-granted.
# Ask only for what the component uses. See references/sandbox.md in
# zylos-component-template.
# sandbox:
#   env: [{{COMPONENT_NAME_UPPER}}_API_BASE]   # names from the owner's ~/zylos/.env
#   domains: [api.example.com]
#   dashboard_api:
#     - action: groups.read
#       scope: own_channel

# Communication components only (delete both blocks for other types):
# Core delivers each outbound message to scripts/send.js as a JSON packet on
# stdin, and files sent by the agent arrive in that packet as native
# attachments. Keep c4_capabilities at the top level, never inside c4: (older
# Core rejects unknown keys under c4: and ignores c4_capabilities).
c4:
  delivery: stdin
c4_capabilities:
  attachments: true

upgrade:
  repo: zylos-ai/zylos-{{COMPONENT_NAME}}
  branch: main

config:
  required:
    # Values are collected by zylos and passed to lifecycle.hooks.configure as stdin JSON.
    # The configure hook decides how to store them in config.json.
    # - name: {{COMPONENT_NAME_UPPER}}_API_KEY
    #   description: API key for {{COMPONENT_NAME}}
    #   sensitive: true
  optional:
    # - name: {{COMPONENT_NAME_UPPER}}_DEBUG
    #   description: Enable debug mode
    #   default: "false"

dependencies: []
---

# {{COMPONENT_TITLE}}

```bash
# Example usage commands here
```

Run `node ~/zylos/.claude/skills/{{COMPONENT_NAME}}/scripts/<script>.js --help` for all options.

<!-- Communication components only (delete for other types). -->
## Sending Files

Send images and files per the comm-bridge rules; they arrive as native
attachments together with the message text.

<!-- Communication components: document your own partitioning (delete for other types).
     The rows below are only an example.

## Session Groups (multi-session Core)

| Conversation | Session group | Example |
|---|---|---|
| Private chat | `dm-<id>` | `dm-12345` |
| Group | `group-<chat id>` | `group-67890` |

Look up the group for a reply endpoint (empty output means the overall group;
exits 1 on an invalid endpoint):

```bash
node ~/zylos/.claude/skills/{{COMPONENT_NAME}}/scripts/session-group.js "<endpoint>"
```
-->
