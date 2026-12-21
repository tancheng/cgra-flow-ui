# Multi-stage slim CGRA Flow Mapping Runner (~500MB)
# Extracts stripped mlir-neura-opt and precompiled benchmark MLIR/DOT artifacts
# from cgra/cgra-flow:web-ui so the runtime image runs on Render Free Tier (512MB RAM).

# ============================================
# Stage 1: Extract mlir-neura-opt & precompile 4 benchmarks
# ============================================
FROM cgra/cgra-flow:web-ui AS extractor

# Neura (dataflow) and VectorCGRA revisions used by the runner. The base
# image ships older checkouts; these pins pick up e.g. skip-link support
# (`X<dx>Y<dy>` ports, the 8-port-per-tile check).
ARG DATAFLOW_REF=7850f7eb1d9aa0c03860119bd7133bcd8efbcee5
ARG VECTORCGRA_REF=ff2e7d0a28e2f568700fce656b4e9063ed59dad3

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN set -euo pipefail; \
    cd /cgra/dataflow; \
    git fetch origin; \
    git fetch origin "${DATAFLOW_REF}" || true; \
    git checkout -f "${DATAFLOW_REF}"; \
    git submodule update --init --recursive; \
    sed -i '/include(MLIRDetectPythonEnv)/,/endif()/d; /add_subdirectory(python)/d; /NeuraPythonModules/d' CMakeLists.txt; \
    rm -rf /cgra/dataflow/build && mkdir -p /cgra/dataflow/build; \
    cd /cgra/dataflow/build; \
    export LLVM_BUILD_DIR=/cgra/llvm-project/build; \
    cmake -G Ninja .. \
      -DLLVM_DIR=/cgra/llvm-project/build/lib/cmake/llvm \
      -DMLIR_DIR=/cgra/llvm-project/build/lib/cmake/mlir \
      -DMLIR_SOURCE_DIR=/cgra/llvm-project/mlir \
      -DMLIR_BINARY_DIR=/cgra/llvm-project/build \
      -DCMAKE_CXX_FLAGS="-std=c++17"; \
    ninja mlir-neura-opt; \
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
    mkdir -p /opt/benchmarks/axpy /opt/benchmarks/bicg /opt/benchmarks/fft /opt/benchmarks/fir /opt/benchmarks/gemm /opt/benchmarks/gemv /opt/benchmarks/histogram /opt/benchmarks/relu /opt/benchmarks/spmv; \
    \
    # axpy
    clang++ -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c++17 \
      -o /tmp/axpy-full.ll /cgra/dataflow/test/benchmark/axpy/axpy_int.cpp; \
    llvm-extract --rfunc=".*kernel.*" /tmp/axpy-full.ll -o /tmp/axpy-only.ll; \
    mlir-translate --import-llvm /tmp/axpy-only.ll -o /opt/benchmarks/axpy/axpy.mlir; \
    \
    # bicg
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -I "${BENCH_ROOT}/bicg" -DSMALL_DATASET \
      -o /tmp/bicg-full.ll "${BENCH_ROOT}/bicg/bicg.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/bicg-full.ll -o /tmp/bicg-only.ll; \
    mlir-translate --import-llvm /tmp/bicg-only.ll -o /opt/benchmarks/bicg/bicg.mlir; \
    \
    # fft
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -o /tmp/fft-full.ll "${BENCH_ROOT}/fft/fft_int.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/fft-full.ll -o /tmp/fft-only.ll; \
    mlir-translate --import-llvm /tmp/fft-only.ll -o /opt/benchmarks/fft/fft.mlir; \
    \
    # fir
    clang++ -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops \
      -o /tmp/fir-full.ll "${BENCH_ROOT}/fir/fir_int.cpp"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/fir-full.ll -o /tmp/fir-only.ll; \
    mlir-translate --import-llvm /tmp/fir-only.ll -o /opt/benchmarks/fir/fir.mlir; \
    \
    # gemm
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -o /tmp/gemm-full.ll "${BENCH_ROOT}/gemm/gemm_int.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/gemm-full.ll -o /tmp/gemm-only.ll; \
    mlir-translate --import-llvm /tmp/gemm-only.ll -o /opt/benchmarks/gemm/gemm.mlir; \
    \
    # gemv
    clang++ -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c++17 \
      -o /tmp/gemv-full.ll /cgra/dataflow/test/benchmark/gemv/gemv_int.cpp; \
    llvm-extract --rfunc=".*kernel.*" /tmp/gemv-full.ll -o /tmp/gemv-only.ll; \
    mlir-translate --import-llvm /tmp/gemv-only.ll -o /opt/benchmarks/gemv/gemv.mlir; \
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
    # spmv
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 \
      -o /tmp/spmv-full.ll "${BENCH_ROOT}/spmv/spmv.c"; \
    llvm-extract --rfunc=".*kernel.*" /tmp/spmv-full.ll -o /tmp/spmv-only.ll; \
    mlir-translate --import-llvm /tmp/spmv-only.ll -o /opt/benchmarks/spmv/spmv.mlir; \
    \
    # Pre-generate dataflow DOT graphs for all 9 benchmarks
    for b in axpy bicg fft fir gemm gemv histogram relu spmv; do \
      "${OPT}" "/opt/benchmarks/${b}/${b}.mlir" \
        --assign-accelerator \
        --lower-llvm-to-neura \
        --promote-input-arg-to-const \
        --fold-constant \
        --canonicalize-return \
        --canonicalize-live-in \
        --leverage-predicated-value \
        --transform-ctrl-to-data-flow \
        --fold-constant \
        --view-op-graph 2>&1 | sed -n '/^digraph G {/,/^}$/p' > "/opt/benchmarks/${b}/${b}_kernel.dot"; \
      test -s "/opt/benchmarks/${b}/${b}_kernel.dot"; \
    done; \
    # Stage C/C++ sources, headers, and LLVM IR for built-in benchmarks (used by Zeonica simulation + C Golden)
    cp /cgra/dataflow/test/benchmark/axpy/axpy_int.cpp /opt/benchmarks/axpy/source.cpp; \
    cp "${BENCH_ROOT}/bicg/bicg.c" /opt/benchmarks/bicg/source.c; \
    cp "${BENCH_ROOT}/bicg/"*.h /opt/benchmarks/bicg/ 2>/dev/null || true; \
    cp "${BENCH_ROOT}/fft/fft_int.c" /opt/benchmarks/fft/source.c; \
    cp "${BENCH_ROOT}/fir/fir_int.cpp" /opt/benchmarks/fir/source.cpp; \
    cp "${BENCH_ROOT}/gemm/gemm_int.c" /opt/benchmarks/gemm/source.c; \
    cp "${BENCH_ROOT}/gemm/"*.h /opt/benchmarks/gemm/ 2>/dev/null || true; \
    cp /cgra/dataflow/test/benchmark/gemv/gemv_int.cpp /opt/benchmarks/gemv/source.cpp; \
    cp "${BENCH_ROOT}/histogram/histogram.cpp" /opt/benchmarks/histogram/source.cpp; \
    cp "${BENCH_ROOT}/relu/relu.c" /opt/benchmarks/relu/source.c; \
    cp "${BENCH_ROOT}/relu/"*.h /opt/benchmarks/relu/ 2>/dev/null || true; \
    cp "${BENCH_ROOT}/spmv/spmv.c" /opt/benchmarks/spmv/source.c; \
    find /cgra/dataflow/test/benchmark -name "polybench.h" -exec sh -c 'for b in bicg gemm relu; do cp "$1" "/opt/benchmarks/${b}/"; done' _ {} \; 2>/dev/null || true; \
    for b in axpy bicg fft fir gemm gemv histogram relu spmv; do \
      cp "/tmp/${b}-full.ll" "/opt/benchmarks/${b}/kernel-full.ll"; \
    done; \
    cp /cgra/dataflow/test/arch_spec/architecture.yaml /opt/benchmarks/default_architecture.yaml; \
    rm -f /tmp/*.ll; \
    # Stage stripped clang/llvm-extract/mlir-translate + clang builtin headers for custom .c/.cpp upload
    for tool in clang llvm-extract mlir-translate; do \
      TOOL_PATH="$(command -v "$tool")"; \
      cp -L "$TOOL_PATH" "/opt/bin/$tool"; \
      strip --strip-unneeded "/opt/bin/$tool" || true; \
      ldd "/opt/bin/$tool" | awk '/=> \/cgra\// {print $3}' | xargs -r -I{} cp -L {} /opt/lib/; \
    done; \
    ln -sf clang /opt/bin/clang++; \
    mkdir -p /opt/clang-lib; \
    if [ -d /cgra/llvm-project/build/lib/clang ]; then \
      cp -a /cgra/llvm-project/build/lib/clang /opt/clang-lib/clang; \
    fi; \
    # Stage Python venv + VectorCGRA (without .git/caches) for low-memory direct SVerilog translation
    if [ -n "${VECTORCGRA_REF}" ]; then \
      git -C /cgra/VectorCGRA fetch origin; \
      git -C /cgra/VectorCGRA fetch origin "${VECTORCGRA_REF}" || true; \
      git -C /cgra/VectorCGRA checkout -f "${VECTORCGRA_REF}"; \
      git -C /cgra/VectorCGRA submodule update --init --recursive; \
      /cgra/venv/bin/pip install --no-cache-dir \
        git+https://github.com/pymtl/pymtl3.git@23b906c0 \
        git+https://github.com/cornell-brg/pymtl3-net.git@f843934; \
    fi; \
    cp -a /cgra/venv /opt/venv; \
    find /opt/venv -type d -name "__pycache__" -prune -exec rm -rf {} +; \
    mkdir -p /opt/VectorCGRA; \
    tar -C /cgra/VectorCGRA --exclude='.git' --exclude='__pycache__' --exclude='build' --exclude='*.vcd' -cf - . | tar -C /opt/VectorCGRA -xf -; \
    ls -lh /opt/bin /opt/benchmarks/*/*

