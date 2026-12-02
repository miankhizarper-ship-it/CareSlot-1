import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { getReadyDatabase } from '../db/mongo.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../lib/validation.js';
import { objectIdSchema, clinicNow } from '../lib/slots.js';
import { AppointmentError } from '../lib/appointments.js';
import { statusSchema, notesSchema, reviewSchema, queueSchema, queuePipeline, doctorProfileId, changeVisitStatus, saveVisitNotes, submitReview } from '../lib/visits.js';
export const visitRoutes = new Hono();
const failure = (error, c) => {
  if (error instanceof AppointmentError) return c.json({ success: false, error: error.message }, error.status);
  throw error;
};
visitRoutes.get('/doctor', requireAuth, requireRole('doctor'), async c => {
  const parsed = queueSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ success: false, error: 'Invalid queue date/status/view filter' }, 400);
  try {
    const db = await getReadyDatabase(c.env);
    const doctorId = await doctorProfileId(db, c.get('user')._id);
    const appointments = await db.collection('appointments').aggregate(queuePipeline(doctorId, parsed.data, clinicNow().date)).toArray();
    return c.json({ success: true, data: { appointments, timezone: 'Asia/Karachi' } });
  } catch (error) { return failure(error, c); }
});
for (const action of ['status', 'notes', 'review']) {
  visitRoutes.on(action === 'review' ? 'POST' : 'PATCH', `/:id/${action}`, requireAuth, requireRole(action === 'review' ? 'patient' : 'doctor'), async c => {
    if (!objectIdSchema.safeParse(c.req.param('id')).success) return c.json({ success: false, error: 'Invalid appointment id' }, 400);
    const parsed = await parseBody(c, action === 'status' ? statusSchema : action === 'notes' ? notesSchema : reviewSchema);
    if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
    try {
      const db = await getReadyDatabase(c.env);
      const id = new ObjectId(c.req.param('id'));
      if (action === 'review') {
        const review = await submitReview(db, c.get('user')._id, id, parsed.data);
        return c.json({ success: true, data: { review } }, 201);
      }
      const doctorId = await doctorProfileId(db, c.get('user')._id);
      const appointment = action === 'status' ? await changeVisitStatus(db, doctorId, id, parsed.data.status) : await saveVisitNotes(db, doctorId, id, parsed.data);
      return c.json({ success: true, data: { appointment } });
    } catch (error) { return failure(error, c); }
  });
}
