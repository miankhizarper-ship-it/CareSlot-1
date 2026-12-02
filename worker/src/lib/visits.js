import { z } from 'zod';
import { dateSchema } from './slots.js';
import { appointmentStatuses } from '../db/schema.js';
import { AppointmentError, inTransaction, safeAppointment } from './appointments.js';
export const statusSchema = z.object({ status: z.enum(['completed', 'cancelled', 'no_show']) }).strict();
export const notesSchema = z.object({ doctorNotes: z.string().trim().max(10000), followUpDate: dateSchema.nullable().optional() }).strict();
export const reviewSchema = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).default('') }).strict();
export const queueSchema = z.object({ date: dateSchema.optional(), status: z.enum(appointmentStatuses).optional(), view: z.enum(['today', 'upcoming', 'all']).default('today') }).strict();
export const safeReview = review => review ? { id: review._id.toString(), rating: review.rating, comment: review.comment, createdAt: review.createdAt } : null;
export function queuePipeline(doctorId, filters, today) {
  const match = { doctorId };
  if (filters.status) match.status = filters.status;
  if (filters.date) match.appointmentDate = filters.date;
  else if (filters.view === 'today') match.appointmentDate = today;
  else if (filters.view === 'upcoming') match.appointmentDate = { $gte: today };
  return [
    { $match: match }, { $sort: { appointmentDate: 1, startTime: 1, _id: 1 } },
    { $lookup: { from: 'users', localField: 'patientId', foreignField: '_id', as: 'patient' } },
    { $lookup: { from: 'reviews', localField: '_id', foreignField: 'appointmentId', as: 'reviews' } },
    { $project: { _id: 0, id: { $toString: '$_id' }, appointmentDate: 1, startTime: 1, endTime: 1, reason: 1, status: 1,
      doctorNotes: { $ifNull: ['$doctorNotes', ''] }, followUpDate: { $ifNull: ['$followUpDate', null] },
      patient: { name: { $arrayElemAt: ['$patient.name', 0] }, email: { $arrayElemAt: ['$patient.email', 0] }, phone: { $arrayElemAt: ['$patient.phone', 0] } },
      review: { $ifNull: [{ $arrayElemAt: [{ $map: { input: '$reviews', as: 'r', in: { id: { $toString: '$$r._id' }, rating: '$$r.rating', comment: '$$r.comment', createdAt: '$$r.createdAt' } } }, 0] }, null] },
    } },
  ];
}
export async function doctorProfileId(db, userId) {
  const profile = await db.collection('doctor_profiles').findOne({ userId }, { projection: { _id: 1 } });
  if (!profile) throw new AppointmentError('Create your doctor profile first', 404);
  return profile._id;
}
export function validateTransition(from, to) {
  if (from !== 'confirmed' || !['completed', 'cancelled', 'no_show'].includes(to)) throw new AppointmentError('Only confirmed appointments can transition to completed, cancelled or no_show', 409);
}
export async function changeVisitStatus(db, doctorId, id, status) {
  const visits = db.collection('appointments');
  const own = await visits.findOne({ _id: id, doctorId });
  if (!own) throw new AppointmentError('Appointment not found', 404);
  validateTransition(own.status, status);
  const result = await visits.findOneAndUpdate({ _id: id, doctorId, status: 'confirmed' }, { $set: { status, updatedAt: new Date() } }, { returnDocument: 'after' });
  if (!result) throw new AppointmentError('Appointment changed. Please refresh.', 409);
  return { ...safeAppointment(result), doctorNotes: result.doctorNotes || '', followUpDate: result.followUpDate ?? null };
}
export async function saveVisitNotes(db, doctorId, id, input) {
  const visits = db.collection('appointments');
  const record = await visits.findOneAndUpdate({ _id: id, doctorId, status: { $in: ['confirmed', 'completed'] } }, { $set: { ...input, updatedAt: new Date() } }, { returnDocument: 'after' });
  if (!record) {
    const own = await visits.findOne({ _id: id, doctorId });
    throw new AppointmentError(own ? 'Notes may only be edited on confirmed or completed visits' : 'Appointment not found', own ? 409 : 404);
  }
  return { ...safeAppointment(record), doctorNotes: record.doctorNotes || '', followUpDate: record.followUpDate ?? null };
}
export async function submitReview(db, patientId, appointmentId, input) {
  try {
    return await inTransaction(db, async session => {
      const appointment = await db.collection('appointments').findOne({ _id: appointmentId, patientId }, { session });
      if (!appointment) throw new AppointmentError('Appointment not found', 404);
      if (appointment.status !== 'completed') throw new AppointmentError('Only completed visits can be reviewed', 409);
      const doctorId = appointment.doctorId;
      // Shared doctor write serializes all rating recalculations with other reviews.
      const locked = await db.collection('doctor_profiles').updateOne({ _id: doctorId }, { $inc: { bookingRevision: 1 } }, { session });
      if (!locked.matchedCount) throw new AppointmentError('Doctor profile not found', 404);
      const reviews = db.collection('reviews');
      if (await reviews.findOne({ appointmentId }, { session })) throw new AppointmentError('This appointment has already been reviewed', 409);
      const record = { appointmentId, patientId, doctorId, ...input, createdAt: new Date() };
      record._id = (await reviews.insertOne(record, { session })).insertedId;
      const [summary] = await reviews.aggregate([{ $match: { doctorId } }, { $group: { _id: null, ratingAvg: { $avg: '$rating' }, reviewCount: { $sum: 1 } } }], { session }).toArray();
      await db.collection('doctor_profiles').updateOne({ _id: doctorId }, { $set: { ratingAvg: summary.ratingAvg, reviewCount: summary.reviewCount } }, { session });
      return safeReview(record);
    });
  } catch (error) {
    if (error.code === 11000) throw new AppointmentError('This appointment has already been reviewed', 409);
    throw error;
  }
}
export async function publicReviews(db, doctorId, limit = 5) {
  const rows = await db.collection('reviews').find({ doctorId }, { projection: { rating: 1, comment: 1, createdAt: 1 } }).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
  // Do not publish patient identities, appointment ids, contact details or visit dates.
  return rows.map(safeReview);
}
