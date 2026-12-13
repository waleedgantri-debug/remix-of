import { useEffect, useState } from "react";
import { AlertTriangle, Check, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  getSyncSnapshot,
  refreshSyncStatus,
  subscribeSyncStatus,
  syncPendingInvoices,
  type SyncSnapshot,
} from "@/lib/offline-sync";

export function SyncStatusBadge() {
  const [status, setStatus] = useState<SyncSnapshot>(getSyncSnapshot());

  useEffect(() => {
    void refreshSyncStatus();
    return subscribeSyncStatus(() => setStatus({ ...getSyncSnapshot() }));
  }, []);

  const retry = async () => {
    if (!status.online) {
      toast.info("الحفظ ينتظر رجوع الاتصال؛ لا تُعتمد فاتورة قبل التأكيد");
      return;
    }
    await syncPendingInvoices(true);
    const latest = getSyncSnapshot();
    if (latest.errors > 0) toast.error("بعض الفواتير تحتاج مراجعة قبل رفعها");
    else if (latest.pending === 0) toast.success("كل الفواتير متزامنة");
  };

  const label = status.syncing
    ? "جارٍ رفع الفواتير"
    : !status.online
      ? status.pending > 0 ? `محفوظ محلياً: ${status.pending}` : "دون إنترنت"
      : status.errors > 0
        ? `تحتاج مراجعة: ${status.errors}`
        : status.pending > 0
          ? `قيد المزامنة: ${status.pending}`
          : "كل البيانات متزامنة";

  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      onClick={retry}
      title={status.errors > 0 ? "اضغط لإعادة محاولة رفع الفواتير" : "حالة حفظ ومزامنة الفواتير"}
      className="flex min-h-9 items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-bold text-card-foreground shadow-sm ring-1 ring-border transition hover:bg-accent"
    >
      {status.syncing ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
      ) : !status.online ? (
        <CloudOff className="h-3.5 w-3.5 text-muted-foreground" />
      ) : status.errors > 0 ? (
        <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
      ) : status.pending > 0 ? (
        <RefreshCw className="h-3.5 w-3.5 text-primary" />
      ) : (
        <Check className="h-3.5 w-3.5 text-success" />
      )}
      <span className="hidden md:inline">{label}</span>
      {(status.errors > 0 || status.pending > 0 || !status.online) && (
        <span className="md:hidden">{status.errors > 0 ? status.errors : status.pending > 0 ? status.pending : "—"}</span>
      )}
    </Button>
  );
}
