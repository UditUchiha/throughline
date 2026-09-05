import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // Don't let Next generate AGENTS.md/CLAUDE.md here; the repo root has its own.
  agentRules: false,
  turbopack: {
    // The API's lockfile one level up would otherwise be taken as the workspace root.
    root: dirname(fileURLToPath(import.meta.url)),
  },
};

export default config;
