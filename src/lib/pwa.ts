import { registerSW } from "virtual:pwa-register";

function isLovablePreview(hostname: string): boolean {
  const firstLabel = hostname.split(".")[0] ?? "";
  const previewLabel = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(firstLabel);
  const previewDomain = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"].some((domain) => hostname.endsWith(domain));
  const developmentLabel = /^project--[a-z0-9-]+-dev$/.test(firstLabel);
  return (previewLabel || developmentLabel) && previewDomain;
}

function shouldRefuseRegistration(): boolean {
  if (!import.meta.env.PROD) return true;
  if (window.self !== window.top) return true;
  const hostname = window.location.hostname.toLowerCase();
  if (isLovablePreview(hostname)) return true;
  if (hostname === "lovableproject.com" || hostname.endsWith(".lovableproject.com")) return true;
  if (hostname === "lovableproject-dev.com" || hostname.endsWith(".lovableproject-dev.com")) return true;
  if (hostname === "beta.lovable.dev" || hostname.endsWith(".beta.lovable.dev")) return true;
  return new URLSearchParams(window.location.search).get("sw") === "off";
}

async function unregisterAppServiceWorkers(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    registrations
      .filter((registration) => {
        const script = registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? registration.installing?.scriptURL;
        return script ? new URL(script).pathname === "/sw.js" : registration.scope === `${window.location.origin}/`;
      })
      .map((registration) => registration.unregister()),
  );
}

async function cacheCurrentNavigation(registration: ServiceWorkerRegistration): Promise<void> {
  try {
    const cache = await caches.open(`workbox-runtime-${registration.scope}`);
    const path = window.location.pathname;
    if (!(await cache.match(path, { ignoreSearch: true }))) await cache.add(path);
  } catch {
    // The generated worker will cache the navigation on its next controlled load.
  }
}

export async function registerAppServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  if (shouldRefuseRegistration()) {
    await unregisterAppServiceWorkers();
    return;
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) void cacheCurrentNavigation(registration);
    },
  });
}
