import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { dateSchema } from './slots.js';
export const discoverySchema = z.object({
  specialty: z.string().trim().min(1).max(100).optional(), city: z.string().trim().min(1).max(100).optional(),
  maxFee: z.string().trim().min(1).pipe(z.coerce.number().finite().min(0).max(1000000)).optional(), q: z.string().trim().min(1).max(100).optional(), date: dateSchema.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
}).strict();
export const literalRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function publicDoctorPipeline(filters = {}) {
  const match = { verificationStatus: 'approved' };
  if (filters.city) match.city = { $regex: `^${literalRegex(filters.city)}$`, $options: 'i' };
  if (filters.maxFee !== undefined) match.consultationFee = { $lte: filters.maxFee };
  const pipeline = [
    { $match: match },
    { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'account' } }, { $unwind: '$account' },
    { $match: { 'account.role': 'doctor', 'account.isActive': { $ne: false } } },
    { $lookup: { from: 'specialties', localField: 'specialtyId', foreignField: '_id', as: 'specialty' } }, { $unwind: '$specialty' },
    { $match: { 'specialty.isActive': true } },
  ];
  if (filters.specialty) {
    const text = { $regex: `^${literalRegex(filters.specialty)}$`, $options: 'i' };
    pipeline.push({ $match: { $or: [ ...(/^[a-f\d]{24}$/i.test(filters.specialty) ? [{ specialtyId: new ObjectId(filters.specialty) }] : []), { 'specialty.slug': text }, { 'specialty.name': text } ] } });
  }
  if (filters.q) {
    const text = { $regex: literalRegex(filters.q), $options: 'i' };
    pipeline.push({ $match: { $or: ['account.name', 'clinicName', 'bio', 'specialty.name'].map(key => ({ [key]: text })) } });
  }
  pipeline.push({ $project: {
    _id: 0, id: { $toString: '$_id' }, name: '$account.name', clinicName: 1, city: 1, bio: 1, experienceYears: 1, consultationFee: 1, verificationStatus: 1,
    specialty: { id: { $toString: '$specialty._id' }, name: '$specialty.name', slug: '$specialty.slug' },
    ratingAvg: { $ifNull: ['$ratingAvg', 0] }, reviewCount: { $ifNull: ['$reviewCount', 0] },
  } });
  return pipeline;
}
