/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Node 25+ defines a built-in global localStorage that is undefined unless
// --localstorage-file is given. It shadows jsdom's storage in tests, so turn it
// off for test workers on Node versions that know the flag.
const nodeProcess = (globalThis as {process?: {allowedNodeEnvironmentFlags?: ReadonlySet<string>}}).process;
const nodeWebStorageFlags = nodeProcess?.allowedNodeEnvironmentFlags?.has('--experimental-webstorage')
  ? ['--no-experimental-webstorage']
  : [];

/** Mac names in the app's own wording, and what Windows calls the same things. */
const windowsWords: [RegExp, string][] = [
  [/this Mac’s Keychain/g, 'this PC’s Credential Manager'], [/Mac's Keychain/g, "PC's Credential Manager"], [/\bKeychain\b/g, 'Credential Manager'],
  [/Trash in Finder/g, 'Recycle Bin'], [/\bin Finder\b/g, 'in File Explorer'],
  [/\b(this|your) Mac\b/g, '$1 PC'], [/\bto Trash\b/g, 'to Recycle Bin'], [/\bthe Trash\b/g, 'the Recycle Bin'],
  [/Updates are available in the managed macOS app\./g, 'This Windows build does not update itself yet.'],
];
/** Only the app's source text is reworded, at build time, so a manuscript never is. */
const windowsWording = {
  name: 'heinlein-windows-wording', enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\/src\/[^?]*\.ts$/.test(id) || id.includes('/node_modules/')) return null;
    return {code: windowsWords.reduce((text, [mac, windows]) => text.replace(mac, windows), code), map: null};
  },
};
// Tauri names the system it is building for when it runs `npm run build`.
const buildEnvironment = (globalThis as {process?: {env: Record<string, string | undefined>}}).process?.env;

export default defineConfig({
  plugins: buildEnvironment?.TAURI_ENV_PLATFORM === 'windows' ? [windowsWording] : [],
  clearScreen: false,
  server: { strictPort: true },
  build: { target: 'es2022' },
  test: { poolOptions: { forks: { execArgv: nodeWebStorageFlags }, threads: { execArgv: nodeWebStorageFlags } } },
});
