import { z } from 'zod';
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ObjectId');
export const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm (00:00–23:59)');
export const daySchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6), enabled: z.boolean(),
  startTime: timeSchema, endTime: timeSchema,
  slotDurationMins: z.union([z.literal(15), z.literal(20), z.literal(30), z.literal(45), z.literal(60)]),
}).strict().superRefine((day, ctx) => {
  if (day.enabled && minutes(day.endTime) - minutes(day.startTime) < day.slotDurationMins) {
    ctx.addIssue({ code: 'custom', message: 'Working window must contain at least one full slot', path: ['endTime'] });
  }
});
export const scheduleSchema = z.object({ days: z.array(daySchema).length(7) }).strict().refine(
  value => new Set(value.days.map(day => day.dayOfWeek)).size === 7,
  'Include each day 0–6 exactly once',
);
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');
export function clinicNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
export function generateSlots(schedule, date, appointments = [], now = new Date()) {
  if (!schedule?.enabled) return [];
  // Stored Mongo documents also contain _id, doctorId and updatedAt. Keep
  // strict validation at the write boundary, but validate only slot fields here.
  const { dayOfWeek, enabled, startTime, endTime, slotDurationMins } = schedule;
  const parsed = daySchema.parse({ dayOfWeek, enabled, startTime, endTime, slotDurationMins });
  dateSchema.parse(date);
  const current = clinicNow(now);
  const format = number => `${String(Math.floor(number / 60)).padStart(2, '0')}:${String(number % 60).padStart(2, '0')}`;
  const result = [];
  for (let start = minutes(parsed.startTime); start + parsed.slotDurationMins <= minutes(parsed.endTime); start += parsed.slotDurationMins) {
    const end = start + parsed.slotDurationMins;
    const booked = appointments.some(appointment => appointment.status !== 'cancelled' && (
      appointment.endTime ? minutes(appointment.startTime) < end && minutes(appointment.endTime) > start : appointment.startTime === format(start)
    ));
    const past = date < current.date || (date === current.date && format(start) <= current.time);
    result.push({ startTime: format(start), endTime: format(end), available: !booked && !past, reason: past ? 'past' : booked ? 'booked' : null });
  }
  return result;
}
export const emptyWeek = () => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, enabled: false, startTime: '09:00', endTime: '17:00', slotDurationMins: 20 }));
export const profileSchema = z.object({
  specialtyId: objectIdSchema, clinicName: z.string().trim().min(2).max(150), city: z.string().trim().min(2).max(100),
  bio: z.string().trim().max(2000), experienceYears: z.number().int().min(0).max(80), consultationFee: z.number().min(0).max(1000000),
}).strict();
export const specialtySchema = z.object({ name: z.string().trim().min(2).max(100), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100) }).strict();