# ============================================
# Stage 1b: Build static zeonica-runner Go CLI
# ============================================
FROM golang:1.24-bookworm AS zeonica-builder

WORKDIR /build
RUN git clone --depth 1 https://github.com/sarchlab/zeonica.git /build/zeonica
COPY runner/zeonica_runner/main.go /build/main.go
RUN cd /build/zeonica \
    && CGO_ENABLED=0 go build -ldflags="-s -w" -o /opt/zeonica-runner /build/main.go \
    && ls -lh /opt/zeonica-runner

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
      org.opencontainers.image.description="Slim CGRA Flow mapping & SVerilog runner for cloud deployment"

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    graphviz \
    python3.12 \
    libc6-dev \
    libstdc++-13-dev \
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

# Copy stripped mlir-neura-opt, clang/llvm-extract/mlir-translate, zeonica-runner, private shared libs, precompiled benchmarks, and VectorCGRA Python env
COPY --from=extractor /opt/bin/ /usr/local/bin/
COPY --from=zeonica-builder /opt/zeonica-runner /usr/local/bin/zeonica-runner
COPY --from=extractor /opt/clang-lib/ /usr/local/lib/
COPY --from=extractor /opt/lib/ /opt/lib/
COPY --from=extractor /opt/benchmarks/ /opt/benchmarks/
COPY --from=extractor /opt/venv /cgra/venv
COPY --from=extractor /opt/VectorCGRA /cgra/VectorCGRA

