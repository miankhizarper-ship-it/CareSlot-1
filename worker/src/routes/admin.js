import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { getReadyDatabase } from '../db/mongo.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseBody } from '../lib/validation.js';
import { objectIdSchema } from '../lib/slots.js';
import { AppointmentError } from '../lib/appointments.js';
import { doctorsFilterSchema,usersFilterSchema,appointmentsFilterSchema,verificationSchema,userStatusSchema,specialtyPatchSchema,adminDoctorsPipeline,adminUsersPipeline,adminAppointmentsPipeline,paginated,verifyDoctor,setUserStatus,patchSpecialty,adminCancel,analytics } from '../lib/admin.js';
// Dependencies may be supplied by contract tests; production always uses real auth/database.
export function createAdminRoutes({ authenticate=requireAuth, database=getReadyDatabase }={}) {
  const routes=new Hono();routes.use('*',authenticate,requireRole('admin'));
  for(const [path,schema,collection,pipeline] of [['doctors',doctorsFilterSchema,'doctor_profiles',adminDoctorsPipeline],['users',usersFilterSchema,'users',adminUsersPipeline],['appointments',appointmentsFilterSchema,'appointments',adminAppointmentsPipeline]]) {
    routes.get(`/${path}`,async c=>{
      const parsed=schema.safeParse(c.req.query());if(!parsed.success)return c.json({success:false,error:'Invalid admin list filters'},400);
      const db=await database(c.env);const result=await paginated(db.collection(collection),pipeline(parsed.data),parsed.data.page,path==='doctors'?{updatedAt:-1,id:1}:undefined);
      return c.json({success:true,data:{[path]:result.items,page:result.page,hasMore:result.hasMore}});
    });
  }
  routes.get('/specialties',async c=>{const db=await database(c.env);const specialties=await db.collection('specialties').find({},{projection:{name:1,slug:1,isActive:1}}).sort({name:1}).toArray();return c.json({success:true,data:{specialties:specialties.map(item=>({id:item._id.toString(),name:item.name,slug:item.slug,isActive:item.isActive}))}});});
  routes.get('/analytics',async c=>c.json({success:true,data:await analytics(await database(c.env))}));
  for(const [path,schema,operation] of [['doctors/:id/verification',verificationSchema,verifyDoctor],['users/:id/status',userStatusSchema,setUserStatus],['specialties/:id',specialtyPatchSchema,patchSpecialty],['appointments/:id/cancel',null,adminCancel]]) {
    routes.patch(`/${path}`,async c=>{
      if(!objectIdSchema.safeParse(c.req.param('id')).success)return c.json({success:false,error:'Invalid resource id'},400);
      const parsed=schema?await parseBody(c,schema):{data:null};if(parsed.error)return c.json({success:false,error:parsed.error},400);
      try {
        const db=await database(c.env);const id=new ObjectId(c.req.param('id'));const adminId=c.get('user')._id;
        const result=schema?await operation(db,id,parsed.data,adminId):await operation(db,id,adminId);
        return c.json({success:true,data:{result}});
      } catch(error) {if(error instanceof AppointmentError)return c.json({success:false,error:error.message},error.status);throw error;}
    });
  }
  return routes;
}
export const adminRoutes=createAdminRoutes();
