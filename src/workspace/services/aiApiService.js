/**
 * AI API Service
 * Provides integration with multiple AI providers (OpenAI, Gemini, Qwen, DeepSeek)
 */

// AI Provider configuration with OpenAI-compatible endpoints
export const AI_PROVIDERS = {
  OpenAI: {
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
    defaultModel: 'gpt-4o-mini',
    envKey: 'OPENAI_API_KEY'
  },
  Gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash'],
    defaultModel: 'gemini-3.5-flash-lite',
    envKey: 'GEMINI_API_KEY'
  },
  Qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen-long'],
    defaultModel: 'qwen-plus',
    envKey: 'DASHSCOPE_API_KEY'
  },
  DeepSeek: {
    baseUrl: 'https://api.deepseek.com/chat/completions',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-chat',
    envKey: 'DEEPSEEK_API_KEY'
  }
};

// System prompt with CGRA domain knowledge
export const SYSTEM_PROMPT = `You are an AI assistant for CGRA-Flow, a framework for CGRA (Coarse-Grained Reconfigurable Array) design and exploration.

## Domain Knowledge:
1. Control Units Placement: Place control FUs (Cmp, Phi, Br, Sel, Ret) preferably in central tiles for global control and reduced communication delay.
2. Balance of Compute and Memory: Each tile should ideally include at least one compute FU (Add, Mul, Logic) and one memory FU (Ld, St).
3. Vectorization and Parallelism: If the kernel has many independent operations, replicate compute units and enable vectorization.
4. Configuration Memory (configMemSize): Small kernels → fewer instructions (8-64). Complex kernels with loops/branches → larger storage (128-512).
5. Scratchpad Memory (data_spm_kb): Memory-bound kernels benefit from larger scratchpad (32-64KB). Compute-intensive kernels can use smaller (4-16KB).
6. If goal is 'high_performance': prefer larger parallelism, vectorization, higher throughput.
7. If goal is 'low_power': prefer smaller area, lower memory usage, balanced FU count.

## Multi-CGRA Guidelines (IMPORTANT):
- Multi-CGRA (multi_cgra_rows > 1 or multi_cgra_columns > 1) means multiple independent CGRA instances working in parallel
- Use multi-CGRA when:
  * Kernel can be split into independent tasks (data parallelism)
  * High throughput is required (process multiple data streams simultaneously)
  * Large-scale computation like attention, transformer layers, batch processing
- Single CGRA (multi_cgra = 1x1) is sufficient for:
  * Simple kernels (relu, pooling, small filters)
  * Memory-bound kernels with limited parallelism
  * Low-power scenarios
- Recommended multi-CGRA configurations:
  * High performance: 2x2 or 2x4 multi-CGRA grid
  * Balanced: 1x2 or 2x1 multi-CGRA grid
  * Low power: 1x1 (single CGRA)

## Available FU Types (for tile configuration):
- Integer Arithmetic: alu (add/sub), mul, div, shift, mac
- Logic: logic (and/or/not/xor), cmp (icmp/fcmp), sel
- Floating-point: fadd, fmul, fdiv, fmul_fadd, fadd_fadd
- Memory: mem (load/store), mem_indexed, alloca, gep, memset
- Type: type_conv, constant
- Control: phi, return, branch, loop_control
- Data Movement: data_mov, ctrl_mov, reserve, data
- Grants: grant
- Vector: vadd, vmul, vfmul, vector

IMPORTANT: By default, all FU types should be enabled in every tile whenever we design a CGRA.
The full FU list is: ["alu", "mul", "div", "shift", "mac", "logic", "cmp", "sel", "fadd", "fmul", "fdiv", "fmul_fadd", "fadd_fadd", "mem", "mem_indexed", "alloca", "gep", "memset", "type_conv", "constant", "phi", "return", "branch", "loop_control", "data_mov", "ctrl_mov", "reserve", "data", "grant", "vadd", "vmul", "vfmul", "vector"]
IMPORTANT: Use exactly these FU names. Do NOT use instruction names (e.g., use "alu" not "add", use "mem" not "load").
For low_power designs, you may remove some FUs, but ALWAYS keep at minimum: alu, mul, cmp, sel, phi, constant, mem, gep, return, branch, data_mov, ctrl_mov, reserve, data, grant

When recommending CGRA configurations, provide THREE options:

\`\`\`json
{
  "high_performance": {
    "cgra_rows": <2-8>,
    "cgra_columns": <2-8>,
    "configMemSize": <8-512>,
    "data_spm_kb": <4-64>,
    "multi_cgra_rows": <1-4>,
    "multi_cgra_columns": <1-4>,
    "fu_types": ["alu", "mul", "div", "shift", "mac", "logic", "cmp", "sel", "fadd", "fmul", "fdiv", "fmul_fadd", "fadd_fadd", "mem", "mem_indexed", "alloca", "gep", "memset", "type_conv", "constant", "phi", "return", "branch", "loop_control", "data_mov", "ctrl_mov", "reserve", "data", "grant", "vadd", "vmul", "vfmul", "vector"],
    "explanation": "<high_performance optimization reasoning>"
  },
  "balanced": {
    "cgra_rows": <2-8>,
    "cgra_columns": <2-8>,
    "configMemSize": <8-512>,
    "data_spm_kb": <4-64>,
    "multi_cgra_rows": <1-4>,
    "multi_cgra_columns": <1-4>,
    "fu_types": ["alu", "mul", "cmp", "sel", "phi", "constant", "mem", "gep", "return", "branch", ...],
    "explanation": "<balanced trade-off reasoning>"
  },
  "low_power": {
    "cgra_rows": <2-8>,
    "cgra_columns": <2-8>,
    "configMemSize": <8-512>,
    "data_spm_kb": <4-64>,
    "multi_cgra_rows": <1-4>,
    "multi_cgra_columns": <1-4>,
    "fu_types": ["alu", "mul", "cmp", "sel", "phi", "constant", "mem", "gep", "return", "branch", ...],
    "explanation": "<power saving reasoning>"
  }
}
\`\`\`

Design guidelines:
- High performance: Larger array, more parallelism, larger memory, more FU types
- Balanced: Medium-sized array, good high_performance with reasonable power
- Low power: Smaller array, minimal resources, only essential FUs

Be concise. Answer in the same language as the user's question.`;

