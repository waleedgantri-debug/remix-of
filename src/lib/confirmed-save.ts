import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { invoiceFromPayload, type NewInvoicePayload } from "@/lib/offline-core";
import { cacheInvoice, getMetaValue, offlineDb, setMetaValue } from "@/lib/offline-db";
import { waitForConfirmedSave, type ConfirmedInvoice } from "@/lib/confirmed-save-core";

const requestKey = "cashier-confirmation-request";
let savingPromise: Promise<ConfirmedInvoice> | null = null;

export function getPendingConfirmation(): Promise<NewInvoicePayload | null> {
  return getMetaValue<NewInvoicePayload>(requestKey);
}

function retryable(error: unknown): boolean {
  if (!navigator.onLine) return true;
  const record = typeof error === "object" && error !== null ? error as { message?: string; status?: number; code?: string } : null;
  const message = record?.message ?? String(error);
  return /failed to fetch|network|load failed|timeout|timed out|abort|fetch error|connection/i.test(message)
    || [408, 429, 502, 503, 504].includes(record?.status ?? 0)
    || ["40001", "40P01", "57014", "53300"].includes(record?.code ?? "");
}

function pauseUntilRetry(): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 2000);
    window.addEventListener("online", finish, { once: true });
  });
}

export function saveConfirmedInvoice(payload: NewInvoicePayload): Promise<ConfirmedInvoice> {
  if (savingPromise) return savingPromise;
  savingPromise = (async () => {
    await setMetaValue(requestKey, payload); // A request only, never a local invoice or number.
    try {
      const result = await waitForConfirmedSave(payload, {
        online: () => navigator.onLine,
        pause: pauseUntilRetry,
        retryable,
        send: async (request) => {
          const { data, error, status } = await supabase.rpc("create_cashier_invoice", {
            p_payload: request as unknown as Json,
          }).abortSignal(AbortSignal.timeout(15000));
          if (error) throw { ...error, status };
          const confirmed = data as { id?: string; invoice_number?: number } | null;
          if (confirmed?.id !== request.id || !Number.isSafeInteger(confirmed.invoice_number) || (confirmed.invoice_number ?? 0) < 1) {
            throw new Error("تعذر تأكيد رقم الفاتورة");
          }
          return { id: request.id, invoice_number: confirmed.invoice_number as number };
        },
      });
      // Cache only after the database confirms the real invoice.
      await cacheInvoice(invoiceFromPayload({ ...payload, invoice_number: result.invoice_number }, "synced")).catch(() => undefined);
      await offlineDb.meta.delete(requestKey).catch(() => undefined);
      return result;
    } catch (error) {
      await offlineDb.meta.delete(requestKey);
      throw error;
    }
  })().finally(() => { savingPromise = null; });
  return savingPromise;
}