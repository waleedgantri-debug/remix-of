// Keep the first visible window independent of local database initialization.
async function launchDesktop({ createWindow, startServer, connect, isClosing }) {
  const { win, visible } = createWindow();
  await visible;
  // Yield after the first paint before loading the database's WASM module.
  await new Promise(resolve => setImmediate(resolve));
  if (isClosing() || win.isDestroyed()) return;
  const server = await startServer();
  if (isClosing() || win.isDestroyed()) {
    await server.close();
    return;
  }
  await connect(win, server);
}

module.exports = { launchDesktop };