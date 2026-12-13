import { describe, expect, it } from "vitest";
import { waitForConfirmedSave } from "./confirmed-save-core";

describe("confirmed cashier saving", () => {
  it("does not send or create a numbered invoice while offline", async () => {
    let online = false;
    let sends = 0;
    let pauses = 0;
    const result = await waitForConfirmedSave({ id: "request-1" }, {
      online: () => online,
      send: async () => { sends++; return { id: "request-1", invoice_number: 1 }; },
      retryable: () => true,
      pause: async () => { expect(sends).toBe(0); pauses++; online = true; },
    });
    expect(pauses).toBe(1);
    expect(sends).toBe(1);
    expect(result.invoice_number).toBe(1);
  });

  it("reuses the same request after a lost response instead of creating another invoice", async () => {
    const payload = { id: "stable-request" };
    const requests: unknown[] = [];
    const result = await waitForConfirmedSave(payload, {
      online: () => true,
      send: async (request) => {
        requests.push(request);
        if (requests.length === 1) throw new TypeError("Failed to fetch");
        return { id: request.id, invoice_number: 2 };
      },
      retryable: () => true,
      pause: async () => undefined,
    });
    expect(requests).toEqual([payload, payload]);
    expect(requests[0]).toBe(requests[1]);
    expect(result.invoice_number).toBe(2);
  });

  it("stops on invalid data rather than retrying forever", async () => {
    let sends = 0;
    await expect(waitForConfirmedSave({ id: "invalid" }, {
      online: () => true,
      send: async () => { sends++; throw new Error("Invalid customer phone"); },
      retryable: () => false,
      pause: async () => { throw new Error("Unexpected retry"); },
    })).rejects.toThrow("Invalid customer phone");
    expect(sends).toBe(1);
  });
});