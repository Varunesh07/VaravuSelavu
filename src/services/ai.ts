import { Draft, prepare } from './actions';
import { getCategories } from '../db/categories';
import { TransactionWithCategory, getTransactionById } from '../db/transactions';
import { actionSchemas } from './tools';
import { z } from 'zod';
import NetInfo from '@react-native-community/netinfo';
import { GROQ_API_URL, GROQ_MODEL, GROQ_FALLBACK_MODEL } from '../constants';
import { getGroqApiKey } from './aiKey';
import { buildSystemPrompt } from './prompt';
import { GROQ_TOOLS } from './tools';
import { executeToolCall, executeTransactions, ChartSnapshot } from './toolExecutor';
import { ChatMessage } from '../db/chats';

export interface AIResponse {
  text: string;
  draft?: Draft;
  chartSnapshot?: ChartSnapshot;
  error?: string;
  needsKey?: boolean;
  canRetry?: boolean;
}

const OVERALL_DEADLINE_MS = 25000;
const MAX_STEPS = 4;
const MAX_REQUESTS = 4;
const MAX_TOOL_CALLS = 6;

export async function resolveGroqModel(_apiKey: string) {
  return GROQ_MODEL;
}
/**
 * Sends a user message to Groq, executes tool calls locally, and returns the final answer.
 */
