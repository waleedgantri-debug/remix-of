import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { offlineDb } from '@/lib/offline-db';
import { Button } from '@/components/ui/button';

export function DesktopDataReset() {
  const [desktop, setDesktop] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const queryClient = useQueryClient();
  useEffect(() => {
    let active = true;
    void fetch('/__desktop/available').then(async response => {
      if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
        const value = await response.json();
        if (active) { setDesktop(value.desktop === true); setPrepared(value.resetPending === true); }
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!desktop) return null;
  const remove = async () => {
    if (busy || prepared || confirmation !== '0000000000') return;
    if (!window.confirm('حذف جميع البيانات والحسابات والإعدادات والشعار؟ يتم الحذف عند إعادة التشغيل والعودة لتهيئة النشاط. يبقى ترخيص الجهاز ونسخ الأمان فقط.')) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('سجّل الدخول أولاً');
      const response = await fetch('/__desktop/delete-data', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ confirmation }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'تعذّر الحذف');
      setPrepared(true);
      toast.success("تم حفظ نسخة الأمان؛ أعد التشغيل لإكمال الحذف والتهيئة");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذّر تجهيز الحذف');
    } finally { setBusy(false); setConfirmation(''); }
  };
  const restart = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await offlineDb.transaction('rw', offlineDb.tables, async () => {
        for (const table of offlineDb.tables) await table.clear();
      });
      queryClient.clear();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('أغلق المنظومة وأعد فتحها لإكمال الحذف');
      const response = await fetch('/__desktop/restart', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('أغلق المنظومة وأعد فتحها لإكمال الحذف');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'أغلق المنظومة وأعد فتحها'); }
    finally { setBusy(false); }
  };
  return <section className="mt-8 space-y-4 border-t border-destructive pt-6">
    <h2 className="flex items-center gap-2 text-lg font-bold text-destructive"><AlertTriangle />حذف جميع البيانات نهائياً</h2>
    <p className="text-sm text-muted-foreground">يشمل الفواتير والعملاء والأصناف والمصروفات والموظفين والسجلات والأرشيف والحسابات والإعدادات والشعار وربط Google. يبقى ترخيص الجهاز؛ تعود المنظومة لتهيئة نشاط جديد.</p>
    <p className="text-sm text-muted-foreground">الحذف ممنوع حتى تأكيد رفع نسخة مطابقة لآخر بياناتك على Google Drive. ارفع نسخة من النسخ الاحتياطية، بعدها احذف.</p>
    <Button asChild variant="outline"><a href="/settings/backup">النسخ الاحتياطي ورفع نسخة على Google Drive</a></Button>
    <p className="text-sm text-muted-foreground">تُحفظ نسخة أمان قبل الحذف؛ النسخ السابقة على الجهاز والفلاش وGoogle Drive لا تُحذف.</p>
    <label className="block space-y-2 text-sm"><span>رمز التأكيد: عشرة أصفار</span><input aria-label="رمز تأكيد الحذف" type="password" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={10} value={confirmation} disabled={busy || prepared} onChange={event => setConfirmation(event.target.value)} className="w-full rounded-md border bg-background px-3 py-3 text-foreground" /></label>
    <Button variant="destructive" disabled={busy || prepared || confirmation !== '0000000000'} onClick={() => void remove()}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}حذف جميع البيانات</Button>
    {prepared && <div role="status" className="space-y-3"><p className="text-sm">البيانات الحالية باقية حتى إعادة التشغيل. نسخة الأمان محفوظة.</p><Button disabled={busy} onClick={() => void restart()}><Loader2 className={busy ? "animate-spin" : "hidden"} />إعادة التشغيل وإكمال الحذف</Button></div>}
  </section>;
}