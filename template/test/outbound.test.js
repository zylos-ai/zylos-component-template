import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_ATTACHMENTS, runSend, withinDirectories } from '../src/lib/outbound.js';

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

/**
 * Run the real entry point with a platform that records every call.
 * `allow` is the attachment policy (allow all by default; null for none).
 */
async function run({ argv = [], stdin, allow = () => true }) {
  const calls = [];
  const record = name => async (...args) => { calls.push([name, ...args]); };
  const platform = { sendText: record('sendText'), sendMedia: record('sendMedia'), sendWithAttachments: record('sendWithAttachments') };
  if (allow) platform.allowAttachment = allow;
  let errors = '';
  const code = await runSend({ argv, readStdin: () => stdin, platform, stderr: { write: text => { errors += text; } } });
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

test('without allowAttachment every attachment is allowed and the file check still runs', async t => {
  const files = tempFiles(t, 2);
  const allowed = await run({ stdin: packet({ attachments: files }), allow: null });
  assert.equal(allowed.code, 0);
  assert.deepEqual(allowed.calls, [['sendWithAttachments', 'chat-1', 'Here it is', files]]);
  const missing = await run({ stdin: packet({ attachments: [{ ...files[0], path: `${files[0].path}.gone` }] }), allow: null });
  assert.equal(missing.code, 1);
  assert.deepEqual(missing.calls, []);
  assert.match(missing.errors, /cannot be read/);
});

test('a provided policy must answer exactly true, and is asked before any file check', async t => {
  const [file] = tempFiles(t, 1);
  const missing = { ...file, path: `${file.path}.gone` };
  for (const allow of [() => 'yes', async () => 1, () => false, 'not a function']) {
    const result = await run({ stdin: packet({ attachments: [missing] }), allow });
    assert.equal(result.code, 1);
    assert.deepEqual(result.calls, []);
    assert.doesNotMatch(result.errors, /cannot be read/);
    assert.match(result.errors, /not allowed|must be a function/);
  }
});

test('the policy sees every attachment and one denial stops the send before any file check', async t => {
  const files = tempFiles(t, 2);
  const asked = [];
  const missingAllowed = { ...files[0], path: `${files[0].path}.gone` };
  const result = await run({
    stdin: packet({ attachments: [missingAllowed, files[1]] }),
    allow: async attachment => { asked.push(attachment); return attachment !== asked[1]; },
  });
  assert.equal(result.code, 1);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(asked, [missingAllowed, files[1]]);
  assert.match(result.errors, new RegExp(`${files[1].path} is not allowed`));
});

test('withinDirectories allows only real files inside the given directories', t => {
  const [inside] = tempFiles(t, 1);
  const allowedDir = path.dirname(inside.path);
  const [outside] = tempFiles(t, 1);
  const sibling = `${allowedDir}x`;
  fs.mkdirSync(sibling);
  t.after(() => fs.rmSync(sibling, { recursive: true, force: true }));
  fs.writeFileSync(path.join(sibling, 'f.png'), 'x');
  const escape = path.join(allowedDir, 'escape.png');
  fs.symlinkSync(outside.path, escape);

  const allow = withinDirectories([allowedDir]);
  assert.equal(allow(inside), true);
  assert.equal(allow({ path: outside.path }), false);
  assert.equal(allow({ path: escape }), false);
  assert.equal(allow({ path: path.join(sibling, 'f.png') }), false);
  assert.equal(allow({ path: `${inside.path}.gone` }), false);
  assert.equal(withinDirectories([`${allowedDir}-missing`])(inside), false);
});

test('rejects malformed attachment entries and unknown packet versions', async t => {
  const [file] = tempFiles(t, 1);
  for (const stdin of [
    packet({ attachments: [{ ...file, kind: 'video' }] }),
    packet({ attachments: [{ ...file, path: 'relative.png' }] }),
    ...['//x.png', '/tmp//x.png', '/tmp/./x.png', '/tmp/../x.png', '/tmp/x.png/', '/'].map(p => packet({ attachments: [{ ...file, path: p }] })),
    packet({ attachments: [{ ...file, name: '' }] }),
    packet({ attachments: [{ ...file, name: '../escape.png' }] }),
    ...[`/zylos/data/.c4-outbound/${'A'.repeat(32)}/a.png`, `/zylos/data/.c4-outbound/${'a'.repeat(31)}/a.png`,
      `/zylos/data/.c4-outbound/${'a'.repeat(32)}/b.png`, `/zylos/data/.c4-outbound/${'a'.repeat(32)}/x/a.png`,
      '/zylos/data/.c4-outbound/a.png', '/zylos/data/.c4-outbound'].map(p => packet({ attachments: [{ ...file, path: p, name: 'a.png' }] })),
    packet({ attachments: file }),
    packet({ version: 2 }),
    packet({ content: null }),
    'not json',
  ]) {
    // The packet check must reject it: the policy is never asked and no file is checked.
    let asked = false;
    const result = await run({ stdin, allow: () => { asked = true; return true; } });
    assert.equal(result.code, 1, stdin);
    assert.deepEqual(result.calls, []);
    assert.equal(asked, false, stdin);
    assert.doesNotMatch(result.errors, /cannot be read/, stdin);
  }
});

test('a staged copy path of the exact shape passes the packet check', async () => {
  const staged = { kind: 'file', path: `/zylos/data/.c4-outbound/${'0f'.repeat(16)}/report.pdf`, name: 'report.pdf' };
  const asked = [];
  const result = await run({ stdin: packet({ attachments: [staged] }), allow: attachment => { asked.push(attachment); return false; } });
  assert.deepEqual(asked, [staged]);
  assert.match(result.errors, /is not allowed/);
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

test('the send.js stub sets no location check: attachments reach sendWithAttachments', t => {
  const files = tempFiles(t, 1);
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/send.js')],
    { input: packet({ attachments: files }), encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /sendWithAttachments not implemented/);
});

test('SKILL.md declares stdin delivery and attachments at the top level and never shows --attach', () => {
  const skill = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/)[1];
  assert.match(frontmatter, /^c4:\n {2}delivery: stdin$/m);
  assert.match(frontmatter, /^c4_capabilities:\n {2}attachments: true$/m);
  assert.doesNotMatch(skill, /--attach/);
  const visible = skill.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(visible, /^## Sending Files$/m);
});