export async function sendChatMessage(
  userText: string,
  history: ChatMessage[] = [],
  chatId = 0,
): Promise<AIResponse> {
  // 1. Check network connectivity
  const netState = await NetInfo.fetch();
  if (netState.isConnected === false) {
    return {
      text: "No internet right now. I can chat again when you're back online.",
      canRetry: true,
    };
  }

  // 2. Check Groq API key
  const apiKey = await getGroqApiKey();
  if (!apiKey) {
    return {
      text: 'I need my AI key first. Add it in Settings → AI.',
      needsKey: true,
    };
  }

  // Resolve best available model
  let activeModel = await resolveGroqModel(apiKey);

  // 3. Build initial conversation messages
  const systemPrompt = await buildSystemPrompt();
  // Filter out any previous error messages
  const cleanHistory = history.filter(
    (m) =>
      !m.content.includes("I'm a bit slow right now") &&
      !m.content.includes('trouble processing') &&
      !m.content.includes('connection issue'),
  );
  const recentHistory = cleanHistory.slice(-6); // Last 6 messages

  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...recentHistory.map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: 'user', content: userText },
  ];

  // Overall deadline controller
  const overallController = new AbortController();
  const deadlineTimeout = setTimeout(() => {
    overallController.abort();
  }, OVERALL_DEADLINE_MS);

  let requestCount = 0;
  let toolCallCount = 0;
  let hasRetriedToolUse = false;
  let finalChartSnapshot: ChartSnapshot | undefined;

  let candidates: TransactionWithCategory[] = [];
  let returnedIds = new Set<number>();
  let invalid = false;

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      if (requestCount >= MAX_REQUESTS) break;
      requestCount++;

      // Call Groq API
      const res = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: activeModel,
          messages,
          tools: GROQ_TOOLS,
          tool_choice: 'auto',
          temperature: 0,
          max_completion_tokens: 1800,
          reasoning_effort: 'low',
        }),
        signal: overallController.signal,
      });

      if (res.status === 401) {
        clearTimeout(deadlineTimeout);
        return {
          text: "My key doesn't seem right. Check it in Settings → AI.",
          needsKey: true,
        };
      }

      if (res.status === 429) {
        clearTimeout(deadlineTimeout);
        return {
          text: "I've hit my free limit for now. Try again in a little while.",
          canRetry: true,
        };
      }

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const code = body?.error?.code;
        const unavailable = res.status === 404 || code === 'model_decommissioned' ||
          code === 'model_not_found' || code === 'model_permission_blocked_project' ||
          code === 'model_permission_blocked_org';
        if (unavailable && activeModel === GROQ_MODEL && requestCount < MAX_REQUESTS) {
          activeModel = GROQ_FALLBACK_MODEL;
          continue;
        }
        if (res.status === 400 && code === 'tool_use_failed' && !hasRetriedToolUse) {
          hasRetriedToolUse = true;
          messages.push({
            role: 'system',
            content: 'Retry using only valid native function arguments.',
          });
          continue;
        }
        clearTimeout(deadlineTimeout);
        return {
          text: [
            'Groq HTTP ' + res.status + ' · ' + activeModel,
            unavailable ? 'Model unavailable. Check model access in your Groq project.' :
            code === 'tool_use_failed' ? 'Panda could not prepare the requested action. Try rephrasing.' :
            res.status === 413 ? 'Request too large. Try a new chat.' :
            res.status === 403 ? 'Access denied. Check the Groq project permissions.' :
            res.status === 400 ? 'Groq rejected the request format.' :
            'Service unavailable. Please retry.',
            'No transaction was changed.',
          ].join(' '),
          canRetry: true,
        };
      }
      const data = await res.json();
      const choice = data?.choices?.[0];
      const assistantMsg = choice?.message;

      if (!assistantMsg) {
        break;
      }

      // If no tool calls, we have our final text response
      if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
        clearTimeout(deadlineTimeout);
        return {
          text: invalid
            ? 'Please clarify the amount, category or dates. Nothing was changed.'
            : assistantMsg.content || 'Please clarify your request.',
          chartSnapshot: finalChartSnapshot,
        };
      }

      // Process tool calls
      messages.push({ role: 'assistant', content: assistantMsg.content ?? null, tool_calls: assistantMsg.tool_calls });
      if (
        assistantMsg.tool_calls.filter((c: any) => c.function.name.startsWith('prepare_')).length >
        1
      ) {
        clearTimeout(deadlineTimeout);
        return {
          text: 'Please send one action at a time. Multiple new entries can go in one batch.',
        };
      }

      for (const call of assistantMsg.tool_calls) {
        if (toolCallCount >= MAX_TOOL_CALLS) throw Error('Tool limit');
        toolCallCount++;

        const toolName = call.function.name;
        let toolArgs: Record<string, any> = {};
        try {
          toolArgs = JSON.parse(call.function.arguments);
        } catch {
          toolArgs = { invalid: true };
        }

        let execution: Awaited<ReturnType<typeof executeToolCall>>;
        try {
          if (toolName.startsWith('prepare_')) {
            if ((toolName === 'prepare_update_transaction' || toolName === 'prepare_delete_transaction') &&
                !returnedIds.has(toolArgs?.id)) {
              throw Error('Search first and use an ID returned by the last search.');
            }
            const draft = await prepare(toolName, toolArgs, candidates, chatId);
            clearTimeout(deadlineTimeout);
            if ('undo' in draft)
              return { text: 'Review receipt #' + draft.undo + ' above and tap Undo to confirm.' };
            return { text: 'Review this proposal before saving.', draft };
          }
          if (toolName === 'get_categories') {
            actionSchemas.get_categories.parse(toolArgs);
            execution = {
              result: (await getCategories()).map(({ id, name, type }) => ({ id, name, type })),
            };
          } else {
            const search = toolName === 'search_transactions' || toolName === 'get_transactions';
            execution = await executeToolCall(toolName, toolArgs);
            if (search) {
              candidates = [];
              // A single-row page is not proof of a unique match. Keep the other
              // candidates local so Groq still receives only the requested page.
              const page = execution.result;
              returnedIds = new Set((page.transactions ?? []).map((t: { id: number }) => t.id));
              const local = page.total_count > 1 && page.transactions.length === 1 && !page.offset
                ? await executeTransactions({ ...toolArgs, limit: 5 }, toolName === 'search_transactions')
                : page;
              for (const item of local.transactions ?? []) {
                const tx = await getTransactionById(item.id);
                if (tx) candidates.push(tx);
              }
            }
          }
        } catch (error) {
          if (
            error instanceof z.ZodError &&
            error.issues.some(
              (issue) => issue.path.includes('amount') && issue.code === 'invalid_type',
            )
          ) {
            clearTimeout(deadlineTimeout);
            return { text: 'What amount in rupees should I use for each entry?' };
          }
          execution = {
            result: {
              error:
                error instanceof z.ZodError
                  ? 'Invalid or missing fields: ' +
                    error.issues.map((i) => i.path.join('.')).join(', ')
                  : error instanceof Error
                    ? error.message
                    : 'Unable to prepare action',
            },
          };
        }
        invalid = !!execution.result.error;

        if (execution.chartSnapshot) {
          finalChartSnapshot = execution.chartSnapshot;
        }

        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: toolName,
          content: JSON.stringify(execution.result),
        });
      }
    }

    clearTimeout(deadlineTimeout);

    return {
      text: 'I could not finish this request. Please clarify the dates or transaction.',
      chartSnapshot: finalChartSnapshot,
    };
  } catch (err: any) {
    clearTimeout(deadlineTimeout);
    if (err.name === 'AbortError') {
      return {
        text: 'I took too long to answer (over 25s). Try asking a simpler or shorter question.',
        canRetry: true,
      };
    }
    return {
      text: 'I ran into a connection issue while replying. Try again?',
      canRetry: true,
    };
  }
}
