import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFilters, blankFilters } from '../src/lib/patient-filters.js';
test('applied filter pills preserve query keys and resolve specialty labels', () => {
  const query = { ...blankFilters, specialty: 'abc', city: 'Peshawar', maxFee: '1000', q: 'Heart', date: '2030-01-01' };
  const pills = activeFilters(query, [{ id: 'abc', name: 'Cardiologist' }]);
  assert.equal(pills.length, 5);
  assert.equal(pills.find(pill => pill.key === 'specialty').value, 'Cardiologist');
  assert.equal(pills.find(pill => pill.key === 'maxFee').value, 'PKR 1,000');
  assert.equal(query.maxFee, '1000');
});
test('empty filters show no pills; zero fee stays active and unknown specialty is retained', () => {
  assert.deepEqual(activeFilters(blankFilters, []), []);
  const pills = activeFilters({ ...blankFilters, maxFee: '0', specialty: 'unknown' }, []);
  assert.equal(pills.length, 2); assert.equal(pills[1].value, 'PKR 0');
  assert.equal(pills[0].value, 'unknown');
});
