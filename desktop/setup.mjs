import fs from 'node:fs';
import path from 'node:path';
export async function saveSetup(form,backend,license,publicUrl){
  const get=(k,max)=>String(form.get(k)||'').trim().slice(0,max);
  const business=get('business_name',120),phone=get('phone',30),extra=get('manager_phone',30),address=get('address',300),admin=get('admin_name',120),cashier=get('cashier_name',120),ap=get('admin_pin',6),cp=get('cashier_pin',6);
  if(!business||!phone||!address||!admin||!cashier||!/^\d{6}$/.test(ap)||!/^\d{6}$/.test(cp)||ap===cp)throw new Error('عبّي البيانات وحدّد رمزين مختلفين من 6 أرقام.');
  const logo=form.get('logo');if(!logo||typeof logo==='string'||!logo.size||logo.size>5*1024*1024||!['image/png','image/jpeg','image/webp'].includes(logo.type))throw new Error('اختار شعار PNG أو JPEG أو WebP بحجم أقل من 5 ميجا.');
  const name=`logo-${Date.now()}.${logo.type==='image/jpeg'?'jpg':logo.type.split('/')[1]}`;
  fs.mkdirSync(license.brandDir,{recursive:true});fs.writeFileSync(path.join(license.brandDir,name),Buffer.from(await logo.arrayBuffer()));
  await backend.db.system(async tx=>{
    const accounts=(await tx.query("SELECT id,email FROM auth.users WHERE email IN ('admin@pin.local','cashier@pin.local')")).rows;
    if(accounts.length!==2)throw new Error('الحسابات الأساسية غير متوفرة؛ راجع الدعم.');
    const ids=accounts.map(u=>u.id);
    if((await tx.query('SELECT pin FROM public.login_pins WHERE pin IN ($1,$2) AND NOT(user_id=ANY($3::uuid[]))',[ap,cp,ids])).rows.length)throw new Error('أحد الرموز مستخدم؛ اختر رمزاً آخر.');
    await tx.query('DELETE FROM public.login_pins WHERE user_id=ANY($1::uuid[])',[ids]);
    for(const u of accounts){const isAdmin=u.email==='admin@pin.local';await tx.query('UPDATE public.profiles SET full_name=$1 WHERE user_id=$2',[isAdmin?admin:cashier,u.id]);await tx.query('INSERT INTO public.login_pins(pin,user_id,label) VALUES($1,$2,$3)',[isAdmin?ap:cp,u.id,isAdmin?admin:cashier]);}
    const values=[business,`${publicUrl}/__brand/${name}`,phone,extra,address];
    const r=await tx.query('UPDATE public.business_settings SET business_name=$1,logo_url=$2,phone=$3,manager_phone=$4,address=$5,updated_at=now()',values);
    if(!r.affectedRows)await tx.query('INSERT INTO public.business_settings(business_name,logo_url,phone,manager_phone,address) VALUES($1,$2,$3,$4,$5)',values);
  });
  license.logoSaved();
}
