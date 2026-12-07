# Multi-stage slim CGRA Flow Mapping Runner (~500MB)
# Extracts stripped mlir-neura-opt and precompiled benchmark MLIR/DOT artifacts
# from cgra/cgra-flow:web-ui so the runtime image runs on Render Free Tier (512MB RAM).

# ============================================
# Stage 1: Extract mlir-neura-opt & precompile 4 benchmarks
# ============================================
FROM cgra/cgra-flow:web-ui AS extractor

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN set -euo pipefail; \
    mkdir -p /opt/bin /opt/lib /opt/benchmarks; \
    cp /cgra/dataflow/build/tools/mlir-neura-opt/mlir-neura-opt /opt/bin/mlir-neura-opt; \
    strip --strip-unneeded /opt/bin/mlir-neura-opt; \
    ls -lh /opt/bin/mlir-neura-opt; \
    ldd /opt/bin/mlir-neura-opt; \
    ldd /opt/bin/mlir-neura-opt | awk '/=> \/cgra\// {print $3}' | xargs -r -I{} cp -L {} /opt/lib/

RUN set -euo pipefail; \
    BENCH_ROOT=/cgra/dataflow/test/benchmark/CGRA-Bench/kernels; \
    OPT=/opt/bin/mlir-neura-opt; \
    \
    mkdir -p /opt/benchmarks/bicg /opt/benchmarks/fir /opt/benchmarks/histogram /opt/benchmarks/relu; \
    \
    # bicg
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -I "${BENCH_ROOT}/bicg" -DSMALL_DATASET \
      -o /tmp/bicg-full.ll "${BENCH_ROOT}/bicg/bicg.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/bicg-full.ll -o /tmp/bicg-only.ll; \
    mlir-translate --import-llvm /tmp/bicg-only.ll -o /opt/benchmarks/bicg/bicg.mlir; \
    \
    # fir
    clang++ -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops \
      -o /tmp/fir-full.ll "${BENCH_ROOT}/fir/fir_int.cpp"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/fir-full.ll -o /tmp/fir-only.ll; \
    mlir-translate --import-llvm /tmp/fir-only.ll -o /opt/benchmarks/fir/fir.mlir; \
    \
    # histogram
    clang++ -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops \
      -o /tmp/histogram-full.ll "${BENCH_ROOT}/histogram/histogram.cpp"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/histogram-full.ll -o /tmp/histogram-only.ll; \
    mlir-translate --import-llvm /tmp/histogram-only.ll -o /opt/benchmarks/histogram/histogram.mlir; \
    \
    # relu
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -I "${BENCH_ROOT}/relu" -DSMALL_DATASET \
      -o /tmp/relu-full.ll "${BENCH_ROOT}/relu/relu.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/relu-full.ll -o /tmp/relu-only.ll; \
    mlir-translate --import-llvm /tmp/relu-only.ll -o /opt/benchmarks/relu/relu.mlir; \
    \
    # Pre-generate dataflow DOT graphs for all 4 benchmarks
    for b in bicg fir histogram relu; do \
      "${OPT}" "/opt/benchmarks/${b}/${b}.mlir" \
        --assign-accelerator \
        --lower-llvm-to-neura \
        --promote-func-arg-to-const \
        --fold-constant \
        --canonicalize-live-in \
        --leverage-predicated-value \
        --transform-ctrl-to-data-flow \
        --fold-constant \
        --view-op-graph 2>&1 | sed -n '/^digraph G {/,/^}$/p' > "/opt/benchmarks/${b}/${b}_kernel.dot"; \
      test -s "/opt/benchmarks/${b}/${b}_kernel.dot"; \
    done; \
    cp /cgra/dataflow/test/arch_spec/architecture.yaml /opt/benchmarks/default_architecture.yaml; \
    rm -f /tmp/*.ll; \
    ls -lh /opt/benchmarks/*/*

# ============================================
# Stage 2: Install Node 22 runner production dependencies
# ============================================
FROM node:22-slim AS node-deps

WORKDIR /app/runner
COPY runner/package.json runner/package-lock.json ./
RUN npm ci --omit=dev

# ============================================
# Stage 3: Slim Ubuntu 24.04 runtime
# ============================================
FROM ubuntu:24.04 AS runtime

LABEL org.opencontainers.image.source="https://github.com/tancheng/cgra-flow-ui" \
      org.opencontainers.image.description="Slim CGRA Flow mapping runner for cloud deployment"

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    graphviz \
    libstdc++6 \
    libzstd1 \
    zlib1g \
    libtinfo6 \
    libffi8 \
    libgmp10 \
    libnuma1 \
    && rm -rf /var/lib/apt/lists/*

# Copy Node 22 runtime binary
COPY --from=node-deps /usr/local/bin/node /usr/local/bin/node

# Copy stripped mlir-neura-opt, any private shared libs, and precompiled benchmarks
COPY --from=extractor /opt/bin/mlir-neura-opt /usr/local/bin/mlir-neura-opt
COPY --from=extractor /opt/lib/ /opt/lib/
COPY --from=extractor /opt/benchmarks/ /opt/benchmarks/

ENV LD_LIBRARY_PATH=/opt/lib \
    PORT=7860 \
    RUNNER_MODE=real \
    RUNNER_EXECUTION_MODE=direct \
    MLIR_NEURA_OPT_PATH=/usr/local/bin/mlir-neura-opt \
    DIRECT_BENCHMARKS_DIR=/opt/benchmarks \
    JOBS_DIR=/tmp/cgra-jobs

WORKDIR /app

# Root package.json marks /app/src/shared/*.js as ESM (imported by runner/converter/converter.js)
RUN printf '{"type":"module"}\n' > /app/package.json
COPY src/shared/ /app/src/shared/
COPY runner/ /app/runner/
COPY --from=node-deps /app/runner/node_modules /app/runner/node_modules

# Build-time verification: Node, Graphviz, ESM converter tests, and direct fir mapping
RUN set -e; \
    node --version; \
    dot -V; \
    cd /app/runner && node --test 'converter/*.test.js'; \
    mkdir -p /tmp/smoke && cd /tmp/smoke && \
    /usr/local/bin/mlir-neura-opt /opt/benchmarks/fir/fir.mlir \
      --assign-accelerator \
      --lower-llvm-to-neura \
      --promote-func-arg-to-const \
      --fold-constant \
      --canonicalize-live-in \
      --leverage-predicated-value \
      --transform-ctrl-to-data-flow \
      --fold-constant \
      --insert-data-mov \
      --map-to-accelerator=mapping-strategy=heuristic \
      --architecture-spec=/opt/benchmarks/default_architecture.yaml \
      --generate-code -o /tmp/smoke/fir_mapping.mlir && \
    test -s /tmp/smoke/tmp-generated-instructions.yaml && \
    rm -rf /tmp/smoke /opt/benchmarks/default_architecture.yaml

# Run as non-root UID 1000 (existing 'ubuntu' user in ubuntu:24.04)
RUN mkdir -p /tmp/cgra-jobs && \
    chown -R 1000:1000 /app /opt/benchmarks /tmp/cgra-jobs

USER 1000:1000

WORKDIR /app/runner
EXPOSE 7860

CMD ["node", "index.js"]
