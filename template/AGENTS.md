# AGENTS.md — zylos-{{COMPONENT_NAME}} engineering conventions

This file binds every agent (Claude, Codex, or any other) that develops,
reviews, or releases in this repository. CLAUDE.md points here. Extend it
with component-specific rules as the project grows, but do not remove the
Release Process section below.

## Project Conventions

- **ESM only** — `import`/`export`, never `require()`. `"type": "module"` in package.json
- **Node.js 20+** — Minimum runtime version
- **Conventional commits** — `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`
- **All config in `~/zylos/components/{{COMPONENT_NAME}}/config.json`** — never committed; code is disposable, data is permanent
- **Paths from `ZYLOS_DIR`** — build every Zylos path from `process.env.ZYLOS_DIR` (fallback `~/zylos`), never from `HOME` alone: in the component sandbox `ZYLOS_DIR` is `/zylos` and `HOME` is the component's own home (`/home/component`), not the owner's. See [Running in the Component Sandbox](https://github.com/zylos-ai/zylos-component-template/blob/main/references/sandbox.md)
- **English for code** — Comments, commit messages, PR descriptions, documentation

## Release Process (hard gate)

Version bumps happen **only in a dedicated release PR** — feature PRs carry
source + tests + CHANGELOG entries under `## [Unreleased]`, never a version
change. The release PR must update **all four files in the same commit**:

1. **`package.json`** — Bump `version`
2. **`package-lock.json`** — Run `npm install` after bumping package.json to sync the lock file
3. **`SKILL.md`** — Update `version` in the YAML frontmatter to match. zylos-core registers the installed version from this field and uses it to decide upgrades; a stale value causes repeated upgrade prompts
4. **`CHANGELOG.md`** — Convert the `## [Unreleased]` section into a `## [X.Y.Z] - YYYY-MM-DD` entry ([Keep a Changelog](https://keepachangelog.com/en/1.0.0/) format)

Version bump commit message: `chore: bump version to X.Y.Z`

After merge, create a GitHub Release with tag `vX.Y.Z` from the merge commit.

Machine gate vs process gate: `test/release-consistency.test.js` enforces the
**final-tree** half of this rule only — the suite fails whenever the four
version faces disagree in the working tree. The dedicated-release-PR and
same-commit requirements are process gates, guaranteed by the release flow
and review, not provable by this test. Keep the test passing and keep its
negative controls intact — a gate that cannot fail proves nothing.

## Testing

- All test files must end in `.test.js`. Put helper scripts and fixtures in
  `test/helpers/` or `test/fixtures/`, without the `.test.js` suffix
- `npm test` and other test commands must explicitly match test files. The
  scaffold uses `node --test test/*.test.js` (shell expansion, compatible with
  Node.js 20). Extend the matching rules to cover subdirectories when adding
  nested tests. Do not rely on bare `node --test` discovery: it also runs helper
  `.js` files under `test/` as tests
- The release-consistency gate (above) ships with the scaffold and must stay
- When a test guards specific logic, prove it can fail: temporarily break the
  guarded behavior (a known-bad mutant), confirm the test goes red, restore it
- **Tests never ship to users.** zylos installs components from the GitHub
  source archive, and `.gitattributes` marks `test/` (plus any `__tests__/` or
  `*.test.js`) `export-ignore`, so tests and fixtures are left out. Users' security
  scanners must not find fake tokens or mock binaries in an installed
  component. Keep that file; do not remove its rules
- Put all tests, helpers and fixtures under `test/`. Runtime code (`src/`,
  `scripts/`, `hooks/`) must never import, spawn or read anything in it; only
  `npm test` and dev tooling may
- After adding or moving test files, check the archive:
  `git archive HEAD | tar -t | grep -E '(^|/)(test|__tests__)/|\.test\.js$'`
  must print nothing
