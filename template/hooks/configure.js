#!/usr/bin/env node
/**
 * Configure hook for zylos-{{COMPONENT_NAME}}
 *
 * Called by zylos after collecting SKILL.md config.required values.
 * Receives a JSON object on stdin and writes component-owned config.json.
 *
 * Example stdin:
 *   { "{{COMPONENT_NAME_UPPER}}_API_KEY": "secret" }
 */

import fs from 'node:fs';
import path from 'node:path';

// ZYLOS_DIR is set in the component sandbox (/zylos), where HOME is not the
// owner's home; on the host it may be unset.
const ZYLOS_DIR = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const DATA_DIR = path.join(ZYLOS_DIR, 'components/{{COMPONENT_NAME}}');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const COMPONENT_PREFIX = '{{COMPONENT_NAME_UPPER}}_';

const DEFAULT_CONFIG = {
  enabled: true
};

function readStdin() {
  return new Promise((resolve, reject) => {
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => resolve(input));
    process.stdin.on('error', reject);
  });
}

// JSON.parse errors quote part of the input, which may hold secrets.
function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what} is not valid JSON`);
  }
}

function readJsonFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) return { ...fallback };
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new Error(`Failed to read ${filePath}: ${err.message}`);
  }
  return { ...fallback, ...parseJson(text, filePath) };
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmpPath, filePath);
}

function configKeyFromRequiredName(name) {
  return name
    .replace(new RegExp(`^${COMPONENT_PREFIX}`), '')
    .toLowerCase();
}

try {
  const raw = (await readStdin()).trim();
  if (!raw) {
    throw new Error('Expected stdin JSON object with collected config values');
  }

  const collected = parseJson(raw, 'Configure input');
  if (!collected || Array.isArray(collected) || typeof collected !== 'object') {
    throw new Error('Configure input must be a JSON object');
  }

  const config = readJsonFile(CONFIG_PATH, DEFAULT_CONFIG);
  for (const [name, value] of Object.entries(collected)) {
    if (value === undefined || value === null || value === '') continue;
    config[configKeyFromRequiredName(name)] = value;
  }

  writeJsonFile(CONFIG_PATH, config);
  console.log(`[configure] Wrote config to ${CONFIG_PATH}`);
} catch (err) {
  console.error(`[configure] ${err.message}`);
  process.exit(1);
}
