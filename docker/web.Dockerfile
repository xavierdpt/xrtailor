# Node.js with the tools that compile C to WebAssembly, for web/ (see scripts/web.sh).
FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends clang-19 lld-19 make wabt \
    && rm -rf /var/lib/apt/lists/*
