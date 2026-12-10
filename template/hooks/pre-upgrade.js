#!/usr/bin/env node
/**
 * Pre-upgrade hook for zylos-{{COMPONENT_NAME}}
 *
 * Core runs this hook from the staged target before switching installed files.
 * This hook and its local imports use only built-in Node.js modules.
 * If this hook fails (exit code 1), the upgrade is aborted.
 *
 * This hook handles:
 * - Backup critical data before upgrade
 * - Validate upgrade prerequisites
 * - Stop dependent services if needed
 *
 * Exit codes:
 *   0 - Continue with upgrade
 *   1 - Abort upgrade (with error message)
 */

import fs from 'fs';
import path from 'path';

// ZYLOS_DIR is set in the component sandbox (/zylos), where HOME is not the
// owner's home; on the host it may be unset.
const ZYLOS_DIR = process.env.ZYLOS_DIR || path.join(process.env.HOME, 'zylos');
const DATA_DIR = path.join(ZYLOS_DIR, 'components/{{COMPONENT_NAME}}');
const configPath = path.join(DATA_DIR, 'config.json');

console.log('[pre-upgrade] Running {{COMPONENT_NAME}} pre-upgrade checks...\n');

// 1. Backup config before upgrade
if (fs.existsSync(configPath)) {
  const backupPath = configPath + '.backup';
  fs.copyFileSync(configPath, backupPath);
  console.log('Config backed up to:', backupPath);
}

// 2. Add any pre-upgrade validations here
// Example: Check if required services are available
// if (!checkDependency()) {
//   console.error('Error: Required dependency not available');
//   process.exit(1);
// }

console.log('\n[pre-upgrade] Checks passed, proceeding with upgrade.');