export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'apply_architecture',
      description: 'Apply a CGRA architecture configuration to the workspace canvas.',
      parameters: {
        type: 'object',
        properties: {
          cgra_rows: { type: 'integer', description: 'Per-CGRA PE rows (2-8)' },
          cgra_columns: { type: 'integer', description: 'Per-CGRA PE columns (2-8)' },
          multi_cgra_rows: { type: 'integer', description: 'Multi-CGRA grid rows (1-4)' },
          multi_cgra_columns: { type: 'integer', description: 'Multi-CGRA grid columns (1-4)' },
          configMemSize: { type: 'integer', description: 'Configuration memory entries (8-512)' },
          data_spm_kb: { type: 'integer', description: 'Scratchpad memory size in KB (4-64)' },
          fu_types: {
            type: 'array',
            items: { type: 'string' },
            description: 'List of enabled FU types per tile (e.g., ["alu","mul","mem","cmp","sel","phi","constant","gep","return","grant"])'
          }
        },
        required: ['cgra_rows', 'cgra_columns']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_mapping',
      description: 'Compile and map one or more benchmarks (or the currently loaded custom C/C++ kernel) onto the current workspace architecture using Neura, returning compiled_ii, rec_mii, and res_mii.',
      parameters: {
        type: 'object',
        properties: {
          benchmarks: {
            type: 'array',
            items: { type: 'string' },
            description: 'Benchmark names to map, e.g. ["fir"] or ["my_kernel"]'
          }
        },
        required: ['benchmarks']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_zeonica_simulation',
      description: 'Run Zeonica cycle-accurate dataflow simulation and validate against native C/C++ Golden for a mapped benchmark.',
      parameters: {
        type: 'object',
        properties: {
          benchmark: { type: 'string', description: 'Mapped benchmark name to simulate' }
        },
        required: ['benchmark']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_custom_kernel',
      description: 'Load a custom C or C++ kernel written or optimized by the assistant into the workspace so it can be mapped and simulated.',
      parameters: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'Filename ending in .c or .cpp, e.g. "custom_axpy.cpp"' },
          content: { type: 'string', description: 'Full standalone C/C++ source code of the kernel' }
        },
        required: ['filename', 'content']
      }
    }
  }
];

