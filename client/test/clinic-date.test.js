import test from 'node:test';
import assert from 'node:assert/strict';
import { clinicDate } from '../src/lib/clinic-date.js';
test('API dates are ISO calendar dates at Karachi midnight regardless of browser locale', () => {
  assert.equal(clinicDate(new Date('2030-01-06T18:59:00Z')), '2030-01-06');
  assert.equal(clinicDate(new Date('2030-01-06T19:00:00Z')), '2030-01-07');
  assert.equal(clinicDate(new Date('2030-12-31T20:00:00Z')), '2031-01-01');
});
