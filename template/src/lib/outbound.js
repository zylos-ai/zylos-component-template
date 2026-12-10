/**
 * Outbound input for scripts/send.js: turns Core's delivery (argv or the stdin
 * packet) into one send request and dispatches it to the platform functions.
 *
 * Platform-independent: channel components copy this file unchanged and only
 * implement the platform functions in scripts/send.js.
 *
 * Inputs:
 * - argv `<endpoint_id> <message...>`: older Core, or a component without
 *   `c4.delivery: stdin`. The message may be one `[MEDIA:<kind>]<path>` line.
 * - no argv, JSON packet on stdin (`c4.delivery: stdin`):
 *   {version:1, c4_id, channel, endpoint_id, session_group, content}
 *   plus `attachments: [{kind, path, name}]` (1-10 entries) when the component
 *   declares `c4_capabilities.attachments: true` and the agent sent files.
 *   `content` is then the body alone and may be empty. `path` is absolute: a
 *   sandboxed component gets a staged copy that Core removes after about an
 *   hour (upload it now, never keep the path for later), any other component
 *   the checked host file with links resolved. `name` is the file name the
 *   agent gave, without `/`; for a link it can differ from the name in `path`.
 */
import fs from 'node:fs';
import path from 'node:path';

export const PACKET_VERSION = 1;
export const MAX_ATTACHMENTS = 10;
export const ATTACHMENT_KINDS = ['image', 'file'];

const MEDIA_LINE = /^\[MEDIA:(\w+)\](.+)$/;

export class OutboundError extends Error {}

const USAGE = 'Usage: send.js <endpoint_id> <message>  (or no arguments and a delivery packet on stdin)';
const fail = message => { throw new OutboundError(message); };
const isString = value => typeof value === 'string';

/** Read and check the stdin packet. Returns { endpoint, text, attachments }. */
export function parsePacket(raw) {
  let packet;
  try { packet = JSON.parse(raw); } catch { fail('Delivery packet is not valid JSON'); }
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) fail('Delivery packet must be an object');
  if (packet.version !== PACKET_VERSION) fail(`Unsupported delivery packet version: ${JSON.stringify(packet.version)}`);
  for (const field of ['c4_id', 'channel', 'endpoint_id', 'session_group', 'content']) {
    if (!Object.hasOwn(packet, field)) fail(`Delivery packet is missing ${field}`);
  }
  if (!isString(packet.content)) fail('Delivery packet content must be a string');
  if (packet.endpoint_id !== null && !isString(packet.endpoint_id)) fail('Delivery packet endpoint_id must be a string or null');
  const attachments = Object.hasOwn(packet, 'attachments') ? parseAttachments(packet.attachments) : [];
  return { endpoint: packet.endpoint_id, text: packet.content, attachments };
}

function parseAttachments(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ATTACHMENTS) {
    fail(`attachments must list 1-${MAX_ATTACHMENTS} files`);
  }
  return list.map((item, index) => {
    const where = `attachments[${index}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(`${where} must be an object`);
    if (!ATTACHMENT_KINDS.includes(item.kind)) fail(`${where}.kind must be one of ${ATTACHMENT_KINDS.join(', ')}`);
    if (!isString(item.path) || !path.isAbsolute(item.path)) fail(`${where}.path must be an absolute path`);
    if (!isString(item.name) || item.name === '' || item.name.includes('/')) fail(`${where}.name must be a non-empty file name without /`);
    return { kind: item.kind, path: item.path, name: item.name };
  });
}

/**
 * Ask the component's policy about every attachment before any file is touched.
 * Deny by default: no policy, or any answer other than `true`, rejects the send.
 * Core's `validateDeliveryPacket` only ties a packet to its C4 row; it cannot
 * prove what a non-staged `path` holds, so the component decides what it reads.
 */
export async function authorizeAttachments(attachments, allowAttachment) {
  if (typeof allowAttachment !== 'function') fail('Attachments are denied: the component defines no allowAttachment policy');
  for (const attachment of attachments) {
    if (await allowAttachment(attachment) !== true) fail(`Attachment ${attachment.path} is not allowed by this component`);
  }
}

/**
 * Policy helper: allow a file only if its real path (links resolved) lies inside
 * one of `directories`. A path that cannot be resolved is denied.
 */
export function withinDirectories(directories) {
  return ({ path: file }) => {
    let real;
    try { real = fs.realpathSync(file); } catch { return false; }
    return directories.some(dir => {
      let root;
      try { root = fs.realpathSync(dir); } catch { return false; }
      return real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
    });
  };
}

/** Check every file before anything is sent, so a bad path never leaves a half-delivered message. */
export function checkAttachmentFiles(attachments) {
  for (const { path: file } of attachments) {
    let stat;
    try {
      stat = fs.statSync(file);
      fs.accessSync(file, fs.constants.R_OK);
    } catch (error) {
      fail(`Attachment ${file} cannot be read (${error.code || error.message})`);
    }
    if (!stat.isFile()) fail(`Attachment ${file} is not a regular file`);
  }
}

/**
 * Build the send request from argv, or from stdin when there are no arguments.
 * `readStdin` is only called for the stdin form.
 */
export function readOutbound(argv, readStdin) {
  if (argv.length === 0) return parsePacket(readStdin());
  if (argv.length < 2) fail(USAGE);
  return { endpoint: argv[0], text: argv.slice(1).join(' '), attachments: [] };
}

/**
 * Send one request through the platform functions:
 * - attachments: `allowAttachment(attachment)` for each file first (see
 *   authorizeAttachments), then `sendWithAttachments(endpoint, text, attachments)`
 *   once, as one native message; `text` may be '' and no separate text message is sent.
 * - a single `[MEDIA:<kind>]<path>` line: `sendMedia(endpoint, kind, path)`.
 * - otherwise: `sendText(endpoint, text)`.
 */
export async function deliver({ endpoint, text, attachments }, platform) {
  if (attachments.length > 0) {
    await authorizeAttachments(attachments, platform.allowAttachment);
    checkAttachmentFiles(attachments);
    return platform.sendWithAttachments(endpoint, text, attachments);
  }
  const media = text.match(MEDIA_LINE);
  if (media) return platform.sendMedia(endpoint, media[1], media[2]);
  return platform.sendText(endpoint, text);
}

/** Read the packet from this process's stdin; a terminal means no packet was piped. */
export function readProcessStdin() {
  if (process.stdin.isTTY) fail(USAGE);
  return fs.readFileSync(0, 'utf8');
}

/** Entry point for scripts/send.js. Returns the process exit code. */
export async function runSend({ argv, readStdin, platform, stderr = process.stderr }) {
  try {
    await deliver(readOutbound(argv, readStdin), platform);
    return 0;
  } catch (error) {
    stderr.write(`Error: ${error.message}\n`);
    return 1;
  }
}
