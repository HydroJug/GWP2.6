#!/usr/bin/env node
import { execSync } from 'child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync, readdirSync, realpathSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dist = join(__dirname, 'dist');
if (!existsSync(dist)) mkdirSync(dist);

// Entry point
const entry = join(__dirname, 'src', '_entry_build.js');
writeFileSync(entry, `
import __runFunction from '@shopify/shopify_function/run';
import { run as runCartLinesDiscountsGenerateRun } from './run.js';
export function cartLinesDiscountsGenerateRun() { return __runFunction(runCartLinesDiscountsGenerateRun); }
`);

// WIT file
const witDir = join(os.tmpdir(), 'discount-by-line-property-wit');
if (!existsSync(witDir)) mkdirSync(witDir);
const witPath = join(witDir, 'javy-world.wit');
writeFileSync(witPath, `package function:impl;

world shopify-function {
  export %cart-lines-discounts-generate-run: func();
}
`);

const esbuild = join(__dirname, 'node_modules', '.bin', 'esbuild');
const bundle  = join(dist, 'function.js');

// Locate javy and its Shopify plugin. The Shopify CLI downloads them on first
// use into its own bin folder, so a freshly installed or upgraded CLI may not
// have them yet. Check every CLI we know of and use the first that does.
function findCliBase() {
  const hasJavy = (dir) => {
    try {
      const files = readdirSync(dir);
      return files.some(f => f.startsWith('javy-')) &&
        files.some(f => /^shopify_functions_javy_v\d+\.wasm$/.test(f));
    } catch { return false; }
  };
  const candidates = [];
  // 1. The project's own CLI (node_modules/@shopify/cli), searching upward.
  for (let dir = __dirname; dir !== dirname(dir); dir = dirname(dir)) {
    candidates.push(join(dir, 'node_modules', '@shopify', 'cli', 'bin'));
  }
  // 2. Every `shopify` on PATH (npm global, Homebrew).
  try {
    for (const bin of execSync('which -a shopify', { encoding: 'utf8' }).split('\n').filter(Boolean)) {
      try {
        const realPath = realpathSync(bin);
        candidates.push(dirname(realPath));
        candidates.push(join(dirname(dirname(realPath)), 'lib', 'node_modules', '@shopify', 'cli', 'bin'));
      } catch {}
    }
  } catch {}
  // 3. npm global root.
  try {
    candidates.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), '@shopify', 'cli', 'bin'));
  } catch {}
  const found = candidates.find(hasJavy);
  if (!found) {
    throw new Error(
      'Could not find javy in any Shopify CLI install. Run `npx shopify app build` once ' +
      'so the CLI downloads it, then try again. Looked in:\n  ' + candidates.join('\n  ')
    );
  }
  return found;
}

const cliBase = findCliBase();
const bins = readdirSync(cliBase);
const javyName = bins.filter(f => f.startsWith('javy-')).sort().pop();
const pluginName = bins.filter(f => /^shopify_functions_javy_v\d+\.wasm$/.test(f)).sort().pop();

if (!javyName) throw new Error(`No javy binary found in ${cliBase}`);
if (!pluginName) throw new Error(`No javy plugin found in ${cliBase}`);

const javy   = join(cliBase, javyName);
const plugin = join(cliBase, pluginName);

try {
  execSync(
    `${esbuild} ${entry} --bundle --format=esm --target=es2022 --outfile=${bundle}`,
    { stdio: 'inherit' }
  );
  execSync(
    `${javy} build ${bundle} -C dynamic -C plugin=${plugin} -C wit=${witPath} -C wit-world=shopify-function -o ${join(dist, 'function.wasm')}`,
    { stdio: 'inherit' }
  );
  console.log('Build successful');
} finally {
  try { rmSync(entry); } catch {}
  try { rmSync(witDir, { recursive: true }); } catch {}
}
