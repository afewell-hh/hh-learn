import assert from 'node:assert/strict';
import { unrelatedDraftPaths } from '../dist/src/sync/draft-state.js';

const published = [
  { id: '1', path: 'alpha', name: 'Alpha', childTableId: '0', values: { full_content: '<p>old</p>' } },
  { id: '2', path: 'beta', name: 'Beta', childTableId: '0', values: { full_content: '<p>same</p>' } },
];
const changed = [
  { ...published[0], values: { full_content: '<p>new</p>' } },
  published[1],
];

assert.deepEqual(unrelatedDraftPaths(published, [...published]), []);
assert.deepEqual(unrelatedDraftPaths(published, changed), ['alpha']);
assert.deepEqual(unrelatedDraftPaths(published, changed, ['alpha']), []);
assert.deepEqual(unrelatedDraftPaths(published, [published[1]]), ['alpha']);
assert.deepEqual(unrelatedDraftPaths(published, [...published, { id: '3', path: 'gamma', name: 'Gamma', values: {} }]), ['gamma']);
console.log('HubDB draft scope checks passed');
