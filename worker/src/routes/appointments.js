import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { getReadyDatabase } from '../db/mongo.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../lib/validation.js';
import { objectIdSchema } from '../lib/slots.js';
import { bookingSchema, rescheduleSchema, bookAppointment, rescheduleAppointment, cancelAppointment, mapAppointmentError, safeAppointment } from '../lib/appointments.js';

export const appointmentRoutes = new Hono();
appointmentRoutes.use('*', requireAuth, requireRole('patient'));
appointmentRoutes.get('/my', async c => {
  const db = await getReadyDatabase(c.env);
  const appointments = await db.collection('appointments').aggregate([
    { $match: { patientId: c.get('user')._id } }, { $sort: { appointmentDate: -1, startTime: -1, _id: -1 } },
    { $lookup: { from: 'doctor_profiles', localField: 'doctorId', foreignField: '_id', as: 'doctor' } },
    { $unwind: { path: '$doctor', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: 'users', localField: 'doctor.userId', foreignField: '_id', as: 'account' } },
    { $lookup: { from: 'specialties', localField: 'doctor.specialtyId', foreignField: '_id', as: 'specialty' } },
    { $lookup: { from: 'reviews', let: { visitId: '$_id', owner: '$patientId' }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$appointmentId', '$$visitId'] }, { $eq: ['$patientId', '$$owner'] }] } } }, { $project: { _id: 0, rating: 1, comment: 1, createdAt: 1 } }], as: 'reviews' } },
    { $project: { doctorNotes: { $ifNull: ['$doctorNotes', ''] }, followUpDate: { $ifNull: ['$followUpDate', null] }, review: { $ifNull: [{ $arrayElemAt: ['$reviews', 0] }, null] }, _id: 0, id: { $toString: '$_id' }, doctorId: { $toString: '$doctorId' }, appointmentDate: 1, startTime: 1, endTime: 1, reason: 1, status: 1, createdAt: 1, updatedAt: 1,
      doctorName: { $ifNull: [{ $arrayElemAt: ['$account.name', 0] }, 'Doctor unavailable'] }, specialty: { $arrayElemAt: ['$specialty.name', 0] }, clinicName: '$doctor.clinicName', consultationFee: '$doctor.consultationFee' } },
  ]).toArray();
  return c.json({ success: true, data: { appointments, timezone: 'Asia/Karachi' } });
});
appointmentRoutes.post('/', async c => {
  const parsed = await parseBody(c, bookingSchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  try {
    const db = await getReadyDatabase(c.env);
    const record = await bookAppointment(db, c.get('user')._id, parsed.data);
    return c.json({ success: true, data: { appointment: safeAppointment(record) } }, 201);
  } catch (error) { const mapped = mapAppointmentError(error); return c.json({ success: false, error: mapped.error }, mapped.status); }
});
for (const action of ['cancel', 'reschedule']) appointmentRoutes.patch(`/:id/${action}`, async c => {
  if (!objectIdSchema.safeParse(c.req.param('id')).success) return c.json({ success: false, error: 'Invalid appointment id' }, 400);
  let input;
  if (action === 'reschedule') {
    const parsed = await parseBody(c, rescheduleSchema);
    if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
    input = parsed.data;
  }
  try {
    const db = await getReadyDatabase(c.env);
    const id = new ObjectId(c.req.param('id'));
    const record = action === 'cancel' ? await cancelAppointment(db, c.get('user')._id, id) : await rescheduleAppointment(db, c.get('user')._id, id, input);
    return c.json({ success: true, data: { appointment: safeAppointment(record) } });
  } catch (error) { const mapped = mapAppointmentError(error); return c.json({ success: false, error: mapped.error }, mapped.status); }
});
