// Locates javy and its Shopify Functions plugin for the custom function
// build scripts (extensions/*/build.mjs).
//
// The Shopify CLI downloads both into its own bin folder on first use, so a
// freshly installed or upgraded CLI may not have them yet. Check every CLI
// install we know of and use the first that has both.
import { execSync } from 'child_process';
import { readdirSync, realpathSync } from 'fs';
import { join, dirname } from 'path';

const JAVY = /^javy-/;
const PLUGIN = /^shopify_functions_javy_v\d+\.wasm$/;

function candidateDirs(fromDir, notes) {
  const dirs = [];
  // 1. The project's own CLI (node_modules/@shopify/cli), searching upward.
  for (let dir = fromDir; dir !== dirname(dir); dir = dirname(dir)) {
    dirs.push(join(dir, 'node_modules', '@shopify', 'cli', 'bin'));
  }
  // 2. Every `shopify` on PATH (npm global, Homebrew).
  try {
    for (const bin of execSync('which -a shopify', { encoding: 'utf8' }).split('\n').filter(Boolean)) {
      const realPath = realpathSync(bin);
      dirs.push(dirname(realPath));
      dirs.push(join(dirname(dirname(realPath)), 'lib', 'node_modules', '@shopify', 'cli', 'bin'));
    }
  } catch (err) {
    notes.push(`no shopify on PATH (${err.message.split('\n')[0]})`);
  }
  // 3. npm global root.
  try {
    dirs.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), '@shopify', 'cli', 'bin'));
  } catch (err) {
    notes.push(`npm root -g failed (${err.message.split('\n')[0]})`);
  }
  return dirs;
}

/** Returns absolute paths { javy, plugin }, or throws listing where it looked. */
export function findJavy(fromDir) {
  const notes = [];
  for (const dir of candidateDirs(fromDir, notes)) {
    let files;
    try {
      files = readdirSync(dir);
    } catch {
      continue; // Not installed here; the error lists every place checked.
    }
    const javy = files.filter((f) => JAVY.test(f)).sort().pop();
    const plugin = files.filter((f) => PLUGIN.test(f)).sort().pop();
    if (javy && plugin) return { javy: join(dir, javy), plugin: join(dir, plugin) };
    notes.push(`${dir}: ${javy ? 'no javy plugin' : 'no javy'}`);
  }
  throw new Error(
    'Could not find javy in any Shopify CLI install. Run `npx shopify app build` once ' +
      'so the CLI downloads it, then try again.\n  ' +
      (notes.length ? notes.join('\n  ') : 'No Shopify CLI install found.')
  );
}
