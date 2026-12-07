import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const {
  isPathInsideRoot,
  assertPathInsideRoot,
  assertPathEqualsRoot,
  normalizePathForCompare,
} = require('./electron/fsJail.js');

const root = path.resolve('/tmp/factuurtool-invoices');
const nested = path.join(root, 'Huurders', 'Acme', '2. Facturen');
const sibling = path.resolve('/tmp/factuurtool-invoices-evil');
const outside = path.resolve('/tmp/other');
const traversal = path.join(root, '..', 'other');

assert.equal(isPathInsideRoot(root, root), true);
assert.equal(isPathInsideRoot(nested, root), true);
assert.equal(isPathInsideRoot(sibling, root), false);
assert.equal(isPathInsideRoot(outside, root), false);
assert.equal(isPathInsideRoot(traversal, root), false);
assert.equal(isPathInsideRoot(path.join(root, '..', 'factuurtool-invoices', 'x'), root), true);

const okNested = assertPathInsideRoot(nested, root, 'Folder path');
assert.equal(okNested.ok, true);
assert.equal(okNested.path, path.resolve(nested));

const badOutside = assertPathInsideRoot(outside, root, 'Folder path');
assert.equal(badOutside.ok, false);
assert.match(String(badOutside.error), /buiten de geconfigureerde facturenmap/);

const noRoot = assertPathInsideRoot(nested, null, 'Folder path');
assert.equal(noRoot.ok, false);
assert.match(String(noRoot.error), /Geen facturenmap/);

const equalsOk = assertPathEqualsRoot(root, root, 'Root path');
assert.equal(equalsOk.ok, true);

const equalsNested = assertPathEqualsRoot(nested, root, 'Root path');
assert.equal(equalsNested.ok, false);

assert.equal(
  normalizePathForCompare(path.join(root, 'A')),
  normalizePathForCompare(path.resolve(root, 'A'))
);

console.log('fsPathJail.test.ts: ok');
