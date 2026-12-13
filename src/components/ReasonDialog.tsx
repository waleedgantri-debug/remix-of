import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Loader2, AlertTriangle } from "lucide-react";

type Props = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  suggestions?: string[];
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
};

export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel = "تأكيد",
  cancelLabel = "إلغاء",
  suggestions = [],
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const trimmed = reason.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < 3;
  const valid = trimmed.length >= 3 && trimmed.length <= 500;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> {title}
          </DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        <div className="space-y-3">
          <label className="block text-sm font-medium">
            السبب <span className="text-destructive">*</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value.slice(0, 500))}
            rows={3}
            autoFocus
            placeholder="اكتب سبباً واضحاً (مثال: زبون رفض الجودة)"
            className="w-full resize-none rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <div className="flex items-center justify-between text-xs">
            <span className={tooShort ? "text-destructive" : "text-muted-foreground"}>
              {tooShort ? "السبب قصير جداً" : "مطلوب 3 أحرف على الأقل"}
            </span>
            <span className="text-muted-foreground tabular-nums">{trimmed.length}/500</span>
          </div>

          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setReason(s)}
                  className="rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-accent"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <div className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            ⚠️ سيُسجَّل هذا السبب باسمك في سجل المدير ولا يمكن حذفه.
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="flex-1 rounded-md border bg-background px-4 py-2.5 text-sm hover:bg-accent disabled:opacity-60"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={() => valid && onConfirm(trimmed)}
              disabled={!valid || busy}
              className="flex-1 rounded-md bg-destructive px-4 py-2.5 text-sm font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : confirmLabel}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
