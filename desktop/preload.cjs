const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mutaaliqInvoicePrinter", {
  print: () => ipcRenderer.invoke("mutaaliq:print-invoice"),
});

contextBridge.executeInMainWorld({
  func: () => {
    const browserPrint = window.print.bind(window);
    window.print = () => {
      if (window.location.origin === "http://127.0.0.1:47821" && /^\/invoice\/[^/]+\/?$/.test(window.location.pathname)) {
        // Existing automatic and manual invoice actions both use window.print().
        void window.mutaaliqInvoicePrinter.print().catch(() => {
          window.alert("تعذر إرسال أمر الطباعة. الفاتورة محفوظة؛ أعد المحاولة بعد التأكد من الطابعة.");
        });
      } else { browserPrint(); }
    };
  },
});