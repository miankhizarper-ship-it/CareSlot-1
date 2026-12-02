import { publicReviews } from '../lib/visits.js';
import { discoverySchema, publicDoctorPipeline } from '../lib/discovery.js';
import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { getReadyDatabase } from '../db/mongo.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../lib/validation.js';
import { objectIdSchema, profileSchema, scheduleSchema, specialtySchema, dateSchema, emptyWeek, generateSlots } from '../lib/slots.js';

export const specialtyRoutes = new Hono();
specialtyRoutes.get('/', async c => {
  const db = await getReadyDatabase(c.env);
  const specialties = await db.collection('specialties').find({ isActive: true }, { projection: { name: 1, slug: 1 } }).sort({ name: 1 }).toArray();
  return c.json({ success: true, data: { specialties: specialties.map(item => ({ id: item._id.toString(), name: item.name, slug: item.slug })) } });
});
specialtyRoutes.post('/', requireAuth, requireRole('admin'), async c => {
  const parsed = await parseBody(c, specialtySchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  const db = await getReadyDatabase(c.env);
  const item = { ...parsed.data, isActive: true, createdAt: new Date() };
  try {
    const { insertedId } = await db.collection('specialties').insertOne(item);
    return c.json({ success: true, data: { specialty: { id: insertedId.toString(), ...item } } }, 201);
  } catch (error) {
    if (error.code === 11000) return c.json({ success: false, error: 'Specialty slug already exists' }, 409);
    throw error;
  }
});
export const doctorRoutes = new Hono();
doctorRoutes.use('/me', requireAuth, requireRole('doctor'));
doctorRoutes.use('/me/*', requireAuth, requireRole('doctor'));
const ownProfile = (db, c) => db.collection('doctor_profiles').findOne({ userId: c.get('user')._id });
const serialize = profile => profile ? { id: profile._id.toString(), specialtyId: profile.specialtyId.toString(), clinicName: profile.clinicName, city: profile.city, bio: profile.bio, experienceYears: profile.experienceYears, consultationFee: profile.consultationFee, verificationStatus: profile.verificationStatus } : null;
doctorRoutes.get('/me', async c => {
  const db = await getReadyDatabase(c.env);
  return c.json({ success: true, data: { profile: serialize(await ownProfile(db, c)) } });
});
doctorRoutes.put('/me', async c => {
  const parsed = await parseBody(c, profileSchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  const db = await getReadyDatabase(c.env);
  const fields = { ...parsed.data, specialtyId: new ObjectId(parsed.data.specialtyId) };
  if (!await db.collection('specialties').findOne({ _id: fields.specialtyId, isActive: true })) return c.json({ success: false, error: 'Active specialty not found' }, 400);
  try {
    const profile = await db.collection('doctor_profiles').findOneAndUpdate({ userId: c.get('user')._id }, {
      $set: { ...fields, verificationStatus: 'pending', updatedAt: new Date() },
      $setOnInsert: { createdAt: new Date() },
    }, { upsert: true, returnDocument: 'after' });
    return c.json({ success: true, data: { profile: serialize(profile) } });
  } catch (error) {
    if (error.code === 11000) return c.json({ success: false, error: 'Profile was created concurrently. Please retry.' }, 409);
    throw error;
  }
});
doctorRoutes.get('/me/schedule', async c => {
  const db = await getReadyDatabase(c.env);
  const profile = await ownProfile(db, c);
  if (!profile) return c.json({ success: false, error: 'Create your doctor profile first' }, 404);
  const stored = await db.collection('doctor_schedules').find({ doctorId: profile._id }).toArray();
  return c.json({ success: true, data: { days: emptyWeek().map(day => { const saved = stored.find(item => item.dayOfWeek === day.dayOfWeek); return saved ? { dayOfWeek: saved.dayOfWeek, enabled: saved.enabled, startTime: saved.startTime, endTime: saved.endTime, slotDurationMins: saved.slotDurationMins } : day; }) } });
});
doctorRoutes.put('/me/schedule', async c => {
  const parsed = await parseBody(c, scheduleSchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  const db = await getReadyDatabase(c.env);
  const profile = await ownProfile(db, c);
  if (!profile) return c.json({ success: false, error: 'Create your doctor profile first' }, 404);
  // Multi-document updates are committed together; Atlas supports transactions.
  const session = db.client.startSession();
  try {
    await session.withTransaction(async () => {
      await db.collection('doctor_profiles').updateOne({ _id: profile._id }, { $inc: { bookingRevision: 1 } }, { session });
      for (const day of parsed.data.days) await db.collection('doctor_schedules').updateOne(
        { doctorId: profile._id, dayOfWeek: day.dayOfWeek }, { $set: { ...day, updatedAt: new Date() } }, { upsert: true, session },
      );
    });
  } catch (error) {
    if (error.code === 11000) return c.json({ success: false, error: 'Schedule changed concurrently. Please retry.' }, 409);
    throw error;
  } finally { await session.endSession(); }
  return c.json({ success: true, data: { days: parsed.data.days } });
});
doctorRoutes.get('/:doctorId/slots', async c => {
  const id = objectIdSchema.safeParse(c.req.param('doctorId'));
  const date = dateSchema.safeParse(c.req.query('date'));
  if (!id.success || !date.success) return c.json({ success: false, error: 'Valid doctorId and calendar date YYYY-MM-DD required' }, 400);
  const db = await getReadyDatabase(c.env);
  const profile = await db.collection('doctor_profiles').findOne({ _id: new ObjectId(id.data) });
  if (!profile) return c.json({ success: false, error: 'Doctor not found' }, 404);
  const account = await db.collection('users').findOne({ _id: profile.userId, role: 'doctor', isActive: { $ne: false } });
  if (!account) return c.json({ success: false, error: 'Doctor not found' }, 404);
  const schedule = await db.collection('doctor_schedules').findOne({ doctorId: profile._id, dayOfWeek: new Date(`${date.data}T00:00:00Z`).getUTCDay() });
  const appointments = await db.collection('appointments').find({ doctorId: profile._id, appointmentDate: date.data, status: { $ne: 'cancelled' } }, { projection: { startTime: 1, endTime: 1, status: 1 } }).toArray();
  const slots = generateSlots(schedule, date.data, appointments);
  const approved = profile.verificationStatus === 'approved';
  const reason = !approved ? 'Doctor is not approved. Slots are a preview only.' : !schedule?.enabled ? 'No working schedule for this day.' : 'Select an available slot. Availability is revalidated when booking.';
  return c.json({ success: true, data: {
    doctorId: profile._id.toString(), date: date.data, timezone: 'Asia/Karachi',
    verificationStatus: profile.verificationStatus, consultationFee: profile.consultationFee, clinicName: profile.clinicName,
    hasSchedule: !!schedule?.enabled, previewOnly: !approved, message: reason,
    slots: slots.map(slot => ({ ...slot, available: approved && slot.available, reason: !approved && slot.available ? 'not_approved' : slot.reason })),
    // Pending doctors can inspect candidates without advertising bookable availability.
    candidateSlots: slots,
  } });
});

// Register after /me routes so a literal current-user path never becomes an id.
doctorRoutes.get('/', async c => {
  const parsed = discoverySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ success: false, error: 'Invalid discovery filters' }, 400);
  const db = await getReadyDatabase(c.env);
  const filters = parsed.data;
  const doctors = await db.collection('doctor_profiles').aggregate([
    ...publicDoctorPipeline(filters), { $sort: { name: 1, id: 1 } },
    { $skip: (filters.page - 1) * 20 }, { $limit: 21 },
  ]).toArray();
  const hasMore = doctors.length > 20;
  doctors.splice(20);
  await Promise.all(doctors.map(async doctor => { doctor.reviews = await publicReviews(db, new ObjectId(doctor.id), 2); }));
  if (filters.date) await Promise.all(doctors.map(async doctor => {
    const doctorId = new ObjectId(doctor.id);
    const schedule = await db.collection('doctor_schedules').findOne({ doctorId, dayOfWeek: new Date(`${filters.date}T00:00:00Z`).getUTCDay() });
    const appointments = await db.collection('appointments').find({ doctorId, appointmentDate: filters.date, status: { $ne: 'cancelled' } }).toArray();
    doctor.availableSlotCount = generateSlots(schedule, filters.date, appointments).filter(slot => slot.available).length;
  }));
  return c.json({ success: true, data: { doctors, page: filters.page, hasMore, timezone: 'Asia/Karachi' } });
});
doctorRoutes.get('/:doctorId', async c => {
  if (!objectIdSchema.safeParse(c.req.param('doctorId')).success) return c.json({ success: false, error: 'Invalid doctor id' }, 400);
  const db = await getReadyDatabase(c.env);
  const id = new ObjectId(c.req.param('doctorId'));
  const [doctor] = await db.collection('doctor_profiles').aggregate([{ $match: { _id: id } }, ...publicDoctorPipeline()]).toArray();
  if (!doctor) return c.json({ success: false, error: 'Doctor not found' }, 404);
  doctor.reviews = await publicReviews(db, id, 20);
  const schedules = await db.collection('doctor_schedules').find({ doctorId: id }, { projection: { _id: 0, doctorId: 0, updatedAt: 0 } }).sort({ dayOfWeek: 1 }).toArray();
  return c.json({ success: true, data: { doctor: { ...doctor, schedules }, timezone: 'Asia/Karachi' } });
});
