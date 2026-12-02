import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { dateSchema, objectIdSchema, generateSlots } from './slots.js';
export const conflictMessage = 'This time slot has just been booked. Please select another slot.';
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const rescheduleSchema = z.object({ appointmentDate: dateSchema, startTime: time }).strict();
export const bookingSchema = rescheduleSchema.extend({ doctorId: objectIdSchema, reason: z.string().trim().min(1).max(1000) }).strict();
export class AppointmentError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
export function mapAppointmentError(error) {
  if (error.code === 11000) return { status: 409, error: conflictMessage };
  if (error instanceof AppointmentError) return { status: error.status, error: error.message };
  throw error;
}
export async function validSlot(db, doctorId, input, session, excludeId, now = new Date()) {
  const profile = await db.collection('doctor_profiles').findOne({ _id: doctorId, verificationStatus: 'approved' }, { session });
  if (!profile) throw new AppointmentError('Approved doctor not found', 404);
  const account = await db.collection('users').findOne({ _id: profile.userId, role: 'doctor', isActive: { $ne: false } }, { session });
  if (!account) throw new AppointmentError('Doctor unavailable', 404);
  const specialty = await db.collection('specialties').findOne({ _id: profile.specialtyId, isActive: true }, { session });
  if (!specialty) throw new AppointmentError('Doctor specialty is inactive', 409);
  const schedule = await db.collection('doctor_schedules').findOne({ doctorId, dayOfWeek: new Date(`${input.appointmentDate}T00:00:00Z`).getUTCDay() }, { session });
  const query = { doctorId, appointmentDate: input.appointmentDate, status: { $ne: 'cancelled' }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) };
  const occupied = await db.collection('appointments').find(query, { session }).toArray();
  const slot = generateSlots(schedule, input.appointmentDate, occupied, now).find(item => item.startTime === input.startTime);
  if (!slot || slot.reason === 'past') throw new AppointmentError('Select a future slot within the doctor’s current schedule', 400);
  if (!slot.available) throw new AppointmentError(conflictMessage, 409);
  return slot;
}
export async function inTransaction(db, operation) {
  const session = db.client.startSession();
  try { return await session.withTransaction(() => operation(session)); }
  finally { await session.endSession(); }
}
export async function bookAppointment(db, patientId, input) {
  return inTransaction(db, async session => {
    const doctorId = new ObjectId(input.doctorId);
    // This shared write lock serializes bookings with profile/schedule edits and
    // other bookings even when different start times could overlap.
    await db.collection('doctor_profiles').updateOne({ _id: doctorId }, { $inc: { bookingRevision: 1 } }, { session });
    const slot = await validSlot(db, doctorId, input, session);
    const now = new Date();
    const record = { patientId, doctorId, appointmentDate: input.appointmentDate, startTime: slot.startTime, endTime: slot.endTime, reason: input.reason, status: 'confirmed', createdAt: now, updatedAt: now };
    record._id = (await db.collection('appointments').insertOne(record, { session })).insertedId;
    return record;
  });
}
export async function rescheduleAppointment(db, patientId, id, input) {
  return inTransaction(db, async session => {
    const appointments = db.collection('appointments');
    const filter = { _id: id, patientId, status: 'confirmed' };
    const existing = await appointments.findOne({ _id: id, patientId }, { session });
    if (!existing) throw new AppointmentError('Appointment not found', 404);
    if (existing.status !== 'confirmed') throw new AppointmentError('Only confirmed appointments can be rescheduled', 409);
    await db.collection('doctor_profiles').updateOne({ _id: existing.doctorId }, { $inc: { bookingRevision: 1 } }, { session });
    const slot = await validSlot(db, existing.doctorId, input, session, id);
    const record = await appointments.findOneAndUpdate(filter, { $set: { appointmentDate: input.appointmentDate, startTime: slot.startTime, endTime: slot.endTime, updatedAt: new Date() } }, { session, returnDocument: 'after' });
    if (!record) throw new AppointmentError('Appointment changed. Please refresh.', 409);
    return record;
  });
}
export async function cancelAppointment(db, patientId, id) {
  const collection = db.collection('appointments');
  const record = await collection.findOneAndUpdate({ _id: id, patientId, status: 'confirmed' }, { $set: { status: 'cancelled', updatedAt: new Date() } }, { returnDocument: 'after' });
  if (record) return record;
  const own = await collection.findOne({ _id: id, patientId });
  throw new AppointmentError(own ? 'Only confirmed appointments can be cancelled' : 'Appointment not found', own ? 409 : 404);
}
export const safeAppointment = record => ({ id: record._id.toString(), doctorId: record.doctorId.toString(), appointmentDate: record.appointmentDate, startTime: record.startTime, endTime: record.endTime, reason: record.reason, status: record.status, createdAt: record.createdAt, updatedAt: record.updatedAt });
