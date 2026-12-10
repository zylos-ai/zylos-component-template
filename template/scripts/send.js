#!/usr/bin/env node
/**
 * C4 Communication Bridge Interface for zylos-{{COMPONENT_NAME}}
 *
 * Core calls this script to deliver one outbound message. SKILL.md declares
 * `c4.delivery: stdin`, so current Core runs it with no arguments and a JSON
 * delivery packet on stdin; older Core passes argv instead:
 *   node scripts/send.js <endpoint_id> "message text"
 *   node scripts/send.js <endpoint_id> "[MEDIA:image]/path/to/image.png"
 *
 * Input parsing lives in src/lib/outbound.js (copy it unchanged). Implement
 * only the platform functions and the attachment policy below.
 *
 * Exit codes:
 *   0 - Success
 *   1 - Error (message printed to stderr)
 */
import { readProcessStdin, runSend } from '../src/lib/outbound.js';

/**
 * Send a text message
 */
async function sendText(endpoint, text) {
  // TODO: Implement text sending logic
  // Example:
  // const response = await fetch(`https://api.example.com/send`, {
  //   method: 'POST',
  //   headers: { 'Content-Type': 'application/json' },
  //   body: JSON.stringify({ chat_id: endpoint, text }),
  // });
  throw new Error('sendText not implemented');
}

/**
 * Send media (image, file, video, etc.) from a single `[MEDIA:<kind>]<path>` line
 */
async function sendMedia(endpoint, type, filePath) {
  // TODO: Implement media sending logic
  throw new Error('sendMedia not implemented');
}

/**
 * Send the body and 1-10 files as one native message.
 * `text` may be '': send only the files, never an empty text message.
 * Each attachment is { kind: 'image' | 'file', path, name }; upload from `path`
 * now (a staged copy is removed after about an hour) and show `name` to the
 * recipient: it is the file name the agent gave, which for a link can differ
 * from the file name in `path`. If the platform cannot put everything in one
 * message, send the body as the caption of the first file.
 */
async function sendWithAttachments(endpoint, text, attachments) {
  // TODO: Implement native attachment sending logic
  throw new Error('sendWithAttachments not implemented');
}

/**
 * Attachment policy: return true only for a file this component may read and
 * upload. outbound.js asks it for every attachment before touching any file;
 * anything but `true` rejects the whole send. Core does not prove what a
 * non-staged `path` holds, so decide here. A sandboxed component, which only
 * receives Core's staged copies, can use the helper from outbound.js:
 *   const allowAttachment = withinDirectories(['/zylos/data/.c4-outbound']);
 */
function allowAttachment(attachment) {
  // TODO: Allow only the locations this component may read (denied by default)
  return false;
}

process.exit(await runSend({
  argv: process.argv.slice(2),
  readStdin: readProcessStdin,
  platform: { sendText, sendMedia, sendWithAttachments, allowAttachment },
}));