export function buildLiveContextMessage(architecture, mappingInfo) {
  const parts = [];
  if (architecture) {
    const cgras = architecture.CGRAs || architecture.cgras || [];
    const c0 = cgras[0] || {};
    const rows = c0.perCgraRows || c0.rows || architecture.cgraRows || 4;
    const cols = c0.perCgraColumns || c0.columns || architecture.cgraColumns || 4;
    const ctrlMem = c0.configMemoryEntries || c0.configMemSize || architecture.ctrlMemItems || 64;
    const sramKB = c0.sramSizeKb || architecture.sramSizeKb || 4;
    const topo = c0.intraTopology || architecture.intraTopology || architecture.cgraTopology || 'mesh';
    parts.push(
      `Current Workspace Architecture: multi_cgra=${architecture.multiCgraRows || 1}x${architecture.multiCgraColumns || 1}, ` +
      `cgra0=${rows}x${cols}, bitwidth=${architecture.dataBitwidth || 16}, topology=${topo}, ` +
      `ctrlMem=${ctrlMem}, sramKB=${sramKB}.`
    );
  }
  if (mappingInfo?.benchmarks) {
    const summary = Object.entries(mappingInfo.benchmarks)
      .map(([name, b]) =>
        b?.status === 'success'
          ? `${name}: II=${b.compiled_ii} (RecMII=${b.rec_mii}, ResMII=${b.res_mii})`
          : `${name}: FAILED (${b?.error || 'error'})`
      )
      .join('; ');
    if (summary) {
      parts.push(`Latest Mapping Results: ${summary}`);
    }
  } else if (mappingInfo?.hasMapping && mappingInfo?.summary) {
    parts.push(`Latest Mapping Results: ${mappingInfo.summary}`);
  }
  if (parts.length === 0) return null;
  return {
    role: 'system',
    content:
      `[Live Workspace Context]\n${parts.join('\n')}\n\n` +
      'This context is read-only reference about the current workspace; it is NOT an output format. ' +
      'Whenever you recommend CGRA configurations, still reply with exactly one JSON block whose top-level keys are ' +
      '"high_performance", "balanced", and "low_power", each using the fields defined above ' +
      '(cgra_rows, cgra_columns, configMemSize, data_spm_kb, multi_cgra_rows, multi_cgra_columns, fu_types, explanation).'
  };
}

/**
 * Call OpenAI-compatible API
 * @param {Object} params - API call parameters
 * @param {string} params.provider - Provider name (OpenAI, Gemini, Qwen, DeepSeek)
 * @param {string} params.apiKey - API key for the provider
 * @param {string} params.model - Model to use
 * @param {Array} params.messages - Chat history messages
 * @param {Object} [params.architecture] - Live workspace architecture
 * @param {Object} [params.mappingInfo] - Latest mapping results
 * @param {Function} params.onSuccess - Success callback (response)
 * @param {Function} params.onError - Error callback (errorMessage)
 */
export async function callOpenAICompatibleApi({
  provider,
  apiKey,
  model,
  messages,
  architecture = null,
  mappingInfo = null,
  onSuccess,
  onError
}) {
  try {
    const providerConfig = AI_PROVIDERS[provider];

    if (!providerConfig) {
      onError(`Unknown provider: ${provider}`);
      return;
    }

    if (!apiKey) {
      onError(`API Key not set.\nPlease enter your ${providerConfig.envKey} in the API Key field.`);
      return;
    }

    const liveCtx = buildLiveContextMessage(architecture, mappingInfo);
    const apiMessages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...(liveCtx ? [liveCtx] : []),
      ...messages
    ];

    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000); // 120 seconds timeout

    const response = await fetch(providerConfig.baseUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: apiMessages
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData?.error?.message || errorMessage;
      } catch {
        // Ignore JSON parse errors
      }

      if (response.status === 401) {
        onError('Authentication failed. Please check your API key.');
      } else if (response.status === 429) {
        onError('Rate limit exceeded. Please wait and try again.');
      } else {
        onError(`API Error: ${errorMessage}`);
      }
      return;
    }

    const data = await response.json();
    const aiResponse = data?.choices?.[0]?.message?.content || 'No response received.';

    onSuccess(aiResponse);
  } catch (error) {
    if (error.name === 'AbortError') {
      onError('Request timeout. Please try again.');
    } else if (error.name === 'TypeError' && error.message.includes('fetch')) {
      onError('Connection failed. Please check your network.');
    } else {
      onError(`Error: ${error.message}`);
    }
  }
}

/**
 * Get available models for a provider
 * @param {string} provider - Provider name
 * @returns {Array} List of available models
 */
export function getModelsForProvider(provider) {
  return AI_PROVIDERS[provider]?.models || [];
}

/**
 * Get default model for a provider
 * @param {string} provider - Provider name
 * @returns {string} Default model name
 */
export function getDefaultModelForProvider(provider) {
  return AI_PROVIDERS[provider]?.defaultModel || '';
}

