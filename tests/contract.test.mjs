import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateCandidate,
  projectToPublic,
  validateMediaUrl,
} from '../src/lib/publishing/contract.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTRACT_DIR = path.resolve(__dirname, '..', 'contract');

const validExample = JSON.parse(fs.readFileSync(path.join(CONTRACT_DIR, 'valid.json'), 'utf8'));
const invalidExample = JSON.parse(fs.readFileSync(path.join(CONTRACT_DIR, 'invalid.json'), 'utf8'));

test('valid.json passes candidate gate at 2026-01-04T06:30:00Z', () => {
  const res = validateCandidate(validExample, { now: new Date('2026-01-04T06:30:00Z') });
  assert.equal(res.valid, true, res.errors.join('; '));
});

test('valid.json fails clock gate before dueAt (2026-01-04T06:29:59Z)', () => {
  const res = validateCandidate(validExample, { now: new Date('2026-01-04T06:29:59Z') });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('dueAt')));
});

test('invalid.json fails candidate gate (Draft, unapproved, synthetic)', () => {
  const res = validateCandidate(invalidExample, { now: new Date('2026-01-04T06:30:00Z') });
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 3);
});

test('rejects mismatched approvedRevision vs revision', () => {
  const mismatch = { ...validExample, revision: 3, approvedRevision: 2 };
  const res = validateCandidate(mismatch, { now: new Date('2026-01-04T06:30:00Z') });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('approvedRevision')));
});

test('rejects unknown contract version', () => {
  const badVersion = { ...validExample, version: '2.0.0' };
  const res = validateCandidate(badVersion, { now: new Date('2026-01-04T06:30:00Z') });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('version')));
});

test('validateMediaUrl rejects insecure, signed, private, and unreviewed hosts', () => {
  assert.equal(validateMediaUrl('https://cdn.thedailydeploy.com/img/a.png', ['cdn.thedailydeploy.com']).valid, true);
  assert.equal(validateMediaUrl('http://cdn.thedailydeploy.com/img/a.png').valid, false);
  assert.equal(validateMediaUrl('https://cdn.thedailydeploy.com/img/a.png?sig=exp').valid, false);
  assert.equal(validateMediaUrl('https://localhost/img/a.png').valid, false);
  assert.equal(validateMediaUrl('https://192.168.1.50/img/a.png').valid, false);
  assert.equal(validateMediaUrl('https://evil.example.com/a.png', ['cdn.thedailydeploy.com']).valid, false);
});

test('projectToPublic strips workflow fields and matches public.schema.json', () => {
  const projected = projectToPublic(validExample);
  assert.equal(projected.valid, true, projected.errors.join('; '));
  assert.deepEqual(Object.keys(projected.record).sort(), [
    'developedAt',
    'id',
    'markdown',
    'media',
    'revision',
    'slug',
    'title',
    'version',
  ]);
  assert.equal('publicApproval' in projected.record, false);
  assert.equal('synthetic' in projected.record, false);
  assert.equal('status' in projected.record, false);
});
