import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { literalRegex } from './discovery.js';
import { dateSchema, objectIdSchema, specialtySchema } from './slots.js';
import { appointmentStatuses } from '../db/schema.js';
import { AppointmentError } from './appointments.js';
const page = z.coerce.number().int().min(1).max(10000).default(1);
const q = z.string().trim().min(1).max(100).optional();
export const doctorsFilterSchema = z.object({ verificationStatus: z.enum(['pending','approved','rejected','all']).default('pending'), q, page }).strict();
export const usersFilterSchema = z.object({ q, role: z.enum(['patient','doctor','admin']).optional(), isActive: z.enum(['true','false']).optional(), page }).strict();
export const appointmentsFilterSchema = z.object({ q, status: z.enum(appointmentStatuses).optional(), date: dateSchema.optional(), doctorId: objectIdSchema.optional(), page }).strict();
export const verificationSchema = z.object({ status: z.enum(['approved','rejected']), rejectionReason: z.string().trim().max(1000).optional() }).strict().refine(value => value.status === 'rejected' || !value.rejectionReason, 'Rejection reason is only valid when rejecting');
export const userStatusSchema = z.object({ isActive: z.boolean() }).strict();
export const specialtyPatchSchema = specialtySchema.partial().extend({ isActive: z.boolean().optional() }).strict().refine(value => Object.keys(value).length > 0, 'At least one field required');
export const userProjection = { _id: 0, id: { $toString: '$_id' }, name: 1, email: 1, phone: { $ifNull: ['$phone',''] }, role: 1, isActive: { $ifNull: ['$isActive',true] }, createdAt: 1 };
const searchMatch = (query, fields) => ({ $match: { $or: fields.map(field => ({ [field]: { $regex: literalRegex(query), $options:'i' } })) } });
export function adminDoctorsPipeline(filters) {
  return [
    { $match: filters.verificationStatus === 'all' ? {} : { verificationStatus: filters.verificationStatus } },
    { $lookup:{ from:'users',localField:'userId',foreignField:'_id',as:'user' } }, { $unwind:{path:'$user',preserveNullAndEmptyArrays:true} },
    { $lookup:{from:'specialties',localField:'specialtyId',foreignField:'_id',as:'specialty'} },
    ...(filters.q ? [searchMatch(filters.q,['user.name','user.email','clinicName','city'])] : []),
    { $project:{_id:0,id:{$toString:'$_id'},name:'$user.name',email:'$user.email',phone:'$user.phone',isActive:'$user.isActive',clinicName:1,city:1,bio:1,experienceYears:1,consultationFee:1,verificationStatus:1,rejectionReason:1,verifiedAt:1,updatedAt:1,specialty:{$arrayElemAt:['$specialty.name',0]}} },
  ];
}
export function adminAppointmentsPipeline(filters) {
  const match={};
  if(filters.status)match.status=filters.status;
  if(filters.date)match.appointmentDate=filters.date;
  if(filters.doctorId)match.doctorId=new ObjectId(filters.doctorId);
  return [
    {$match:match},
    {$lookup:{from:'doctor_profiles',localField:'doctorId',foreignField:'_id',as:'doctor'}},{$unwind:{path:'$doctor',preserveNullAndEmptyArrays:true}},
    {$lookup:{from:'users',localField:'doctor.userId',foreignField:'_id',as:'doctorUser'}},
    {$lookup:{from:'users',localField:'patientId',foreignField:'_id',as:'patient'}},
    {$lookup:{from:'specialties',localField:'doctor.specialtyId',foreignField:'_id',as:'specialty'}},
    ...(filters.q?[searchMatch(filters.q,['doctorUser.name','patient.name','patient.email','doctor.clinicName','specialty.name'])]:[]),
    {$project:{_id:0,id:{$toString:'$_id'},doctorId:{$toString:'$doctorId'},appointmentDate:1,startTime:1,endTime:1,status:1,createdAt:1,updatedAt:1,doctorName:{$arrayElemAt:['$doctorUser.name',0]},patientName:{$arrayElemAt:['$patient.name',0]},patientEmail:{$arrayElemAt:['$patient.email',0]},clinicName:'$doctor.clinicName',specialty:{$arrayElemAt:['$specialty.name',0]}}},
  ];
}
export function adminUsersPipeline(filters) {
  const match={};if(filters.role)match.role=filters.role;
  if(filters.isActive==='false')match.isActive=false;
  if(filters.isActive==='true')match.isActive={$ne:false};
  return [{$match:match},...(filters.q?[searchMatch(filters.q,['name','email','phone'])]:[]),{$project:userProjection}];
}
export async function paginated(collection,pipeline,page,sort={createdAt:-1,id:1}) {
  const rows=await collection.aggregate([...pipeline,{$sort:sort},{$skip:(page-1)*25},{$limit:26}]).toArray();
  const hasMore=rows.length>25;return {items:rows.slice(0,25),page,hasMore};
}
export async function verifyDoctor(db,id,input,adminId) {
  const doctor=await db.collection('doctor_profiles').findOneAndUpdate({_id:id},{$set:{verificationStatus:input.status,rejectionReason:input.status==='rejected'?(input.rejectionReason||''):null,verifiedAt:new Date(),verifiedBy:adminId,updatedAt:new Date()}},{returnDocument:'after',projection:{_id:1,verificationStatus:1,rejectionReason:1,verifiedAt:1}});
  if(!doctor)throw new AppointmentError('Doctor profile not found',404);
  return {id:doctor._id.toString(),verificationStatus:doctor.verificationStatus,rejectionReason:doctor.rejectionReason,verifiedAt:doctor.verifiedAt};
}
export async function setUserStatus(db,id,input,adminId) {
  if(!input.isActive && id.toString()===adminId.toString())throw new AppointmentError('You cannot suspend your own account',409);
  const user=await db.collection('users').findOneAndUpdate({_id:id},{$set:{isActive:input.isActive,updatedAt:new Date()}},{returnDocument:'after',projection:{_id:1,name:1,email:1,phone:1,role:1,isActive:1,createdAt:1}});
  if(!user)throw new AppointmentError('User not found',404);
  return {id:user._id.toString(),name:user.name,email:user.email,phone:user.phone||'',role:user.role,isActive:user.isActive,createdAt:user.createdAt};
}
export async function patchSpecialty(db,id,input) {
  try {
    const item=await db.collection('specialties').findOneAndUpdate({_id:id},{$set:{...input,updatedAt:new Date()}},{returnDocument:'after',projection:{_id:1,name:1,slug:1,isActive:1}});
    if(!item)throw new AppointmentError('Specialty not found',404);
    return {id:item._id.toString(),name:item.name,slug:item.slug,isActive:item.isActive};
  } catch(error) {if(error.code===11000)throw new AppointmentError('Specialty slug already exists',409);throw error;}
}
export async function adminCancel(db,id,adminId) {
  const collection=db.collection('appointments');
  const record=await collection.findOneAndUpdate({_id:id,status:'confirmed'},{$set:{status:'cancelled',cancelledByAdminId:adminId,updatedAt:new Date()}},{returnDocument:'after',projection:{_id:1,status:1}});
  if(record)return {id:record._id.toString(),status:record.status};
  const exists=await collection.findOne({_id:id},{projection:{_id:1}});
  throw new AppointmentError(exists?'Only confirmed appointments can be cancelled':'Appointment not found',exists?409:404);
}
const countIf=status=>({$sum:{$cond:[{$eq:['$status',status]},1,0]}});
export const appointmentSummaryPipeline=[{$group:{_id:null,totalAppointments:{$sum:1},confirmedCount:countIf('confirmed'),completedCount:countIf('completed'),cancelledCount:countIf('cancelled'),noShowCount:countIf('no_show')}}];
export const specialtyAnalyticsPipeline=[
  {$lookup:{from:'doctor_profiles',localField:'doctorId',foreignField:'_id',as:'doctor'}},{$unwind:'$doctor'},
  {$group:{_id:'$doctor.specialtyId',appointmentCount:{$sum:1},completedCount:countIf('completed')}},
  {$lookup:{from:'specialties',localField:'_id',foreignField:'_id',as:'specialty'}},
  {$project:{_id:0,id:{$toString:'$_id'},name:{$ifNull:[{$arrayElemAt:['$specialty.name',0]},'Unknown specialty']},appointmentCount:1,completedCount:1}},{$sort:{appointmentCount:-1,name:1}},{$limit:10},
];
export const utilizationPipeline=[
  {$lookup:{from:'users',localField:'userId',foreignField:'_id',as:'user'}},
  {$lookup:{from:'specialties',localField:'specialtyId',foreignField:'_id',as:'specialty'}},
  {$lookup:{from:'appointments',let:{doctor:'$_id'},pipeline:[{$match:{$expr:{$eq:['$doctorId','$$doctor']}}},{$group:{_id:null,totalAppointments:{$sum:1},completed:countIf('completed'),cancelled:countIf('cancelled'),noShow:countIf('no_show')}}],as:'totals'}},
  {$project:{_id:0,id:{$toString:'$_id'},name:{$ifNull:[{$arrayElemAt:['$user.name',0]},'Unknown doctor']},specialty:{$arrayElemAt:['$specialty.name',0]},clinicName:1,totalAppointments:{$ifNull:[{$arrayElemAt:['$totals.totalAppointments',0]},0]},completed:{$ifNull:[{$arrayElemAt:['$totals.completed',0]},0]},cancelled:{$ifNull:[{$arrayElemAt:['$totals.cancelled',0]},0]},noShow:{$ifNull:[{$arrayElemAt:['$totals.noShow',0]},0]}}},{$sort:{totalAppointments:-1,name:1}},
];
export async function analytics(db) {
  const [appointmentRows,doctorRows,patients,ratingRows,topSpecialties,utilization]=await Promise.all([
    db.collection('appointments').aggregate(appointmentSummaryPipeline).toArray(),
    db.collection('doctor_profiles').aggregate([{ $group: {
      _id: null, totalDoctors: { $sum: 1 },
      approvedDoctorsCount: { $sum: { $cond: [{ $eq: ['$verificationStatus','approved'] },1,0] } },
      pendingDoctorsCount: { $sum: { $cond: [{ $eq: ['$verificationStatus','pending'] },1,0] } },
    } }]).toArray(),
    db.collection('users').countDocuments({role:'patient'}),db.collection('reviews').aggregate([{$group:{_id:null,averageRating:{$avg:'$rating'}}}]).toArray(),
    db.collection('appointments').aggregate(specialtyAnalyticsPipeline).toArray(),db.collection('doctor_profiles').aggregate(utilizationPipeline).toArray(),
  ]);
  const summary={totalAppointments:0,confirmedCount:0,completedCount:0,cancelledCount:0,noShowCount:0,totalDoctors:0,approvedDoctorsCount:0,pendingDoctorsCount:0,...appointmentRows[0],...doctorRows[0],totalPatients:patients,averageRating:ratingRows[0]?.averageRating||0};delete summary._id;
  const doctorUtilization=utilization.map(row=>({...row,utilizationRate:row.totalAppointments?row.completed/row.totalAppointments*100:0,appointmentShare:summary.totalAppointments?row.totalAppointments/summary.totalAppointments*100:0}));
  return {summary,topSpecialties,doctorUtilization,definitions:{period:'All time',utilizationRate:'Completed / total appointments × 100 (completion rate, not schedule occupancy)',appointmentShare:'Doctor appointments / all platform appointments × 100',averageRating:'Average across individual submitted review ratings'}};
}
