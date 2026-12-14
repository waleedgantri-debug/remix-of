import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useIsFetching } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

export function PageLoadingIndicator() {
  return <div role="status" aria-label="جارٍ التحميل" className="no-print fixed inset-0 z-[60] grid place-items-center bg-background/85">
    <div className="flex flex-col items-center gap-4">
      <div className="grid h-20 w-20 place-items-center rounded-full border border-primary/15 bg-card shadow-elegant">
        <Loader2 aria-hidden className="h-10 w-10 animate-spin text-primary motion-reduce:animate-none" />
      </div>
      <span className="text-sm font-medium text-muted-foreground">جارٍ التحميل…</span>
    </div>
  </div>;
}

export function PageLoading() {
  const pending = useRouterState({ select: (state) => state.status === "pending" });
  const initialReads = useIsFetching({ predicate: (query) => query.state.data === undefined && query.state.status === "pending" });
  const [visible, setVisible] = useState(false);
  const busy = pending || initialReads > 0;
  useEffect(() => {
    if (!busy) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), 180);
    return () => clearTimeout(timer);
  }, [busy]);
  return visible ? <PageLoadingIndicator /> : null;
}
