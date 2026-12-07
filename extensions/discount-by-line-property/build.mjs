#!/usr/bin/env node
import { execSync } from 'child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import { findJavy } from '../../scripts/find-javy.mjs';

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

const { javy, plugin } = findJavy(__dirname);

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
