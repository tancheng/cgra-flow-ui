import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Box,
  TextField,
  IconButton,
  Typography,
  Paper,
  InputAdornment,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Collapse,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Stack,
  CircularProgress,
  Alert,
  FormControlLabel,
  Switch,
  Chip
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import StopIcon from '@mui/icons-material/Stop';
import ClearIcon from '@mui/icons-material/Clear';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import {
  callOpenAICompatibleApi,
  runAgentLoop,
  AI_PROVIDERS
} from './services/aiApiService';
import { extractCgraConfig } from './services/aiConfigExtractor';
import { supabase } from '../lib/supabase';
import {
  submitSimulateJob,
  subscribeToJob
} from './services/verificationService';

function waitForJobCompletion(jobId, timeoutMs = 120000, signal = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      unsub();
      fn(val);
    };
    const onAbort = () => {
      const err = new Error('Agent stopped by user.');
      err.name = 'AbortError';
      finish(reject, err);
    };
    const timer = setTimeout(() => {
      finish(reject, new Error(`Job ${jobId} timed out.`));
    }, timeoutMs);
    const unsub = subscribeToJob(jobId, ({ status, result, error }) => {
      if (status === 'success') {
        finish(resolve, { status, info: result });
      } else if (status === 'failed') {
        finish(resolve, { status, error: error || 'Job failed', info: result });
      }
    });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    // Guard against fast jobs completing during realtime subscription setup
    supabase
      .from('jobs')
      .select('status, info, error_message')
      .eq('id', jobId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        if (data.status === 'success') {
          finish(resolve, { status: 'success', info: data.info });
        } else if (data.status === 'failed') {
          finish(resolve, { status: 'failed', error: data.error_message || 'Job failed', info: data.info });
        }
      })
      .catch(() => {});
  });
}

