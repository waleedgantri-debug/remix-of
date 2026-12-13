import Dexie, { type Table } from "dexie";
import {
  filterOfflineInvoices,
  shouldResetOfflineData,
  type CachedInvoice,
  type CachedProduct,
  type InvoiceSyncStatus,
  type OfflineInvoiceFilters,
  type QueuedInvoice,
} from "@/lib/offline-core";

type MetaRecord = { key: string; value: unknown };
export type CachedInvoiceListRow = Omit<CachedInvoice, "carpets"> & { carpets?: CachedInvoice["carpets"] };

class MutaaliqOfflineDatabase extends Dexie {
  products!: Table<CachedProduct, string>;
  invoices!: Table<CachedInvoice, string>;
  queue!: Table<QueuedInvoice, string>;
  meta!: Table<MetaRecord, string>;

  constructor() {
    super("mutaaliq-offline-v1");
    this.version(1).stores({
      products: "&id, active, sort_order",
      invoices: "&id, invoice_number, created_at, syncStatus",
      queue: "&id, createdAt, status",
      meta: "&key",
    });
  }
}

export const offlineDb = new MutaaliqOfflineDatabase();

export async function getCachedProducts(): Promise<CachedProduct[]> {
  const rows = await offlineDb.products.toArray();
  return rows.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

export async function replaceCachedProducts(products: CachedProduct[]): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.products, async () => {
    await offlineDb.products.clear();
    await offlineDb.products.bulkPut(products);
  });
}

export async function getMetaValue<T>(key: string): Promise<T | null> {
  const row = await offlineDb.meta.get(key);
  return row ? (row.value as T) : null;
}

export async function setMetaValue(key: string, value: unknown): Promise<void> {
  await offlineDb.meta.put({ key, value });
}

export async function applyInvoiceReset(serverResetAt: string | null): Promise<boolean> {
  return offlineDb.transaction("rw", offlineDb.meta, offlineDb.invoices, offlineDb.queue, async () => {
    const localResetAt = await getMetaValue<string>("invoice-reset-at");
    if (!shouldResetOfflineData(localResetAt, serverResetAt)) return false;
    await offlineDb.invoices.clear();
    await offlineDb.queue.clear();
    await offlineDb.meta.bulkDelete(["invoice-number-pool", "cashier-draft", "cashier-confirmation-request"]);
    await setMetaValue("invoice-reset-at", serverResetAt);
    return true;
  });
}

export async function getCachedBusinessSettings<T>(): Promise<T | null> {
  return getMetaValue<T>("business-settings");
}

export async function cacheBusinessSettings(settings: unknown): Promise<void> {
  await setMetaValue("business-settings", settings);
}

export async function getCachedInvoice(id: string): Promise<CachedInvoice | null> {
  return (await offlineDb.invoices.get(id)) ?? null;
}

export async function cacheInvoice(invoice: CachedInvoice, syncStatus: InvoiceSyncStatus = "synced"): Promise<void> {
  await offlineDb.invoices.put({ ...invoice, syncStatus, syncError: null });
}

export async function cacheInvoiceListRows(rows: CachedInvoiceListRow[]): Promise<void> {
  if (rows.length === 0) return;
  await offlineDb.transaction("rw", offlineDb.invoices, async () => {
    for (const row of rows) {
      const existing = await offlineDb.invoices.get(row.id);
      const keepLocalState = existing && existing.syncStatus && existing.syncStatus !== "synced";
      await offlineDb.invoices.put({
        ...existing,
        ...row,
        carpets: row.carpets ?? existing?.carpets ?? [],
        syncStatus: keepLocalState ? existing.syncStatus : (row.syncStatus ?? "synced"),
        syncError: keepLocalState ? existing.syncError : null,
      } as CachedInvoice);
    }
  });
}

export async function getCachedInvoiceRows(filters: OfflineInvoiceFilters = {}): Promise<CachedInvoice[]> {
  const rows = await offlineDb.invoices.toArray();
  return filterOfflineInvoices(rows, filters);
}

export async function findCachedCustomerByPhone(phone: string): Promise<{ id: string | null; name: string } | null> {
  const rows = await offlineDb.invoices.orderBy("created_at").reverse().toArray();
  const match = rows.find((row) => row.customers.phone === phone);
  return match ? { id: match.customer_id ?? null, name: match.customers.name } : null;
}

export async function getInvoiceNumberPool(): Promise<number[]> {
  return (await getMetaValue<number[]>("invoice-number-pool")) ?? [];
}

export async function setInvoiceNumberPool(pool: number[]): Promise<void> {
  await setMetaValue("invoice-number-pool", pool);
}

export async function markInvoiceSyncing(queued: QueuedInvoice): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.queue, offlineDb.invoices, async () => {
    await offlineDb.queue.put({ ...queued, status: "syncing", attempts: queued.attempts + 1, lastError: null });
    const invoice = await offlineDb.invoices.get(queued.id);
    if (invoice) await offlineDb.invoices.put({ ...invoice, syncStatus: "syncing", syncError: null });
  });
}

export async function markInvoicePending(queued: QueuedInvoice): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.queue, offlineDb.invoices, async () => {
    await offlineDb.queue.put({ ...queued, status: "pending", attempts: queued.attempts + 1, lastError: null });
    const invoice = await offlineDb.invoices.get(queued.id);
    if (invoice) await offlineDb.invoices.put({ ...invoice, syncStatus: "pending", syncError: null });
  });
}

export async function markInvoiceSyncError(queued: QueuedInvoice, message: string): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.queue, offlineDb.invoices, async () => {
    await offlineDb.queue.put({ ...queued, status: "error", attempts: queued.attempts + 1, lastError: message });
    const invoice = await offlineDb.invoices.get(queued.id);
    if (invoice) await offlineDb.invoices.put({ ...invoice, syncStatus: "error", syncError: message });
  });
}

export async function markInvoiceSynced(id: string): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.queue, offlineDb.invoices, async () => {
    await offlineDb.queue.delete(id);
    const invoice = await offlineDb.invoices.get(id);
    if (invoice) await offlineDb.invoices.put({ ...invoice, syncStatus: "synced", syncError: null });
  });
}

export async function getQueuedInvoices(includeErrors = false): Promise<QueuedInvoice[]> {
  const rows = await offlineDb.queue.orderBy("createdAt").toArray();
  return includeErrors ? rows : rows.filter((row) => row.status !== "error");
}

export async function getQueueCounts(): Promise<{ pending: number; errors: number }> {
  const rows = await offlineDb.queue.toArray();
  return {
    pending: rows.filter((row) => row.status !== "error").length,
    errors: rows.filter((row) => row.status === "error").length,
  };
}

export type CashierDraft = {
  hasPhone: boolean;
  phone: string;
  name: string;
  payment: "now" | "on_delivery" | "deposit" | "link_invoice";
  deposit: string;
  deliveryFee: string;
  linkInvoiceNumber: string;
  linkManualAmount: string;
  notes: string;
  rows: Array<{
    key: string;
    product_id: string;
    length: string;
    width: string;
    quantity: string;
    notes: string;
    notesOpen: boolean;
  }>;
};

export async function loadCashierDraft(): Promise<CashierDraft | null> {
  return getMetaValue<CashierDraft>("cashier-draft");
}

export async function saveCashierDraft(draft: CashierDraft): Promise<void> {
  await setMetaValue("cashier-draft", draft);
}

export async function clearCashierDraft(): Promise<void> {
  await offlineDb.meta.delete("cashier-draft");
}
