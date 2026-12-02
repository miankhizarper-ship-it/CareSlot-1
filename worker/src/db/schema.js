// Canonical statuses: every allowed status except cancelled occupies the slot.
export const appointmentStatuses = ['pending', 'confirmed', 'completed', 'no_show', 'cancelled'];
export const occupyingStatuses = appointmentStatuses.filter(status => status !== 'cancelled');
export const appointmentValidator = { $jsonSchema: {
  bsonType: 'object', required: ['doctorId', 'appointmentDate', 'startTime', 'status'],
  properties: {
    doctorId: { bsonType: 'objectId' },
    appointmentDate: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    startTime: { bsonType: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
    status: { enum: appointmentStatuses },
  },
} };
export const indexDefinitions = [
  ['users', { clerkUserId: 1 }, { unique: true, name: 'users_clerk_id_unique', partialFilterExpression: { clerkUserId: { $type: 'string' } } }],
  ['reviews', { appointmentId: 1 }, { unique: true, name: 'review_appointment_unique' }],
  ['users', { email: 1 }, { unique: true, name: 'users_email_unique', collation: { locale: 'en', strength: 2 } }],
  ['specialties', { slug: 1 }, { unique: true, name: 'specialties_slug_unique' }],
  ['doctor_profiles', { userId: 1 }, { unique: true, name: 'doctor_user_unique' }],
  ['doctor_profiles', { verificationStatus: 1, city: 1, specialtyId: 1 }, { name: 'doctor_discovery' }],
  ['doctor_schedules', { doctorId: 1, dayOfWeek: 1 }, { unique: true, name: 'doctor_day_unique' }],
  ['appointments', { doctorId: 1, appointmentDate: 1, startTime: 1 }, {
    name: 'appointment_occupied_slot_unique', unique: true,
    partialFilterExpression: { status: { $in: occupyingStatuses } },
  }],
];
export async function ensureAppointmentSchema(db) {
  try { await db.createCollection('appointments', { validator: appointmentValidator, validationLevel: 'strict', validationAction: 'error' }); }
  catch (error) {
    if (error.code !== 48 && error.codeName !== 'NamespaceExists') throw error;
    await db.command({ collMod: 'appointments', validator: appointmentValidator, validationLevel: 'strict', validationAction: 'error' });
  }
}
export const defaultSpecialties = [
  ['General Physician', 'general-physician'], ['Dermatologist', 'dermatologist'],
  ['Dentist', 'dentist'], ['Cardiologist', 'cardiologist'],
];
export async function seedSpecialties(db) {
  const collection = db.collection('specialties');
  if (await collection.countDocuments({}, { limit: 1 })) return;
  for (const [name, slug] of defaultSpecialties) {
    try { await collection.updateOne({ slug }, { $setOnInsert: { name, slug, isActive: true, createdAt: new Date() } }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
  }
}
