// Options for the throwaway Vite server prerender.mjs uses to load page components (separate module so a test can check them).
export const prerenderServerConfig = (root) => ({
  root,
  // Its own cache. Sharing node_modules/.vite with `npm run dev` let a build delete the running dev server's pre-bundled
  // dependencies (e.g. after a lockfile change), after which the app crashed with "504 Outdated Optimize Dep".
  cacheDir: 'node_modules/.vite-prerender',
  // No dev server is ever served to a browser here — middlewareMode skips the HTTP listener, and hmr:false skips the HMR
  // websocket (which, without a real server for it to attach to, otherwise tries to open its own and can collide with a
  // port already in use).
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
