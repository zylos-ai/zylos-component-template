import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_ATTACHMENTS, runSend } from '../src/lib/outbound.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempFiles(t, count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outbound-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return Array.from({ length: count }, (_, i) => {
    const file = path.join(dir, `file-${i}.png`);
    fs.writeFileSync(file, 'x');
    return { kind: i % 2 ? 'file' : 'image', path: file, name: `original-${i}.png` };
  });
}

function packet(fields = {}) {
  return JSON.stringify({ version: 1, c4_id: 7, channel: 'example', endpoint_id: 'chat-1',
    session_group: 'example:chat-1', content: 'Here it is', ...fields });
}

/** Run the real entry point with a platform that records every call. */
async function run({ argv = [], stdin }) {
  const calls = [];
  const record = name => async (...args) => { calls.push([name, ...args]); };
  let errors = '';
  const code = await runSend({
    argv,
    readStdin: () => stdin,
    platform: { sendText: record('sendText'), sendMedia: record('sendMedia'), sendWithAttachments: record('sendWithAttachments') },
    stderr: { write: text => { errors += text; } },
  });
  return { code, calls, errors };
}

test('body and one image go out as one native message', async t => {
  const files = tempFiles(t, 1);
  const result = await run({ stdin: packet({ attachments: files }) });
  assert.equal(result.code, 0);
  assert.deepEqual(result.calls, [['sendWithAttachments', 'chat-1', 'Here it is', files]]);
});

test('files with an empty body send no text message', async t => {
  const files = tempFiles(t, 3);
  const result = await run({ stdin: packet({ content: '', attachments: files }) });
  assert.equal(result.code, 0);
  assert.deepEqual(result.calls, [['sendWithAttachments', 'chat-1', '', files]]);
});

test('accepts up to the attachment limit and rejects more or none', async t => {
  const files = tempFiles(t, MAX_ATTACHMENTS + 1);
  const full = await run({ stdin: packet({ attachments: files.slice(0, MAX_ATTACHMENTS) }) });
  assert.equal(full.code, 0);
  assert.equal(full.calls[0][3].length, MAX_ATTACHMENTS);
  for (const attachments of [files, []]) {
    const result = await run({ stdin: packet({ attachments }) });
    assert.equal(result.code, 1);
    assert.deepEqual(result.calls, []);
  }
});

test('a missing or unreadable file fails before anything is sent', async t => {
  const files = tempFiles(t, 2);
  const missing = [files[0], { ...files[1], path: `${files[1].path}.gone` }];
  const result = await run({ stdin: packet({ attachments: missing }) });
  assert.equal(result.code, 1);
  assert.deepEqual(result.calls, []);
  assert.match(result.errors, /cannot be read/);

  const directory = [{ ...files[0], path: path.dirname(files[0].path) }];
  assert.deepEqual((await run({ stdin: packet({ attachments: directory }) })).calls, []);

  if (process.getuid?.() === 0) return t.diagnostic('running as root: unreadable-file case skipped');
  fs.chmodSync(files[1].path, 0o000);
  const unreadable = await run({ stdin: packet({ attachments: files }) });
  assert.equal(unreadable.code, 1);
  assert.deepEqual(unreadable.calls, []);
});

test('rejects malformed attachment entries and unknown packet versions', async t => {
  const [file] = tempFiles(t, 1);
  for (const stdin of [
    packet({ attachments: [{ ...file, kind: 'video' }] }),
    packet({ attachments: [{ ...file, path: 'relative.png' }] }),
    packet({ attachments: [{ ...file, name: '' }] }),
    packet({ attachments: [{ ...file, name: '../escape.png' }] }),
    packet({ attachments: file }),
    packet({ version: 2 }),
    packet({ content: null }),
    'not json',
  ]) {
    const result = await run({ stdin });
    assert.equal(result.code, 1, stdin);
    assert.deepEqual(result.calls, []);
  }
});

test('a packet without attachments behaves like argv input', async () => {
  assert.deepEqual((await run({ stdin: packet() })).calls, [['sendText', 'chat-1', 'Here it is']]);
  assert.deepEqual((await run({ argv: ['chat-1', 'Here', 'it', 'is'] })).calls, [['sendText', 'chat-1', 'Here it is']]);
  assert.deepEqual((await run({ stdin: packet({ endpoint_id: null }) })).calls, [['sendText', null, 'Here it is']]);

  const media = [['sendMedia', 'chat-1', 'image', '/tmp/a.png']];
  assert.deepEqual((await run({ stdin: packet({ content: '[MEDIA:image]/tmp/a.png' }) })).calls, media);
  assert.deepEqual((await run({ argv: ['chat-1', '[MEDIA:image]/tmp/a.png'] })).calls, media);
});

test('send.js reads the packet from stdin when given no arguments', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/send.js')],
    { input: packet({ version: 2 }), encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unsupported delivery packet version/);
});

test('SKILL.md declares stdin delivery and attachments at the top level and never shows --attach', () => {
  const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/)[1];
  assert.match(frontmatter, /^c4:\n {2}delivery: stdin$/m);
  assert.match(frontmatter, /^c4_capabilities:\n {2}attachments: true$/m);
  assert.doesNotMatch(skill, /--attach/);
});
