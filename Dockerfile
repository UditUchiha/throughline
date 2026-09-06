# throughline — API image.
#
# The sqlite-vec index is built at image build time and shipped inside the image:
# free hosts have ephemeral disks, and re-embedding 172 documents on every cold
# start would exhaust a free embedding quota. The build needs no API key because
# `corpus/index/embeddings.json` holds the vectors (`EMBEDDING_PROVIDER=precomputed`).
# The database is built fresh, so no local traces or checkpoints end up in it.
#
#   docker build -t throughline .
#   docker run --rm -p 7860:7860 -e GEMINI_API_KEY=... -e EMBEDDING_API_KEY=... throughline

# --- builder -----------------------------------------------------------------
# Debian, not Alpine: `better-sqlite3` and `sqlite-vec` ship glibc binaries; sqlite-vec has none for musl.
FROM node:22-bookworm-slim AS builder

# node-gyp toolchain, for when no `better-sqlite3` prebuilt matches the Node ABI.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# Lockfile first so source-only changes reuse the install layer.
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
COPY scripts ./scripts
COPY corpus ./corpus

RUN pnpm build

# Indexed before pruning: the script runs through ts-node, since `scripts/` is kept
# out of `tsconfig.build.json` (including it would move the output to `dist/src/main.js`).
ENV EMBEDDING_PROVIDER=precomputed
ENV DATABASE_PATH=/app/database/app.db
RUN pnpm corpus:index

# Prune in place rather than reinstall, so the native module that wrote the index is the one shipped.
RUN pnpm prune --prod

# --- runner ------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production

# Hugging Face Spaces default; hosts that inject `PORT` override it.
ENV PORT=7860

# The connector serves the bundled synthetic vault. Not `?demo=1`: the live pipeline still runs.
ENV DEMO_MODE=true

# Long-term memory has no per-visitor scope, so on a public instance with no sign-in it would leak across visitors.
ENV LONG_TERM_MEMORY=false

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
# WAL mode creates `-wal`/`-shm` files beside the database, so the directory must be
# writable by the runtime user or the first boot fails with SQLITE_READONLY_DIRECTORY.
COPY --from=builder --chown=node:node /app/database ./database
COPY --from=builder /app/package.json ./package.json

# Required at runtime: the boot-time reindex deletes any indexed document missing from disk.
COPY --from=builder /app/corpus ./corpus
COPY fixtures ./fixtures

# Unprivileged; writes only to `database/`.
USER node

EXPOSE 7860

CMD ["node", "dist/main"]
