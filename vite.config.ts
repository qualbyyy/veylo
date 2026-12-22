import path from 'node:path';
import type { Plugin } from 'vitest/config';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const isWebDemo = process.env.VITE_WEB_DEMO === 'true';

const WEB_DEMO_SRC_STUBS: Record<string, string> = {
  '/src/ui/CommandBar': 'export const CommandBar = () => null;',
  '/src/ui/AiTaskIndicator': 'export const AiTaskIndicator = () => null;',
  '/src/ui/settings/AiTab': 'export const AiTab = () => null;',
  '/src/ai/taskStore':
    'const s = { status: "idle", prompt: "", log: [], answer: "", streamText: "", error: null, errorRetryable: false, promptHistory: [], step: null, minimized: false, canUndo: false, attachments: [], addAttachment: () => {}, removeAttachment: () => {}, clearAttachments: () => {}, start: async () => {}, retry: async () => {}, stop: () => {}, clearResult: () => {}, revertLastRun: () => {}, minimize: () => {}, restore: () => {}, reset: () => {} }; export const useAiTaskStore = (sel) => (typeof sel === "function" ? sel(s) : s); useAiTaskStore.getState = () => s;',
  '/src/ai/modelsStore':
    'const s = { fetchedModelsMap: {}, fetchingProvider: null, fetchError: null, setFetchedModels: () => {}, setFetchedModelsMap: () => {}, fetchModels: async () => [], clearFetchError: () => {} }; export const useAiModelsStore = (sel) => (typeof sel === "function" ? sel(s) : s); useAiModelsStore.getState = () => s;',
  '/src/ai/statusWords':
    'export const AI_STATUS_WORDS = []; export const pickStatusWordIndex = () => 0;',
  '/src/app/useMcpBridge': 'export const useMcpBridge = () => {};',
  '/src/mcp/bridgeDispatch':
    'export const dispatchMcpMethod = async () => { throw new Error("Недоступно в веб-демо"); };',
};

function webDemoStripPlugin(): Plugin {
  const rootDir = path.resolve(import.meta.dirname).replace(/\\/g, '/');
  return {
    name: 'timline-web-demo-strip',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null;
      const resolved = path
        .resolve(path.dirname(importer), source)
        .replace(/\\/g, '/')
        .replace(/\.(tsx?|jsx?)$/, '');
      if (!resolved.startsWith(rootDir)) return null;
      const rel = resolved.slice(rootDir.length);
      if (rel in WEB_DEMO_SRC_STUBS) {
        return `\0web-demo-src:${rel}`;
      }
      return null;
    },
    load(id) {
      if (id.startsWith('\0web-demo-src:')) {
        return WEB_DEMO_SRC_STUBS[id.slice('\0web-demo-src:'.length)] ?? null;
      }
      return null;
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [...(isWebDemo ? [webDemoStripPlugin()] : []), react(), tailwindcss()],
  clearScreen: false,
  build: {
    chunkSizeWarningLimit: 850,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules\/(react|react-dom|scheduler)\//,
              priority: 30,
            },
            {
              name: 'vendor-tauri',
              test: /node_modules\/@tauri-apps\//,
              priority: 20,
            },
            {
              name: 'vendor-ui',
              test: /node_modules\/(lucide-react|zustand|zundo)\//,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  test: {
    environment: 'jsdom',
    pool: 'vmThreads',
    setupFiles: ['./tests/setup.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/mcp/dist/**',
      '**/.worktrees/**',
      '**/.zwork/**',
      '**/src-tauri/**',
    ],
    testTimeout: 15000,
  },
});
