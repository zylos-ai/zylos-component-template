#!/usr/bin/env node
/**
 * Post-upgrade hook for zylos-{{COMPONENT_NAME}}
 *
 * Called by Claude after CLI upgrade completes (zylos upgrade --json).
 * CLI handles: stop service, backup, file sync, npm install, manifest.
 *
 * This hook handles component-specific migrations:
 * - Config schema migrations
 * - Data format updates
 *
 * Note: Service restart is handled by Claude after this hook.
 */

import fs from 'fs';
import path from 'path';

// ZYLOS_DIR is set in the component sandbox (/zylos), where HOME is not the
// owner's home; on the host it may be unset.
const ZYLOS_DIR = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const DATA_DIR = path.join(ZYLOS_DIR, 'components/{{COMPONENT_NAME}}');
const configPath = path.join(DATA_DIR, 'config.json');

console.log('[post-upgrade] Running {{COMPONENT_NAME}}-specific migrations...\n');

// Config migrations
if (fs.existsSync(configPath)) {
  try {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      // JSON.parse errors quote part of the file, which may hold secrets.
      throw err instanceof SyntaxError ? new Error(`${configPath} is not valid JSON`) : err;
    }
    let migrated = false;
    const migrations = [];

    // Migration 1: Ensure enabled field
    if (config.enabled === undefined) {
      config.enabled = true;
      migrated = true;
      migrations.push('Added enabled field');
    }

    // Add more migrations as needed for future versions
    // Migration N: Example
    // if (config.newField === undefined) {
    //   config.newField = 'default';
    //   migrated = true;
    //   migrations.push('Added newField');
    // }

    // Save if migrated
    if (migrated) {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
      console.log('Config migrations applied:');
      migrations.forEach(m => console.log('  - ' + m));
    } else {
      console.log('No config migrations needed.');
    }
  } catch (err) {
    console.error('Config migration failed:', err.message);
    process.exit(1);
  }
} else {
  console.log('No config file found, skipping migrations.');
}

console.log('\n[post-upgrade] Complete!');