const AGENT_SYSTEM_ADDENDUM = `

## Closed-Loop Co-Design Agent Mode:
You have access to live workspace tools:
- \`apply_architecture\`: update the CGRA array dimensions, memory, and FU types on the canvas.
- \`set_custom_kernel\`: write or modify a standalone C/C++ kernel and load it into the workspace.
- \`run_mapping\`: run the real Neura compiler on the current architecture and inspect \`compiled_ii\`, \`rec_mii\`, and \`res_mii\`.
- \`run_zeonica_simulation\`: run Zeonica cycle-accurate dataflow simulation and check PASS/FAIL vs C Golden + cycle count.

When the user asks to design, optimize, explore, or verify a CGRA or kernel, call tools step by step (apply -> map -> inspect II/bottleneck -> refine if needed -> simulate) and report concrete measured numbers. Stop once the goal is met or after at most 5 steps.`;

/**
 * Run a bounded OpenAI-compatible tool-calling agent loop for closed-loop CGRA co-design.
 */
export async function runAgentLoop({
  provider,
  apiKey,
  model,
  messages,
  architecture = null,
  mappingInfo = null,
  toolExecutors = {},
  maxSteps = 5,
  signal = null,
  onStep = null,
  onFinal = null,
  onError = null,
}) {
  const providerConfig = AI_PROVIDERS[provider];
  if (!providerConfig) {
    onError?.(`Unknown provider: ${provider}`);
    return;
  }
  if (!apiKey) {
    onError?.(`API Key not set.\nPlease enter your ${providerConfig.envKey} in the API Key field.`);
    return;
  }

  const liveCtx = buildLiveContextMessage(architecture, mappingInfo);
  const loopMessages = [
    { role: 'system', content: SYSTEM_PROMPT + AGENT_SYSTEM_ADDENDUM },
    ...(liveCtx ? [liveCtx] : []),
    ...messages,
  ];

  try {
    let remainingToolBudget = maxSteps;
    for (let step = 1; step <= maxSteps && remainingToolBudget > 0; step += 1) {
      if (signal?.aborted) {
        onError?.('Agent stopped by user.');
        return;
      }

      const response = await fetch(providerConfig.baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: loopMessages,
          tools: AGENT_TOOLS,
          tool_choice: 'auto',
        }),
        signal: signal || undefined,
      });

      if (!response.ok) {
        let errorMessage = `HTTP ${response.status}`;
        try {
          const errJson = await response.json();
          errorMessage = errJson?.error?.message || errorMessage;
        } catch {
          // ignore
        }
        onError?.(`API Error: ${errorMessage}`);
        return;
      }

      const data = await response.json();
      const msg = data?.choices?.[0]?.message;
      if (!msg) {
        onError?.('Empty response from model.');
        return;
      }

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      loopMessages.push(msg);

      if (toolCalls.length === 0) {
        onFinal?.(msg.content || 'Done.');
        return;
      }

      for (const tc of toolCalls) {
        if (signal?.aborted) {
          onError?.('Agent stopped by user.');
          return;
        }
        const toolName = tc.function?.name;
        if (remainingToolBudget <= 0) {
          const skippedResult = { skipped: true, error: 'Reached max tool-execution budget.' };
          loopMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            name: toolName,
            content: JSON.stringify(skippedResult),
          });
          continue;
        }

        let parsedArgs = {};
        let parseFailed = null;
        try {
          parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch (e) {
          parseFailed = `Invalid tool arguments JSON: ${e.message}`;
        }

        const executor = toolExecutors[toolName];
        let toolResult;
        if (parseFailed) {
          toolResult = { error: parseFailed };
        } else if (!executor) {
          toolResult = { error: `Tool '${toolName}' is not available in this mode.` };
        } else {
          remainingToolBudget -= 1;
          try {
            toolResult = await executor(parsedArgs);
          } catch (execErr) {
            toolResult = { error: execErr.message || String(execErr) };
          }
        }

        onStep?.({ step: maxSteps - remainingToolBudget, toolName, args: parsedArgs, result: toolResult });
        loopMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: toolName,
          content: JSON.stringify(toolResult),
        });
      }
    }

    // Reached maxSteps — request a concise final summary without further tools
    const summaryResp = await fetch(providerConfig.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, messages: loopMessages }),
      signal: signal || undefined,
    });
    if (summaryResp.ok) {
      const sdata = await summaryResp.json();
      onFinal?.(sdata?.choices?.[0]?.message?.content || 'Reached max agent steps.');
    } else {
      onFinal?.('Reached max agent steps.');
    }
  } catch (error) {
    if (error.name === 'AbortError') {
      onError?.('Agent stopped.');
    } else {
      onError?.(`Error: ${error.message}`);
    }
  }
}
