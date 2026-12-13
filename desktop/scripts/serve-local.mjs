// Runs the staged desktop app's server with plain Node (no window), for testing in a browser.
// Usage: node desktop/scripts/serve-local.mjs <stage dir> <data dir>
import path from "node:path";
import { pathToFileURL } from "node:url";

const stage = path.resolve(process.argv[2] ?? "desktop-build.local/stage");
const dataDir = path.resolve(process.argv[3] ?? "desktop-build.local/data");
const { startAppServer } = await import(pathToFileURL(path.join(stage, "app-server.mjs")).href);
const server = await startAppServer({ appDir: stage, dataDir, port: 47821 });
console.log(`ready ${server.url}`);
const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
