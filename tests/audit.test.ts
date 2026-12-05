import test from 'node:test';
import assert from 'node:assert/strict';
import { auditPublic } from '../tools/audit-public.mjs';

test('the public asset audit passes', () => {
  const r = auditPublic();
  assert.ok(r.publicFiles >= 5);
});
