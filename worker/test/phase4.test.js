import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import app from '../src/index.js';
import { AppointmentError } from '../src/lib/appointments.js';
import { occupyingStatuses, indexDefinitions } from '../src/db/schema.js';
import { statusSchema, notesSchema, reviewSchema, queueSchema, queuePipeline, doctorProfileId, validateTransition, changeVisitStatus, saveVisitNotes, submitReview, publicReviews } from '../src/lib/visits.js';
const doctorId = new ObjectId(); const patientId = new ObjectId(); const id = new ObjectId(); const reviewId = new ObjectId();
const base = { _id: id, doctorId, patientId, status: 'confirmed', appointmentDate: '2030-01-07', startTime: '09:00', endTime: '09:20', reason: 'Follow up' };
function fixture({ own = base, updated = true, duplicate = false, insertError, profile = true, summary = { ratingAvg: 4.5, reviewCount: 2 } } = {}) {
  const calls = []; let ended = false;
  const session = { withTransaction: async fn => fn(), endSession: async () => { ended = true; } };
  const db = { client: { startSession: () => session }, collection: name => ({
    findOne: async (query, options) => { calls.push(['findOne', name, query, options]); return name === 'reviews' ? duplicate ? { _id: reviewId } : null : name === 'doctor_profiles' ? profile ? { _id: doctorId } : null : own; },
    findOneAndUpdate: async (query, update, options) => { calls.push(['findOneAndUpdate', name, query, update, options]); return updated ? { ...base, ...update.$set } : null; },
    updateOne: async (query, update, options) => { calls.push(['updateOne', name, query, update, options]); return { matchedCount: profile ? 1 : 0 }; },
    insertOne: async (record, options) => { calls.push(['insertOne', name, record, options]); if (insertError) throw insertError; return { insertedId: reviewId }; },
    aggregate: (pipeline, options) => { calls.push(['aggregate', name, pipeline, options]); return { toArray: async () => [summary] }; },
  }) };
  return { db, calls, session, ended: () => ended };
}
test('queue filters are strict, dates validated, and doctor ownership always first match', () => {
  assert.equal(queueSchema.parse({}).view, 'today');
  for (const input of [{ date: '2030-02-30' }, { status: 'random' }, { doctorId: doctorId.toString() }, { view: 'everyone' }]) assert.equal(queueSchema.safeParse(input).success, false);
  const today = queuePipeline(doctorId, queueSchema.parse({}), '2030-01-07');
  assert.deepEqual(today[0].$match, { doctorId, appointmentDate: '2030-01-07' });
  assert.deepEqual(queuePipeline(doctorId, { view: 'upcoming' }, '2030-01-07')[0].$match, { doctorId, appointmentDate: { $gte: '2030-01-07' } });
  assert.deepEqual(queuePipeline(doctorId, { view: 'all', date: '2030-01-08', status: 'completed' }, '2030-01-07')[0].$match, { doctorId, appointmentDate: '2030-01-08', status: 'completed' });
  const projection = today.at(-1).$project;
  assert.equal(projection.patient.email.$arrayElemAt[0], '$patient.email');
  assert.equal('privateField' in projection, false); assert.equal('patientId' in projection, false);
  assert.ok(projection.doctorNotes); assert.ok(projection.followUpDate); assert.ok(projection.review);
});
test('profile ownership is resolved from authenticated doctor user id', async () => {
  const f = fixture(); assert.equal(await doctorProfileId(f.db, patientId), doctorId);
  assert.deepEqual(f.calls[0][2], { userId: patientId });
  await assert.rejects(doctorProfileId(fixture({ profile: false }).db, patientId), e => e.status === 404);
});
test('transition matrix allows only confirmed to completed/cancelled/no_show', () => {
  for (const to of ['completed', 'cancelled', 'no_show']) assert.doesNotThrow(() => validateTransition('confirmed', to));
  for (const from of ['completed', 'cancelled', 'no_show', 'pending']) for (const to of ['confirmed', 'completed', 'cancelled', 'no_show']) assert.throws(() => validateTransition(from, to), e => e.status === 409);
  assert.throws(() => validateTransition('confirmed', 'confirmed'));
  assert.equal(statusSchema.safeParse({ status: 'confirmed' }).success, false);
  assert.equal(statusSchema.safeParse({ status: 'completed', doctorId: 'other' }).success, false);
});
test('status writes atomically match doctor and confirmed state; cancellation frees index slot', async () => {
  const f = fixture(); const result = await changeVisitStatus(f.db, doctorId, id, 'cancelled');
  const write = f.calls.find(c => c[0] === 'findOneAndUpdate');
  assert.deepEqual(write[2], { _id: id, doctorId, status: 'confirmed' });
  assert.equal(result.status, 'cancelled'); assert.equal(occupyingStatuses.includes(result.status), false);
  assert.equal(occupyingStatuses.includes('completed'), true); assert.equal(occupyingStatuses.includes('no_show'), true);
});
test('status writes hide unowned records and reject finalized or concurrently changed state', async () => {
  await assert.rejects(changeVisitStatus(fixture({ own: null }).db, doctorId, id, 'completed'), e => e.status === 404);
  await assert.rejects(changeVisitStatus(fixture({ own: { ...base, status: 'completed' } }).db, doctorId, id, 'cancelled'), e => e.status === 409);
  await assert.rejects(changeVisitStatus(fixture({ updated: false }).db, doctorId, id, 'completed'), e => e.status === 409);
});
test('notes schemas trim, cap, permit clear/null and reject invalid dates/extra fields', () => {
  assert.deepEqual(notesSchema.parse({ doctorNotes: '  advice  ', followUpDate: null }), { doctorNotes: 'advice', followUpDate: null });
  assert.equal(notesSchema.parse({ doctorNotes: '' }).followUpDate, undefined);
  assert.equal(notesSchema.safeParse({ doctorNotes: 'a', followUpDate: '2032-02-29' }).success, true);
  for (const input of [{ doctorNotes: 'x'.repeat(10001) }, { doctorNotes: 'a', followUpDate: '2030-02-30' }, { doctorNotes: 'a', followUpDate: '' }, { doctorNotes: 'a', status: 'completed' }, {}]) assert.equal(notesSchema.safeParse(input).success, false);
});
test('notes writes are doctor-scoped and limited to confirmed/completed, clearing follow-up works', async () => {
  const f = fixture(); const result = await saveVisitNotes(f.db, doctorId, id, { doctorNotes: '', followUpDate: null });
  assert.deepEqual(f.calls[0][2], { _id: id, doctorId, status: { $in: ['confirmed', 'completed'] } });
  assert.equal(result.doctorNotes, ''); assert.equal(result.followUpDate, null);
  await assert.rejects(saveVisitNotes(fixture({ updated: false, own: null }).db, doctorId, id, { doctorNotes: 'a' }), e => e.status === 404);
  await assert.rejects(saveVisitNotes(fixture({ updated: false }).db, doctorId, id, { doctorNotes: 'a' }), e => e.status === 409);
});
test('review schema requires integer 1..5, trims comments and rejects ownership spoofing', () => {
  assert.deepEqual(reviewSchema.parse({ rating: 5 }), { rating: 5, comment: '' });
  assert.equal(reviewSchema.parse({ rating: 1, comment: ' thanks ' }).comment, 'thanks');
  for (const input of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, { rating: '5' }, { rating: 5, comment: 'x'.repeat(2001) }, { rating: 5, patientId: 'other' }]) assert.equal(reviewSchema.safeParse(input).success, false);
});
test('review creation requires an owned completed visit and existing doctor profile', async () => {
  for (const status of ['confirmed', 'cancelled', 'pending', 'no_show']) {
    const f = fixture({ own: { ...base, status } }); await assert.rejects(submitReview(f.db, patientId, id, { rating: 5 }), e => e.status === 409); assert.equal(f.calls.some(c => c[0] === 'insertOne'), false);
  }
  await assert.rejects(submitReview(fixture({ own: null }).db, patientId, id, { rating: 5 }), e => e.status === 404);
  await assert.rejects(submitReview(fixture({ own: { ...base, status: 'completed' }, profile: false }).db, patientId, id, { rating: 5 }), e => e.status === 404);
});
test('review transaction serializes doctor rating recomputation and returns safe review only', async () => {
  const f = fixture({ own: { ...base, status: 'completed' } });
  const result = await submitReview(f.db, patientId, id, { rating: 4, comment: 'Helpful' });
  assert.deepEqual(f.calls[0][2], { _id: id, patientId });
  const writes = f.calls.filter(c => c[0] === 'updateOne');
  assert.equal(writes[0][3].$inc.bookingRevision, 1);
  assert.deepEqual(writes[1][3].$set, { ratingAvg: 4.5, reviewCount: 2 });
  assert.equal(writes[1][4].session, f.session);
  const inserted = f.calls.find(c => c[0] === 'insertOne'); assert.equal(inserted[2].doctorId, doctorId); assert.equal(inserted[2].patientId, patientId); assert.equal(inserted[2].appointmentId, id);
  const aggregation = f.calls.find(c => c[0] === 'aggregate'); assert.deepEqual(aggregation[2][0], { $match: { doctorId } }); assert.equal(aggregation[3].session, f.session);
  assert.equal(f.ended(), true); assert.equal(result.rating, 4); assert.equal('patientId' in result, false); assert.equal('appointmentId' in result, false);
});
test('duplicate reviews are 409 by precheck or database unique-key error, sessions always closed', async () => {
  for (const options of [{ duplicate: true }, { insertError: { code: 11000 } }]) {
    const f = fixture({ ...options, own: { ...base, status: 'completed' } });
    await assert.rejects(submitReview(f.db, patientId, id, { rating: 5 }), e => e instanceof AppointmentError && e.status === 409 && /already been reviewed/.test(e.message));
    assert.equal(f.ended(), true);
  }
  const index = indexDefinitions.find(([name]) => name === 'reviews'); assert.deepEqual(index[1], { appointmentId: 1 }); assert.equal(index[2].unique, true);
});
test('public review query is limited and projects only anonymous public fields', async () => {
  let captured; const db = { collection: name => { assert.equal(name, 'reviews'); return { find: (query, options) => { captured = { query, options }; return { sort: () => ({ limit: count => { assert.equal(count, 2); return { toArray: async () => [{ _id: reviewId, rating: 5, comment: 'Good', createdAt: new Date(), patientId, doctorNotes: 'hidden' }] }; } }) }; } }; } };
  const reviews = await publicReviews(db, doctorId, 2);
  assert.deepEqual(captured.query, { doctorId }); assert.deepEqual(captured.options.projection, { rating: 1, comment: 1, createdAt: 1 });
  assert.equal('patientId' in reviews[0], false); assert.equal('doctorNotes' in reviews[0], false);
});
test('all new routes require authentication and still coexist with patient endpoints', async () => {
  for (const [method, path] of [['GET', '/api/appointments/doctor'], ['PATCH', `/api/appointments/${id}/status`], ['PATCH', `/api/appointments/${id}/notes`], ['POST', `/api/appointments/${id}/review`], ['GET', '/api/appointments/my']]) {
    const response = await app.request(path, { method }, {}); assert.equal(response.status, 401, `${method} ${path}`);
  }
});
