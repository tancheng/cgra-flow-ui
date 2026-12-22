/**
 * Extracts the reason a compiler or generator run failed from its output.
 *
 * mlir-neura-opt prints tens of kilobytes of pass output around the one MLIR
 * diagnostic (`<loc>: error: <message>`) that says why mapping failed, e.g.
 * that the minimum II exceeds the control memory items or that no tile has a
 * needed function unit. CGRA-Flow's `common.sverilog_gen` prints its reason as
 * a final `error: <message>` line.
 */

// A diagnostic line is `<file>:<line>[:<col>]: error: <message>` or a bare `error: <message>`;
// anchoring at the line start skips `error: ` inside printed IR attributes.
const MLIR_ERROR_RE = /^(?:.+?:\d+(?::\d+)?: )?error: (.+)$/gm;

/**
 * Returns the unique MLIR error messages in `text`, one per line, or null if
 * there are none.
 */
export function summarizeMlirErrors(text) {
  if (!text) return null;
  const messages = [];
  for (const match of text.matchAll(MLIR_ERROR_RE)) {
    const message = match[1].trim();
    if (message && !messages.includes(message)) {
      messages.push(message);
    }
  }
  return messages.length > 0 ? messages.join('\n') : null;
}

/**
 * Returns the reason from the last `error: ...` line `common.sverilog_gen`
 * printed to stderr, or null.
 */
export function sverilogGenFailureReason(stderr) {
  if (!stderr) return null;
  const lines = stderr.split('\n').filter((line) => line.startsWith('error: '));
  return lines.length > 0 ? lines[lines.length - 1].slice('error: '.length).trim() : null;
}

/**
 * Returns the JSON summary `common.sverilog_gen` prints as the last line of
 * stdout on success, or null.
 */
export function parseSverilogGenSummary(stdout) {
  const lines = (stdout || '').trim().split('\n');
  try {
    const summary = JSON.parse(lines[lines.length - 1]);
    return summary && Array.isArray(summary.verilog_files) ? summary : null;
  } catch {
    return null;
  }
}
