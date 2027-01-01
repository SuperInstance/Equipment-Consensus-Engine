import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The publish guard.
 *
 * WHY THIS EXISTS
 * ---------------
 * @superinstance/equipment-consensus-engine 1.0.1 was published from a
 * checkout that had never been built. The published package.json declared
 *
 *     "main": "dist/index.js",
 *     "types": "dist/index.d.ts",
 *     "files": ["dist", "README.md"]
 *
 * but the tarball npm actually produced contained NO dist/ at all -- two
 * files, package.json and README.md. Every consumer who installed the
 * package got a MODULE_NOT_FOUND the moment they tried to use it.
 *
 * The reason it shipped that way is that npm does NOT run "build" for you.
 * A clean clone has no dist/ (it is gitignored), so a publish from a clean
 * clone packs a tarball with no dist/ in it. The "files" array faithfully
 * included a directory that had never been produced.
 *
 * WHAT THIS TEST GUARDS
 * ---------------------
 * It packs the package from a PRISTINE COPY -- no dist/, no .git, no
 * node_modules of its own -- which is exactly the state a CI runner and a
 * fresh tag checkout are in. It then asserts that every file the manifest
 * points at (the "main" target, and every "bin" target if there are any) is
 * actually present in the tarball npm produced, that the LICENSE and the
 * README ship, and that the shipped entry point parses as a module.
 *
 * If the build hook is removed, or tsc stops emitting the entry point, this
 * test fails instead of the package breaking at a consumer's install.
 *
 * NOTE 2027-01-01 -- "files" is NOT the load-bearing part of this.
 * Removing "dist" from the "files" array does NOT make this test fail, and
 * that is not a hole in the test: npm always includes the file named by
 * "main" and the file named by each "bin" entry, whatever "files" says.
 * The part that was broken in 1.0.1 was that dist/index.js was never
 * BUILT, so there was no file for npm to include. The build hook is the
 * load-bearing part; "files" only decides whether the .d.ts and the source
 * map ship as well.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

/** Normalise a manifest path the way npm does: no leading "./", posix separators. */
function normalise(p) {
  return String(p).replace(/^\.\//, '').split(path.sep).join('/');
}

/** Files that make up a pristine source checkout (what npm would pack from). */
const SOURCE_ENTRIES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vitest.config.ts',
  'README.md',
  'LICENSE',
  'src',
];

/** Build output. It must never be present in a pristine checkout. */
const BUILD_OUTPUT = ['dist'];

/**
 * Copy the package sources into a temp directory, WITHOUT dist/ and
 * WITHOUT .git -- i.e. what a fresh clone looks like. node_modules is
 * symlinked in so that "tsc" can run, but npm never puts node_modules in a
 * tarball, so it does not affect the inventory under test.
 */
function pristineCheckout() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'consensus-engine-pack-'));
  for (const entry of SOURCE_ENTRIES) {
    const from = path.join(repoRoot, entry);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(tmp, entry), { recursive: true });
  }
  const nodeModules = path.join(repoRoot, 'node_modules');
  if (fs.existsSync(nodeModules)) {
    fs.symlinkSync(nodeModules, path.join(tmp, 'node_modules'), 'dir');
  }
  return tmp;
}

/** Run "npm pack --dry-run --json" in dir and return the file inventory. */
function packInventory(dir) {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(stdout.slice(stdout.indexOf('[')));
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return {
    filename: entry.filename,
    files: entry.files.map((f) => normalise(f.path)),
  };
}

test('the build runs automatically before the package is packed', () => {
  // "prepack" is the hook npm runs for BOTH "npm pack" and "npm publish".
  // It is the reason the shipped tarball has a dist/ in it at all. If this
  // assertion ever fails, the next publish ships a package whose "main"
  // points at a file that is not in the tarball.
  assert.ok(
    pkg.scripts && typeof pkg.scripts.prepack === 'string' && pkg.scripts.prepack.length > 0,
    'package.json must declare a "prepack" script that builds the package ' +
      '(e.g. "prepack": "npm run build"). Without it, npm packs whatever is ' +
      'on disk, and a clean checkout has no dist/ to pack.'
  );
});

test('the build output is not committed to the repository', () => {
  // If dist/ were tracked (or not ignored), a stale dist/ left over from a
  // previous build would satisfy the pack even with no build hook at all,
  // and this whole file would pass for the wrong reason. The build output
  // has to be ignored, so that "npm pack" can only ship it if the hook
  // actually rebuilt it.
  const gitignore = path.join(repoRoot, '.gitignore');
  assert.ok(fs.existsSync(gitignore), 'the repository must have a .gitignore');
  const ignored = fs
    .readFileSync(gitignore, 'utf8')
    .split('\n')
    .map((l) => l.trim());
  for (const out of BUILD_OUTPUT) {
    assert.ok(
      ignored.includes(out + '/') || ignored.includes(out),
      '".gitignore" must ignore the build output "' +
        out +
        '/", otherwise a stale build can satisfy the pack without a build hook.'
    );
  }
});

test('the packed tarball ships every file the manifest points at', () => {
  const tmp = pristineCheckout();
  try {
    const inventory = packInventory(tmp);

    const binTargets = Object.values(pkg.bin ?? {}).map(normalise);
    for (const target of binTargets) {
      assert.ok(
        inventory.files.includes(target),
        'the packed tarball does not contain the bin target "' +
          target +
          '". A consumer running the packaged command would get exit code 127.'
      );
    }

    assert.ok(pkg.main, 'package.json must declare a "main" entry');
    const main = normalise(pkg.main);
    assert.ok(
      inventory.files.includes(main),
      'the packed tarball does not contain the "main" target "' + main + '".'
    );

    for (const required of ['package.json', 'README.md', 'LICENSE']) {
      assert.ok(
        inventory.files.includes(required),
        'the packed tarball does not contain "' + required + '"'
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the shipped entry point is a parseable module', () => {
  const tmp = pristineCheckout();
  try {
    const stdout = execFileSync('npm', ['pack', '--json'], {
      cwd: tmp,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const parsed = JSON.parse(stdout.slice(stdout.indexOf('[')));
    const entry = Array.isArray(parsed) ? parsed[0] : parsed;
    const tarball = path.join(tmp, entry.filename);

    const extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'consensus-engine-tar-'));
    try {
      execFileSync('tar', ['-xzf', tarball, '-C', extracted], { stdio: 'ignore' });
      const target = normalise(pkg.main);
      const shipped = path.join(extracted, 'package', target);

      assert.ok(fs.existsSync(shipped), 'the tarball does not contain package/' + target);
      assert.ok(fs.statSync(shipped).size > 0, 'package/' + target + ' is empty');

      // node --check parses without resolving imports, so this proves the
      // shipped file is syntactically valid module source -- which is what
      // "node dist/index.js" will choke on first if the build is wrong.
      // The extension follows the package's declared module system, so the
      // file is checked the way a consumer will actually load it.
      const ext = pkg.type === 'module' ? 'mjs' : 'cjs';
      const asModule = path.join(extracted, 'entry-check.' + ext);
      fs.copyFileSync(shipped, asModule);
      execFileSync(process.execPath, ['--check', asModule], { stdio: 'pipe' });
    } finally {
      fs.rmSync(extracted, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
