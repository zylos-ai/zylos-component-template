import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { c4Fixture } from './helpers/c4-fixture.js';

// The data directory must follow ZYLOS_DIR: in the component sandbox
// ZYLOS_DIR is /zylos and HOME is an empty directory.
test('config resolves the data directory from ZYLOS_DIR, falling back to HOME/zylos', async t => {
  const fixture = c4Fixture(t);
  const sandboxed = await import('../src/lib/config.js?zylos-dir');
  assert.equal(path.dirname(sandboxed.DATA_DIR), path.join(fixture.zylosDir, 'components'));
  assert.equal(sandboxed.CONFIG_PATH, path.join(sandboxed.DATA_DIR, 'config.json'));

  delete process.env.ZYLOS_DIR;
  const host = await import('../src/lib/config.js?home');
  assert.equal(path.dirname(host.DATA_DIR), path.join(fixture.home, 'zylos', 'components'));
});
