export type ConfirmedInvoice = { id: string; invoice_number: number };

// Retries reuse the same immutable request ID, including after a lost response.
export async function waitForConfirmedSave<T>(
  payload: T,
  options: {
    online: () => boolean;
    send: (payload: T) => Promise<ConfirmedInvoice>;
    retryable: (error: unknown) => boolean;
    pause: () => Promise<void>;
  },
): Promise<ConfirmedInvoice> {
  for (;;) {
    if (!options.online()) {
      await options.pause();
      continue;
    }
    try {
      return await options.send(payload);
    } catch (error) {
      if (!options.retryable(error)) throw error;
      await options.pause();
    }
  }
}