function AIAssistantPanel({
  onApplyConfig,
  architecture,
  mappingInfo,
  projectId = null,
  onSaveProject = null,
  customKernel = null,
  onSetCustomKernel = null,
}) {
  // Configuration state
  const [provider, setProvider] = useState('OpenAI');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(AI_PROVIDERS.OpenAI.defaultModel);
  const [configExpanded, setConfigExpanded] = useState(true);
  const [showApiKey, setShowApiKey] = useState(false);
  const [agentMode, setAgentMode] = useState(import.meta.env.VITE_LOCAL_MODE === 'true');

  // Chat state
  const [inputValue, setInputValue] = useState('');
  const [messages, setMessages] = useState([]);
  const [isThinking, setIsThinking] = useState(false);
  const chatHistoryRef = useRef([]);
  const abortCtrlRef = useRef(null);
  const customKernelRef = useRef(customKernel);
  customKernelRef.current = customKernel;
  const onSaveProjectRef = useRef(onSaveProject);
  onSaveProjectRef.current = onSaveProject;
  const onApplyConfigRef = useRef(onApplyConfig);
  onApplyConfigRef.current = onApplyConfig;

  useEffect(() => {
    return () => {
      abortCtrlRef.current?.abort();
    };
  }, []);

  // Config mode dialog state
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [lastRecommendedConfigs, setLastRecommendedConfigs] = useState(null);

  // Kernel description dialog state
  const [kernelDialogOpen, setKernelDialogOpen] = useState(false);
  const [kernelDescription, setKernelDescription] = useState('');

  // Handle provider change - reset model to default for new provider
  const handleProviderChange = (event) => {
    const newProvider = event.target.value;
    setProvider(newProvider);
    setModel(AI_PROVIDERS[newProvider].defaultModel);
  };

  // Add message to display
  const addMessage = useCallback((text, isUser = false) => {
    setMessages((prev) => [...prev, { text, isUser }]);
  }, []);

  // Update last message (for replacing "Thinking...")
  const updateLastMessage = useCallback((text) => {
    setMessages((prev) => {
      const newMessages = [...prev];
      if (newMessages.length > 0) {
        newMessages[newMessages.length - 1] = { text, isUser: false };
      }
      return newMessages;
    });
  }, []);

  const handleStopAgent = () => {
    abortCtrlRef.current?.abort();
  };

  // Handle sending message
  const handleSend = async () => {
    const userMessage = inputValue.trim();
    if (!userMessage || isThinking) return;

    // Add user message
    addMessage(userMessage, true);
    setInputValue('');

    // Add to chat history
    chatHistoryRef.current.push({ role: 'user', content: userMessage });

    // Show thinking indicator
    setIsThinking(true);
    addMessage(agentMode ? 'Agent exploring...' : 'Thinking...');

    try {
      if (agentMode) {
        const ctrl = new AbortController();
        abortCtrlRef.current = ctrl;
        let lastMappingJobId = null;

        const toolExecutors = {
          apply_architecture: async (args) => {
            if (!onApplyConfigRef.current) return { error: 'Architecture editor callback unavailable.' };
            const rows = Number(args.cgra_rows);
            const cols = Number(args.cgra_columns);
            if (!Number.isInteger(rows) || rows < 2 || rows > 8 || !Number.isInteger(cols) || cols < 2 || cols > 8) {
              return { error: `Invalid CGRA dimensions (${args.cgra_rows}x${args.cgra_columns}); rows and columns must be integers in 2..8.` };
            }
            const mRows = args.multi_cgra_rows != null ? Number(args.multi_cgra_rows) : 1;
            const mCols = args.multi_cgra_columns != null ? Number(args.multi_cgra_columns) : 1;
            if (!Number.isInteger(mRows) || mRows < 1 || mRows > 4 || !Number.isInteger(mCols) || mCols < 1 || mCols > 4) {
              return { error: `Invalid multi-CGRA grid (${mRows}x${mCols}); must be integers in 1..4.` };
            }
            onApplyConfigRef.current(args);
            // Allow React state & refs to flush before any follow-up save/mapping call
            await new Promise((r) => setTimeout(r, 200));
            return {
              applied: true,
              cgra_rows: rows,
              cgra_columns: cols,
              multi_cgra: `${mRows}x${mCols}`,
            };
          },
          set_custom_kernel: async ({ filename, content }) => {
            if (!filename || !content) return { error: 'Both filename and content are required.' };
            const name = filename.replace(/\.[^.]+$/, '');
            const ck = { name, filename, content };
            customKernelRef.current = ck;
            onSetCustomKernel?.(ck);
            return { loaded: true, name, filename, bytes: content.length };
          },
          run_mapping: async ({ benchmarks = ['fir'] }) => {
            if (!projectId) return { error: 'No active project.' };
            if (onSaveProjectRef.current) {
              const saved = await onSaveProjectRef.current();
              if (saved === false) {
                return { error: 'Failed to save updated architecture before mapping.' };
              }
            }
            const { data: { user } } = await supabase.auth.getUser();
            const ck = customKernelRef.current;
            const infoPayload = {
              benchmarks: Array.isArray(benchmarks) && benchmarks.length ? benchmarks : ['fir'],
              ...(ck ? { custom_kernel: ck } : {}),
            };
            const { data: newJob, error } = await supabase
              .from('jobs')
              .insert({
                project_id: projectId,
                user_id: user?.id,
                type: 'mapping',
                status: 'queued',
                info: infoPayload,
              })
              .select()
              .single();
            if (error) return { error: error.message };
            lastMappingJobId = newJob.id;
            const done = await waitForJobCompletion(newJob.id, 120000, ctrl.signal);
            if (done.status !== 'success') return { status: 'failed', error: done.error };
            const bm = done.info?.benchmarks || {};
            const compact = {};
            for (const [k, v] of Object.entries(bm)) {
              compact[k] = v?.status === 'success'
                ? { status: 'success', compiled_ii: v.compiled_ii, rec_mii: v.rec_mii, res_mii: v.res_mii }
                : { status: 'failed', error: v?.error };
            }
            return { mapping_job_id: newJob.id, benchmarks: compact };
          },
          run_zeonica_simulation: async ({ benchmark }) => {
            if (!projectId) return { error: 'No active project.' };
            const simJobId = await submitSimulateJob(projectId, {
              mappingJobId: lastMappingJobId,
              benchmark: benchmark || null,
              enableTrace: true,
            });
            const done = await waitForJobCompletion(simJobId, 120000, ctrl.signal);
            if (done.status !== 'success') return { status: 'failed', error: done.error };
            return {
              passed: done.info?.passed,
              cycles: done.info?.cycles,
              sim_wall_seconds: done.info?.sim_wall_seconds,
              return: done.info?.comparison?.return,
              mismatched_words: done.info?.comparison?.mismatched_words,
            };
          },
        };

        await runAgentLoop({
          provider,
          apiKey,
          model,
          messages: chatHistoryRef.current,
          architecture,
          mappingInfo,
          toolExecutors,
          maxSteps: 5,
          signal: ctrl.signal,
          onStep: ({ step, toolName, args, result }) => {
            const summary = `🔧 Step ${step}: \`${toolName}(${JSON.stringify(args).slice(0, 120)})\`\n→ ${JSON.stringify(result).slice(0, 260)}`;
            setMessages((prev) => {
              const copy = [...prev];
              // Insert step log before the trailing "Agent exploring..." indicator
              copy.splice(Math.max(0, copy.length - 1), 0, { text: summary, isUser: false });
              return copy;
            });
          },
          onFinal: (response) => {
            chatHistoryRef.current.push({ role: 'assistant', content: response });
            updateLastMessage(response);
            const configs = extractCgraConfig(response);
            if (configs) setLastRecommendedConfigs(configs);
            abortCtrlRef.current = null;
            setIsThinking(false);
          },
          onError: (errMsg) => {
            updateLastMessage(`⚠️ ${errMsg}`);
            abortCtrlRef.current = null;
            setIsThinking(false);
          },
        });
        return;
      }

      await callOpenAICompatibleApi({
        provider,
        apiKey,
        model,
        messages: chatHistoryRef.current,
        architecture,
        mappingInfo,
        onSuccess: (response) => {
          // Add to chat history
          chatHistoryRef.current.push({ role: 'assistant', content: response });

          // Update the "Thinking..." message with actual response
          updateLastMessage(response);

          // Extract CGRA config if present
          const configs = extractCgraConfig(response);
          if (configs) {
            setLastRecommendedConfigs(configs);

            // Add info about available configs
            const availableModes = [];
            if (configs.high_performance) availableModes.push('High Performance');
            if (configs.balanced) availableModes.push('Balanced');
            if (configs.low_power) availableModes.push('Low Power');

            // Add success indicator after the response
            setMessages((prev) => [
              ...prev,
              {
                text: `\n✅ Configuration extracted! Available modes: ${availableModes.join(', ')}\nClick "Apply AI-Generated CGRA Design" to apply.`,
                isUser: false
              }
            ]);
          }

          setIsThinking(false);
        },
        onError: (error) => {
          updateLastMessage(`⚠️ ${error}`);
          setIsThinking(false);
        }
      });
    } catch (error) {
      updateLastMessage(`⚠️ Error: ${error.message}`);
      setIsThinking(false);
    }
  };

  // Clear chat history and messages
  const handleClearChat = () => {
    setMessages([]);
    chatHistoryRef.current = [];
    setLastRecommendedConfigs(null);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  // Apply selected configuration
  const handleApplyConfig = (mode) => {
    setConfigDialogOpen(false);

    if (!lastRecommendedConfigs || !lastRecommendedConfigs[mode]) {
      return;
    }

    const config = lastRecommendedConfigs[mode];

    // Call the callback to update architecture
    if (onApplyConfig) {
      onApplyConfig(config);

      // Show success message
      const modeLabels = {
        high_performance: 'High Performance',
        balanced: 'Balanced',
        low_power: 'Low Power'
      };
      setMessages((prev) => [
        ...prev,
        {
          text: `✓ ${modeLabels[mode]} configuration applied:\n` +
            `  CGRA: ${config.cgra_rows}x${config.cgra_columns}\n` +
            `  Multi-CGRA: ${config.multi_cgra_rows}x${config.multi_cgra_columns}\n` +
            `  Config Memory: ${config.configMemSize} entries\n` +
            `  Data SPM: ${config.data_spm_kb} KB`,
          isUser: false
        }
      ]);
    }
  };

  // Generate CGRA from kernel description
  const handleGenerateFromKernel = () => {
    setKernelDialogOpen(true);
  };

  const handleKernelDialogSubmit = () => {
    if (!kernelDescription.trim()) return;

    setKernelDialogOpen(false);

    // Format the prompt
    const prompt = `Please recommend optimal CGRA parameters for: ${kernelDescription.trim()}`;

    // Set input and send
    setInputValue(prompt);
    setTimeout(() => {
      handleSend();
    }, 100);

    setKernelDescription('');
  };

  // Analyze mapping report
  const handleAnalyzeMapping = async () => {
    // Check if mapping info is available
    if (!mappingInfo || !mappingInfo.hasMapping) {
      setMessages((prev) => [
        ...prev,
        {
          text: 'ℹ️ No mapping data available.\nPlease first complete compilation and mapping in the Kernel panel, then click this button again for AI analysis.',
          isUser: false
        }
      ]);
      return;
    }

    // Gather mapping results
    const currentArch = architecture?.architecture || {};
    const currentRows = currentArch.multiCgraRows || 1;
    const currentCols = currentArch.multiCgraColumns || 1;
    const cgra = currentArch.CGRAs?.[0] || {};
    const peRows = cgra.perCgraRows || 4;
    const peCols = cgra.perCgraColumns || 4;

    const analyzePrompt = `Based on the following CGRA mapping results, analyze and recommend a better configuration:

## Current Configuration
- Multi-CGRA: ${currentRows}x${currentCols}
- Per CGRA: ${peRows}x${peCols} PEs
- Config Memory: ${cgra.configMemoryEntries || 8} entries

## Mapping Results
${mappingInfo.summary || 'Mapping data available'}

## Analysis Required
1. Is the current configuration optimal?
2. What improvements would you suggest?
3. Please provide CGRA parameter recommendations for high_performance, balanced, and low_power modes.`;

    // Set input and send
    setInputValue(analyzePrompt);
    setTimeout(() => {
      handleSend();
    }, 100);
  };

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'rgba(148,163,184,0.08)',
        borderRadius: 1,
        overflow: 'hidden'
      }}
    >
      {/* Header */}
      <Box
        sx={{
          p: 2.5,
          borderBottom: '1px solid',
          borderColor: 'rgba(148,163,184,0.3)'
        }}
      >
        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
          <Box>
            <Typography variant="subtitle1" color="text.primary">
              AI Assistant
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
              Co-design, map, and verify your CGRA architecture
            </Typography>
          </Box>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={agentMode}
                  onChange={(e) => setAgentMode(e.target.checked)}
                  disabled={isThinking}
                />
              }
              label={<Chip label="Agent Loop" size="small" color={agentMode ? 'primary' : 'default'} variant="outlined" sx={{ height: 22, fontSize: 11 }} />}
              sx={{ mr: 0 }}
            />
            {isThinking && agentMode && (
              <IconButton size="small" color="error" aria-label="Stop agent" onClick={handleStopAgent}>
                <StopIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        </Stack>
      </Box>

      {/* Configuration Section */}
      <Box
        sx={{
          borderBottom: '1px solid',
          borderColor: 'rgba(148,163,184,0.3)'
        }}
      >
        {/* Configuration Header */}
        <Box
          sx={{
            px: 2.5,
            py: 1.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            '&:hover': {
              bgcolor: 'rgba(148,163,184,0.05)'
            }
          }}
          onClick={() => setConfigExpanded(!configExpanded)}
        >
          <Typography variant="body2" color="text.primary" sx={{ fontWeight: 500 }}>
            Configuration
          </Typography>
          <IconButton size="small" sx={{ p: 0.5 }}>
            {configExpanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
          </IconButton>
        </Box>

        {/* Configuration Controls */}
        <Collapse in={configExpanded}>
          <Box
            sx={{
              px: 2.5,
              pb: 2,
              display: 'flex',
              flexDirection: 'column',
              gap: 2
            }}
          >
            {/* Provider and Model Row */}
            <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
              <FormControl size="small" sx={{ flex: 1 }}>
                <InputLabel>Provider</InputLabel>
                <Select
                  value={provider}
                  label="Provider"
                  onChange={handleProviderChange}
                  sx={{ bgcolor: 'rgba(148,163,184,0.1)' }}
                >
                  {Object.keys(AI_PROVIDERS).map((name) => (
                    <MenuItem key={name} value={name}>
                      {name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" sx={{ flex: 1 }}>
                <InputLabel>Model</InputLabel>
                <Select
                  value={model}
                  label="Model"
                  onChange={(e) => setModel(e.target.value)}
                  sx={{ bgcolor: 'rgba(148,163,184,0.1)' }}
                >
                  {AI_PROVIDERS[provider].models.map((modelName) => (
                    <MenuItem key={modelName} value={modelName}>
                      {modelName}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>

            {/* API Key */}
            <TextField
              size="small"
              label="API Key"
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={`Enter your ${provider} API key`}
              sx={{
                '& .MuiInputBase-root': {
                  bgcolor: 'rgba(148,163,184,0.1)'
                }
              }}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        onClick={() => setShowApiKey(!showApiKey)}
                        edge="end"
                        size="small"
                      >
                        {showApiKey ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                      </IconButton>
                    </InputAdornment>
                  )
                }
              }}
            />

            {!apiKey && (
              <Alert severity="info" sx={{ py: 0.5 }}>
                Enter your API key to start chatting with AI
              </Alert>
            )}
          </Box>
        </Collapse>
      </Box>

      {/* Messages Area */}
      <Box
        sx={{
          flex: 1,
          overflow: 'auto',
          p: 2.5,
          display: 'flex',
          flexDirection: 'column',
          gap: 2
        }}
      >
        {messages.length === 0 ? (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              textAlign: 'center',
              gap: 2
            }}
          >
            <SmartToyIcon
              sx={{
                fontSize: 48,
                color: 'text.secondary',
                opacity: 0.5
              }}
            />
            <Typography variant="body1" color="text.secondary">
              Chat with AI to get help configuring your CGRA architecture.
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ opacity: 0.7 }}>
              Ask questions about PE settings, connections, or optimization suggestions.
            </Typography>
          </Box>
        ) : (
          messages.map((message, index) => (
            <Paper
              key={index}
              sx={{
                p: 2,
                bgcolor: message.isUser
                  ? 'primary.main'
                  : 'rgba(148,163,184,0.15)',
                color: message.isUser ? 'primary.contrastText' : 'text.primary',
                alignSelf: message.isUser ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                borderRadius: 2,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word'
              }}
            >
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                {message.text}
              </Typography>
            </Paper>
          ))
        )}
      </Box>

      {/* Action Buttons */}
      <Box
        sx={{
          px: 2.5,
          py: 2,
          borderTop: '1px solid',
          borderBottom: '1px solid',
          borderColor: 'rgba(148,163,184,0.3)',
          display: 'flex',
          flexDirection: 'column',
          gap: 1
        }}
      >
        <Button
          variant="contained"
          size="small"
          fullWidth
          onClick={handleGenerateFromKernel}
          disabled={isThinking}
          sx={{
            textTransform: 'none',
            bgcolor: '#2E7D32',
            '&:hover': { bgcolor: '#1B5E20' }
          }}
        >
          Generate CGRA from Given Kernel
        </Button>
        <Button
          variant="contained"
          size="small"
          fullWidth
          disabled={!lastRecommendedConfigs || isThinking}
          onClick={() => setConfigDialogOpen(true)}
          sx={{
            textTransform: 'none',
            bgcolor: '#1565C0',
            '&:hover': { bgcolor: '#0D47A1' },
            '&:disabled': { bgcolor: 'rgba(21, 101, 192, 0.5)' }
          }}
        >
          Apply AI-Generated CGRA Design
        </Button>
        <Button
          variant="contained"
          size="small"
          fullWidth
          onClick={handleAnalyzeMapping}
          disabled={isThinking}
          sx={{
            textTransform: 'none',
            bgcolor: '#F57C00',
            '&:hover': { bgcolor: '#E65100' }
          }}
        >
          Analyze CGRA Mapping Report
        </Button>
      </Box>

      {/* Input Area */}
      <Box
        sx={{
          p: 2.5,
          borderTop: '1px solid',
          borderColor: 'rgba(148,163,184,0.3)'
        }}
      >
        <TextField
          fullWidth
          multiline
          maxRows={3}
          placeholder="Ask AI to help configure your CGRA..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          size="small"
          disabled={isThinking}
          sx={{
            '& .MuiInputBase-root': {
              bgcolor: 'rgba(148,163,184,0.1)',
              alignItems: 'flex-end'
            }
          }}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end" sx={{ gap: 0.5 }}>
                  {isThinking && <CircularProgress size={16} />}
                  <IconButton
                    onClick={handleClearChat}
                    size="small"
                    title="Clear chat"
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    onClick={handleSend}
                    disabled={!inputValue.trim() || isThinking}
                    size="small"
                    color="primary"
                    title="Send"
                  >
                    <SendIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              )
            }
          }}
        />
      </Box>

      {/* Configuration Mode Selection Dialog */}
      <Dialog
        open={configDialogOpen}
        onClose={() => setConfigDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ textAlign: 'center', pb: 1 }}>
          Select Configuration Mode
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', mb: 2 }}>
            Choose configuration mode:
          </Typography>
          <Stack direction="row" spacing={1.5} sx={{ mt: 1 }}>
            <Button
              variant="contained"
              fullWidth
              disabled={!lastRecommendedConfigs?.high_performance}
              onClick={() => handleApplyConfig('high_performance')}
              sx={{
                textTransform: 'none',
                bgcolor: '#1565C0',
                '&:hover': { bgcolor: '#0D47A1' },
                py: 2
              }}
            >
              High Performance
            </Button>
            <Button
              variant="contained"
              fullWidth
              disabled={!lastRecommendedConfigs?.balanced}
              onClick={() => handleApplyConfig('balanced')}
              sx={{
                textTransform: 'none',
                bgcolor: '#F57C00',
                '&:hover': { bgcolor: '#E65100' },
                py: 2
              }}
            >
              Balanced
            </Button>
            <Button
              variant="contained"
              fullWidth
              disabled={!lastRecommendedConfigs?.low_power}
              onClick={() => handleApplyConfig('low_power')}
              sx={{
                textTransform: 'none',
                bgcolor: '#2E7D32',
                '&:hover': { bgcolor: '#1B5E20' },
                py: 2
              }}
            >
              Low Power
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'center', pb: 2 }}>
          <Button
            onClick={() => setConfigDialogOpen(false)}
            variant="outlined"
            sx={{ textTransform: 'none' }}
          >
            Cancel
          </Button>
        </DialogActions>
      </Dialog>

      {/* Kernel Description Dialog */}
      <Dialog
        open={kernelDialogOpen}
        onClose={() => setKernelDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Describe Your Kernel/Application</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Describe the application or kernel you want to implement, and AI will recommend optimal CGRA parameters.
          </Typography>
          <TextField
            fullWidth
            multiline
            rows={4}
            value={kernelDescription}
            onChange={(e) => setKernelDescription(e.target.value)}
            placeholder="e.g., 'matrix multiplication', 'convolution for CNN', 'FFT processing', 'sparse matrix operations'..."
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setKernelDialogOpen(false)} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleKernelDialogSubmit}
            disabled={!kernelDescription.trim()}
            sx={{ textTransform: 'none' }}
          >
            Generate Configuration
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default AIAssistantPanel;
