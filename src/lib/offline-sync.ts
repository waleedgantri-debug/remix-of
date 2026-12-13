import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { isNetworkFailure } from "@/lib/offline-core";
import {
  applyInvoiceReset,
  getQueueCounts,
  getQueuedInvoices,
  markInvoicePending,
  markInvoiceSynced,
  markInvoiceSyncError,
  markInvoiceSyncing,
} from "@/lib/offline-db";

export type SyncSnapshot = {
  online: boolean;
  syncing: boolean;
  pending: number;
  errors: number;
};

const listeners = new Set<() => void>();
let snapshot: SyncSnapshot = { online: true, syncing: false, pending: 0, errors: 0 };
let syncPromise: Promise<void> | null = null;
let generationPromise: Promise<void> | null = null;
let generationCheckedAt = 0;

export async function ensureOfflineGeneration(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  if (generationPromise) return generationPromise;
  if (Date.now() - generationCheckedAt < 10_000) return;
  generationPromise = (async () => {
    const { data, error } = await supabase.from("business_settings").select("invoice_reset_at").maybeSingle();
    if (error) throw error;
    await applyInvoiceReset(data?.invoice_reset_at ?? null);
    generationCheckedAt = Date.now();
  })();
  try { await generationPromise; } finally { generationPromise = null; }
}

function emit() {
  listeners.forEach((listener) => listener());
}

export function getSyncSnapshot(): SyncSnapshot {
  return snapshot;
}

export function subscribeSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function refreshSyncStatus(): Promise<void> {
  const counts = await getQueueCounts();
  snapshot = {
    ...snapshot,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    pending: counts.pending,
    errors: counts.errors,
  };
  emit();
}

export async function readNextInvoiceNumber(): Promise<number | null> {
  if (!navigator.onLine) return null;
  const { data, error } = await supabase.rpc("reserve_invoice_number_block", { p_count: 1 });
  if (error) throw error;
  const preview = data as { start?: number } | null;
  return preview?.start ?? null;
}

async function runSync(includeErrors: boolean): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await refreshSyncStatus();
    return;
  }

  snapshot = { ...snapshot, online: true, syncing: true };
  emit();
  await ensureOfflineGeneration();
  const queued = await getQueuedInvoices(includeErrors);

  for (const item of queued) {
    if (typeof navigator !== "undefined" && !navigator.onLine) break;
    await markInvoiceSyncing(item);
    await refreshSyncStatus();
    try {
      const { error } = await supabase.rpc("create_cashier_invoice", {
        p_payload: item.payload as unknown as Json,
      });
      if (error) throw error;
      await markInvoiceSynced(item.id);
    } catch (error) {
      if (isNetworkFailure(error)) {
        await markInvoicePending(item);
        break;
      }
      const message = error instanceof Error && error.message
        ? error.message
        : "تعذر رفع الفاتورة. راجع بياناتها ثم أعد المحاولة.";
      await markInvoiceSyncError(item, message);
    }
    await refreshSyncStatus();
  }

  snapshot = { ...snapshot, syncing: false };
  await refreshSyncStatus();
}

export function syncPendingInvoices(includeErrors = false): Promise<void> {
  if (syncPromise) return syncPromise;
  syncPromise = runSync(includeErrors).finally(async () => {
    syncPromise = null;
    snapshot = { ...snapshot, syncing: false };
    await refreshSyncStatus();
  });
  return syncPromise;
}

export function startOfflineSync(): () => void {
  void refreshSyncStatus();
  const onOnline = () => {
    snapshot = { ...snapshot, online: true };
    emit();
    void syncPendingInvoices()
      .catch(() => refreshSyncStatus());
  };
  const onOffline = () => {
    snapshot = { ...snapshot, online: false, syncing: false };
    emit();
  };
  const interval = window.setInterval(() => {
    if (navigator.onLine) void syncPendingInvoices().catch(() => refreshSyncStatus());
  }, 15_000);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  onOnline();
  return () => {
    window.clearInterval(interval);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
  };
}
