import { afterEach, expect, test, vi } from 'vitest';
import { waitForInvoicePrint } from './print-ready';
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
test('ready invoice requests the next frame immediately without a fixed timeout', async () => {
  vi.useFakeTimers();
  const frame = vi.fn((callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('document', { fonts: { ready: Promise.resolve() } });
  vi.stubGlobal('requestAnimationFrame', frame);
  const root = { querySelectorAll: () => [] } as unknown as HTMLElement;
  await waitForInvoicePrint(root);
  expect(frame).toHaveBeenCalledTimes(1);
});
test('printing waits for incomplete images and fonts before the render frame', async () => {
  let finishFont: (() => void) | undefined;
  let finishImage: (() => void) | undefined;
  const fonts = new Promise<void>(resolve => { finishFont = resolve; });
  const image = new Promise<void>(resolve => { finishImage = resolve; });
  const frame = vi.fn((callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('document', { fonts: { ready: fonts } });
  vi.stubGlobal('requestAnimationFrame', frame);
  const decode = vi.fn(() => image);
  const root = { querySelectorAll: () => [{ complete: false, decode }] } as unknown as HTMLElement;
  const ready = waitForInvoicePrint(root);
  expect(decode).not.toHaveBeenCalled();
  finishFont?.(); await Promise.resolve();
  expect(decode).toHaveBeenCalledTimes(1);expect(frame).not.toHaveBeenCalled();
  finishImage?.();await ready;expect(frame).toHaveBeenCalledTimes(1);
});
