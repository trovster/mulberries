import { defineConfig, loadEnv } from 'vite';

/* Production output never depends on local settings: only `vite` (serve) reads the ignored `.env.local`, and only the
   DEV_* and HMR_* variables documented in `.env.example`. */
export default defineConfig(({ command, mode }) => {
  const root = decodeURIComponent(new URL('.', import.meta.url).pathname).replace(/\/$/, '');
  const local = command === 'serve' ? loadEnv(mode, root, ['DEV_', 'HMR_']) : {};
  const list = (s?: string) => (s ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  const port = Number(local.DEV_PORT) || 5190;
  const hmr = {
    ...(local.HMR_HOST ? { host: local.HMR_HOST } : {}),
    ...(local.HMR_PROTOCOL ? { protocol: local.HMR_PROTOCOL } : {}),
    ...(local.HMR_CLIENT_PORT ? { clientPort: Number(local.HMR_CLIENT_PORT) } : {}),
  };
  // Private reference material, research, the Python environment, keys and git internals are never served or watched.
  const privateDirs = ['artifacts', 'data', '.venv', '.git', '.agents', '.claude', '.codex', '.aws'];
  return {
    base: '/',
    publicDir: 'public',
    server: {
      host: local.DEV_HOST || '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts: list(local.DEV_ALLOWED_HOSTS),
      hmr: Object.keys(hmr).length ? hmr : true,
      fs: {
        strict: true,
        allow: ['.'],
        deny: ['**/.env', '**/.env.*', '**/*.{crt,pem,key}', '**/.git/**', ...privateDirs.map((d) => `${root}/${d}/**`)],
      },
      watch: { ignored: [...privateDirs.map((d) => `**/${d}/**`), '**/shots/**'] },
    },
    preview: { host: '127.0.0.1', port: 5191, strictPort: true },
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
