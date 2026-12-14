import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { exportInvoiceRows } from '@/lib/invoice-export.functions';
import { useQuery } from '@tanstack/react-query';
import { DatabaseBackup, Download, Upload, Cloud, Usb, Loader2, RefreshCw, ShieldCheck, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/lib/auth';
type Status = {connected:boolean;weekly:boolean;retention:number;lastDay?:string;lastUpload?:number;usbSelected:boolean;lastError?:string;uploading:boolean;files:{name:string;bytes:number}[];clientId:string};
async function native(action:string,body?:BodyInit,method='POST'){
  const {data}=await supabase.auth.getSession();const token=data.session?.access_token;
  if(!token)throw new Error('سجّل الدخول أولاً');
  const response=await fetch('/__desktop/'+action,{method,headers:{Authorization:`Bearer ${token}`,...(typeof body==='string'?{'content-type':'application/json'}:{})},...(body?{body}:{})});
  if(!response.ok){const result=await response.json();throw new Error(result.error||'تعذّر تنفيذ الطلب');}return response;
}
export function DesktopBackupSettings(){
  const exportRows=useServerFn(exportInvoiceRows);
  const excel=async()=>{if(busy)return;setBusy('excel');try{const rows=await exportRows();const {buildInvoicesXlsxBlob}=await import('@/lib/invoices-xlsx');const blob=buildInvoicesXlsxBlob(rows);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='mazaya-invoices.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),10_000);toast.success('تم تنزيل Excel للفواتير');}catch(e){toast.error(e instanceof Error?e.message:'تعذّر التصدير')}finally{setBusy('')}};
  const {role}=useAuth();const [busy,setBusy]=useState('');const [clientId,setClientId]=useState('');const [clientSecret,setClientSecret]=useState('');const file=useRef<HTMLInputElement>(null);const [restart,setRestart]=useState(false);
  const status=useQuery<Status>({queryKey:['desktop-backups'],queryFn:async()=> (await native('status',undefined,'GET')).json(),enabled:role==='admin',refetchInterval:30_000});
  const cloud=useQuery<{files:{id:string;name:string;createdTime:string;size:string}[]}>({queryKey:['desktop-drive-files'],queryFn:async()=> (await native('cloud-list')).json(),enabled:role==='admin'&&status.data?.connected===true,staleTime:30_000});
  useEffect(()=>{if(status.data?.clientId)setClientId(status.data.clientId)},[status.data?.clientId]);
  const run=async(action:string,body?:BodyInit)=>{if(busy)return;setBusy(action);try{
    const response=await native(action,body);
    if(action==='export'){const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1]||'mazaya-backup.mzy';a.click();setTimeout(()=>URL.revokeObjectURL(url),10_000);toast.success('تم حفظ النسخة؛ اختر مكان التنزيل أو الفلاش');}
    else {const result=await response.json();if(action==='connect')setClientSecret('');if(result.restartRequired)setRestart(true);toast.success(action==='connect'?'وافق في المتصفح ثم ارجع للمنظومة':result.restartRequired?'تم فحص النسخة وحماية البيانات الحالية؛ أعد تشغيل المنظومة للاسترجاع':'تم بنجاح');}
    await status.refetch();if(action==='upload'||action==='connect')await cloud.refetch();
  }catch(e){toast.error(e instanceof Error?e.message:'تعذّر التنفيذ')}finally{setBusy('')}};
  if(role!=='admin')return <p className="py-12 text-center text-muted-foreground">النسخ الاحتياطي متاح للمدير فقط.</p>;
  const s=status.data;const disabled=Boolean(busy);const date=(n?:number)=>n?new Date(n).toLocaleString('ar-LY'):'لم يتم الرفع بعد';
  return <div className="mx-auto max-w-3xl space-y-7 pb-28">
    <Button asChild variant="ghost" size="sm"><Link to="/settings/invoice"><ArrowRight />الإعدادات</Link></Button>
    <h1 className="flex items-center gap-3 text-2xl font-bold"><DatabaseBackup className="text-primary" />النسخ الاحتياطي</h1>
    {status.isPending&&<Loader2 className="mx-auto animate-spin" />}{status.isError&&<div role="alert"><p className="mb-3 text-destructive">تعذّر قراءة النسخ</p><Button onClick={()=>void status.refetch()} variant="outline">إعادة المحاولة</Button></div>}
    <section className="space-y-4 border-b pb-7"><h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="text-success" />النسخة اليومية على الجهاز</h2>
      <div className="flex flex-wrap gap-5 text-sm text-muted-foreground"><span>آخر نسخة يومية: {s?.lastDay||'قيد التجهيز'}</span><span>الفلاش: {s?.usbSelected?'تم اختيار المجلد':'اختياري'}</span></div>
      <div className="flex flex-wrap gap-3"><Button disabled={disabled} onClick={()=>void run('export')}>{busy==='export'?<Loader2 className="animate-spin" />:<Download />}تصدير نسخة كاملة</Button><Button disabled={disabled} variant="outline" onClick={()=>void excel()}>{busy==='excel'?<Loader2 className="animate-spin" />:<Download />}تنزيل Excel للفواتير</Button><Button disabled={disabled} variant="outline" onClick={()=>void run('usb')}><Usb />اختيار مجلد الفلاش</Button>{s?.usbSelected&&<Button disabled={disabled} variant="ghost" onClick={()=>void run('preferences',JSON.stringify({clearUsb:true}))}>إيقاف نسخ الفلاش</Button>}</div>
    </section>
    <section className="space-y-4 border-b pb-7"><div className="flex items-center justify-between gap-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><Cloud className="text-primary" />Google Drive الأسبوعي</h2><span className={s?.connected?'text-success':'text-muted-foreground'}>{s?.connected?'الحساب مربوط':'غير مربوط'}</span></div>
      {!s?.connected?<><label className="block text-sm">معرّف Google<input className="mt-2 w-full rounded-md border bg-background px-3 py-3" dir="ltr" value={clientId} onChange={e=>setClientId(e.target.value.trim())} /></label><label className="block text-sm">الرمز السري لربط Google<input type="password" autoComplete="off" className="mt-2 w-full rounded-md border bg-background px-3 py-3" dir="ltr" value={clientSecret} onChange={e=>setClientSecret(e.target.value)} /></label><Button disabled={disabled||!clientId||!clientSecret.trim()} onClick={()=>void run('connect',JSON.stringify({clientId,clientSecret}))}><Cloud />ربط حساب Google</Button></>:<><div className="flex flex-wrap items-center justify-between gap-4"><label className="flex items-center gap-3 text-sm"><Switch checked={s.weekly} disabled={disabled} onCheckedChange={weekly=>void run('preferences',JSON.stringify({weekly}))} />رفع تلقائي كل أسبوع عند توفر الإنترنت</label><Button variant="ghost" disabled={disabled} onClick={()=>void run('disconnect')}>فصل الحساب</Button></div><label className="flex items-center gap-3 text-sm">عدد النسخ المحفوظة<select className="rounded-md border bg-background p-2" value={s.retention} disabled={disabled} onChange={e=>void run('preferences',JSON.stringify({retention:Number(e.target.value)}))}>{[4,8,12,26,52].map(n=><option key={n} value={n}>{n} نسخة</option>)}</select></label><p className="text-sm text-muted-foreground">آخر رفع ناجح: {date(s.lastUpload)}</p><Button disabled={disabled||s.uploading} onClick={()=>void run('upload')}>{busy==='upload'||s.uploading?<Loader2 className="animate-spin" />:<Upload />}رفع نسخة الآن</Button></>}
      {s?.lastError&&<p className="text-sm text-destructive" role="alert">{s.lastError}</p>}
      {s?.connected&&<div className="divide-y">{cloud.data?.files.map(b=><div key={b.id} className="flex items-center justify-between gap-3 py-3"><span className="min-w-0 break-all text-xs">{b.name}</span><Button variant="outline" size="sm" disabled={disabled} onClick={()=>{if(window.confirm('استرجاع هذه النسخة؟ سيتم حفظ بياناتك الحالية أولاً، ثم تحتاج إعادة تشغيل.'))void run('cloud-restore',JSON.stringify({id:b.id}));}}><RefreshCw />استرجاع</Button></div>)}</div>}
    </section>
    <section className="space-y-4 border-b pb-7"><h2 className="text-lg font-semibold">استيراد نسخة من الجهاز أو الفلاش</h2><input ref={file} type="file" accept=".mzy" className="hidden" onChange={e=>{const selected=e.target.files?.[0];if(selected&&window.confirm('الاسترجاع يستبدل البيانات بعد إعادة التشغيل؛ سنحفظ نسخة من بياناتك الحالية أولاً.'))void run('restore',selected);e.target.value='';}} /><Button variant="outline" disabled={disabled} onClick={()=>file.current?.click()}>{busy==='restore'?<Loader2 className="animate-spin" />:<Upload />}استيراد وفحص النسخة</Button>{restart&&<Button disabled={disabled} onClick={()=>void run('restart')}>إعادة التشغيل وإكمال الاسترجاع</Button>}</section>
    <section><h2 className="mb-4 text-lg font-semibold">النسخ المحفوظة على الجهاز</h2><div className="divide-y">{s?.files.slice(0,15).map(b=><div key={b.name} className="flex flex-wrap justify-between gap-2 py-3 text-xs"><span className="break-all">{b.name}</span><span className="text-muted-foreground">{(b.bytes/1024/1024).toFixed(1)} MB</span></div>)}</div></section>
  </div>;
}