ENV LD_LIBRARY_PATH=/opt/lib \
    PORT=7860 \
    RUNNER_MODE=real \
    RUNNER_EXECUTION_MODE=direct \
    MLIR_NEURA_OPT_PATH=/usr/local/bin/mlir-neura-opt \
    ZEONICA_RUNNER_PATH=/usr/local/bin/zeonica-runner \
    DIRECT_BENCHMARKS_DIR=/opt/benchmarks \
    VECTORCGRA_ROOT=/cgra \
    VECTORCGRA_PYTHON_PATH=/cgra/venv/bin/python3 \
    PYTHONDONTWRITEBYTECODE=1 \
    JOBS_DIR=/tmp/cgra-jobs

WORKDIR /app

# Root package.json marks /app/src/shared/*.js as ESM (imported by runner/converter/converter.js)
RUN printf '{"type":"module"}\n' > /app/package.json
COPY src/shared/ /app/src/shared/
COPY runner/ /app/runner/
COPY --from=node-deps /app/runner/node_modules /app/runner/node_modules

# Build-time verification: Node, Graphviz, converter tests, FIR + disabled-tile mapping, and translation-only SVerilog
RUN set -e; \
    node --version; \
    dot -V; \
    /cgra/venv/bin/python3 --version; \
    cd /app/runner && node --test 'converter/*.test.js' 'simulateExecutor.test.js'; \
    mkdir -p /tmp/smoke && cd /tmp/smoke && \
    /usr/local/bin/mlir-neura-opt /opt/benchmarks/fir/fir.mlir \
      --assign-accelerator \
      --lower-llvm-to-neura \
      --promote-input-arg-to-const \
      --fold-constant \
      --canonicalize-return \
      --canonicalize-live-in \
      --leverage-predicated-value \
      --transform-ctrl-to-data-flow \
      --fold-constant \
      --insert-data-mov \
      --map-to-accelerator=mapping-strategy=heuristic \
      --architecture-spec=/opt/benchmarks/default_architecture.yaml \
      --generate-code -o /tmp/smoke/fir_mapping.mlir && \
    test -s /tmp/smoke/tmp-generated-instructions.yaml && \
    node --input-type=module -e " \
      import fs from 'fs'; \
      import { convertJsonToYamlString } from '/app/runner/converter/converter.js'; \
      import { DEFAULT_FUNCTION_UNITS } from '/app/src/shared/functionalUnitMapping.js'; \
      const pes = []; \
      for (let y = 0; y < 4; y++) { \
        for (let x = 0; x < 4; x++) { \
          pes.push({ x, y, disabled: x === 1 && y === 1, tileFunctionalUnits: { ...DEFAULT_FUNCTION_UNITS } }); \
        } \
      } \
      const yamlStr = convertJsonToYamlString({ \
        architecture: { \
          name: 'SmokeDisabledTile', interTopology: 'Mesh', multiCgraRows: 1, multiCgraColumns: 1, dataBitwidth: 32, \
          CGRAs: [{ x: 0, y: 0, intraTopology: 'Mesh', perCgraRows: 4, perCgraColumns: 4, configMemoryEntries: 20, PEs: pes }] \
        } \
      }); \
      fs.writeFileSync('/tmp/smoke/disabled_tile_arch.yaml', yamlStr, 'utf8'); \
    " && \
    rm -f /tmp/smoke/tmp-generated-instructions.yaml && \
    /usr/local/bin/mlir-neura-opt /opt/benchmarks/fir/fir.mlir \
      --assign-accelerator \
      --lower-llvm-to-neura \
      --promote-input-arg-to-const \
      --fold-constant \
      --canonicalize-return \
      --canonicalize-live-in \
      --leverage-predicated-value \
      --transform-ctrl-to-data-flow \
      --fold-constant \
      --insert-data-mov \
      --map-to-accelerator=mapping-strategy=heuristic \
      --architecture-spec=/tmp/smoke/disabled_tile_arch.yaml \
      --generate-code -o /tmp/smoke/fir_disabled_mapping.mlir && \
    test -s /tmp/smoke/tmp-generated-instructions.yaml && \
    node --input-type=module -e " \
      import fs from 'fs'; \
      import yaml from '/app/runner/node_modules/js-yaml/dist/js-yaml.mjs'; \
      const doc = yaml.load(fs.readFileSync('/tmp/smoke/tmp-generated-instructions.yaml', 'utf8')); \
      const cores = doc?.array_config?.cores || []; \
      if (cores.some(c => c.column === 1 && c.row === 1)) { \
        console.error('ERROR: Disabled tile (1,1) was used in mapping!'); \
        process.exit(1); \
      } \
      console.log('OK: Disabled tile (1,1) respected across ' + cores.length + ' mapped cores'); \
    " && \
    node --input-type=module -e " \
      import fs from 'fs'; \
      import { convertArchitectureToVectorCGRAYaml } from '/app/runner/converter/vectorCgraConverter.js'; \
      const yamlStr = convertArchitectureToVectorCGRAYaml({ \
        architecture: { \
          multiCgraRows: 2, multiCgraColumns: 2, \
          CGRAs: [{ x: 0, y: 0, perCgraRows: 2, perCgraColumns: 2, sramBanks: 2 }] \
        } \
      }); \
      fs.writeFileSync('/tmp/smoke/vectorcgra_2x2.yaml', yamlStr, 'utf8'); \
    " && \
    mkdir -p /tmp/smoke/verilog && cd /tmp/smoke/verilog && \
    printf '%s\n' \
      "import sys" \
      "sys.path.insert(0, '/cgra')" \
      "from pymtl3.passes.backends.verilog import VerilogPlaceholderPass, VerilogTranslationPass" \
      "from VectorCGRA.multi_cgra.test import MeshMultiCgraTemplateRTL_test" \
      "from VectorCGRA.cgra.test import CgraTemplateRTL_test" \
      "def _t(m, opts, duts=None):" \
      "    for n in (duts or ['dut']):" \
      "        getattr(m, n).set_metadata(VerilogTranslationPass.enable, True)" \
      "    m.apply(VerilogPlaceholderPass())" \
      "    m.apply(VerilogTranslationPass())" \
      "    return m" \
      "MeshMultiCgraTemplateRTL_test.config_model_with_cmdline_opts = _t" \
      "MeshMultiCgraTemplateRTL_test.run_sim = lambda *a, **k: None" \
      "CgraTemplateRTL_test.config_model_with_cmdline_opts = _t" \
      "CgraTemplateRTL_test.run_sim = lambda *a, **k: None" \
      "MeshMultiCgraTemplateRTL_test.test_simplified_multi_cgra({'test_verilog': '', 'test_yosys_verilog': '', 'dump_textwave': False, 'dump_vcd': False, 'dump_vtb': False, 'max_cycles': None}, '/tmp/smoke/vectorcgra_2x2.yaml')" \
      > /tmp/smoke/smoke_verilog.py && \
    /cgra/venv/bin/python3 /tmp/smoke/smoke_verilog.py && \
    ls -lh /tmp/smoke/verilog/*.v && \
    mkdir -p /tmp/smoke/custom && cd /tmp/smoke/custom && \
    printf '%s\n' \
      'void kernel_custom_add(const int *a, const int *b, int *c) {' \
      '  for (int i = 0; i < 16; ++i) c[i] = a[i] + b[i];' \
      '}' \
      > /tmp/smoke/custom/custom.c && \
    clang -S -emit-llvm -O3 -fno-vectorize -fno-unroll-loops -std=c11 -o /tmp/smoke/custom/full.ll /tmp/smoke/custom/custom.c && \
    llvm-extract --rfunc=".*kernel.*" /tmp/smoke/custom/full.ll -o /tmp/smoke/custom/only.ll && \
    mlir-translate --import-llvm /tmp/smoke/custom/only.ll -o /tmp/smoke/custom/custom.mlir && \
    /usr/local/bin/mlir-neura-opt /tmp/smoke/custom/custom.mlir \
      --assign-accelerator --lower-llvm-to-neura --promote-input-arg-to-const \
      --fold-constant --canonicalize-return --canonicalize-live-in \
      --leverage-predicated-value --transform-ctrl-to-data-flow --fold-constant \
      --insert-data-mov --map-to-accelerator=mapping-strategy=heuristic \
      --architecture-spec=/opt/benchmarks/default_architecture.yaml \
      --generate-code -o /tmp/smoke/custom/custom_mapping.mlir && \
    test -s /tmp/smoke/custom/tmp-generated-instructions.yaml && \
    rm -rf /tmp/smoke /opt/benchmarks/default_architecture.yaml

# Run as non-root UID 1000 (existing 'ubuntu' user in ubuntu:24.04)
RUN mkdir -p /tmp/cgra-jobs && \
    chown -R 1000:1000 /app /opt/benchmarks /tmp/cgra-jobs

USER 1000:1000

WORKDIR /app/runner
EXPOSE 7860

CMD ["node", "index.js"]
