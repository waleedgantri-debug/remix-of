// Wait for actual print content, never a fixed delay.
export async function waitForInvoicePrint(root: HTMLElement): Promise<void> {
  await document.fonts.ready;
  await Promise.all(Array.from(root.querySelectorAll('img')).map(async (image) => {
    if (image.complete) return;
    try { await image.decode(); } catch { /* A failed image must not block printing. */ }
  }));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}