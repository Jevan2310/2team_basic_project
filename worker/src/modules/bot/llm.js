import Anthropic from '@anthropic-ai/sdk';
import { config, getEnv } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';
import { assertBudget, addUsage, markExhausted, BudgetError } from './budget.js';

// ── 봇 AI 연결: Gemma(Workers AI) 와 Claude(Anthropic) 를 같은 모양으로 ──
//   chat({ system, messages, tools }) → { text, calls: [{ id, name, args }] }
//   complete({ system, prompt })      → 글 (도구 없이 한 번)
// messages 모양 (두 AI 공통):
//   { role: 'user', content }  { role: 'assistant', content, calls? }  { role: 'tool', id, name, content }
// tools 모양: [{ name, description, parameters(JSON Schema) }]

export const provider = () => config.bot.provider; // 'gemma' | 'claude' | null
export const aiEnabled = () => provider() !== null;
export const modelName = () => (provider() === 'gemma' ? config.bot.gemmaModel : provider() === 'claude' ? config.bot.model : null);

// ── Claude ──
let clientCache = { key: null, client: null };
export function claudeClient() {
  const key = config.bot.apiKey;
  if (!key) return null;
  if (clientCache.key !== key) clientCache = { key, client: new Anthropic({ apiKey: key, timeout: 60_000, maxRetries: 2 }) };
  return clientCache.client;
}

function toClaudeMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.id, content: m.content };
      const last = out.at(-1);
      // 도구 결과 여러 개는 user 메시지 하나에 모아야 함
      if (last?.role === 'user' && Array.isArray(last.content) && last.content.every((b) => b.type === 'tool_result')) last.content.push(block);
      else out.push({ role: 'user', content: [block] });
    } else if (m.role === 'assistant' && m.calls?.length) {
      out.push({
        role: 'assistant',
        content: [...(m.content ? [{ type: 'text', text: m.content }] : []), ...m.calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args ?? {} }))],
      });
    } else out.push({ role: m.role, content: m.content || ' ' });
  }
  return out;
}

async function claudeChat({ system, messages, tools, maxTokens }) {
  const response = await claudeClient().messages.create({
    model: config.bot.model,
    max_tokens: maxTokens,
    system,
    output_config: { effort: config.bot.effort },
    messages: toClaudeMessages(messages),
    ...(tools?.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
  });
  if (response.stop_reason === 'refusal') return { text: '이 요청에는 답할 수 없어요.', calls: [] };
  let text = '';
  const calls = [];
  for (const b of response.content) {
    if (b.type === 'text') text += b.text;
    else if (b.type === 'tool_use') calls.push({ id: b.id, name: b.name, args: b.input ?? {} });
  }
  return { text: text.trim(), calls };
}

// ── Gemma (Workers AI) ──
const parseArgs = (v) => {
  if (v && typeof v === 'object') return v;
  try {
    return JSON.parse(String(v ?? '{}')) ?? {};
  } catch {
    return {};
  }
};
// 추론 모델이 생각 과정을 글에 섞어 보내는 경우 지움
const stripThinking = (t) => String(t ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();

// 도구 호출을 못 하고 글로 {"tool": …, "args": …} 를 보낸 경우 (아래 "도구 없이 다시"도 이 모양으로 받음)
function callFromText(text) {
  const m = /\{[\s\S]*"tool"\s*:[\s\S]*\}/.exec(text);
  if (!m) return null;
  const obj = parseArgs(m[0]);
  return typeof obj.tool === 'string' && obj.tool ? { id: `c${randomHex(4)}`, name: obj.tool, args: parseArgs(obj.args) } : null;
}

function toGemmaMessages(system, messages, { plain = false } = {}) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'tool') {
      out.push(plain ? { role: 'user', content: `[도구 ${m.name} 결과]\n${m.content}` } : { role: 'tool', tool_call_id: m.id, name: m.name, content: m.content });
    } else if (m.role === 'assistant' && m.calls?.length) {
      out.push(
        plain
          ? { role: 'assistant', content: JSON.stringify({ tool: m.calls[0].name, args: m.calls[0].args }) }
          : {
              role: 'assistant',
              content: m.content || '',
              tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })),
            },
      );
    } else out.push({ role: m.role, content: m.content || ' ' });
  }
  return out;
}

// thinking: false → 생각 과정 없이 바로 답 (Gemma 4 는 기본으로 먼저 '생각'을 길게 써서, 한도가 작으면 답 칸이 빈 채로 끝남 — 2026-12-14)
async function runGemma(input, { thinking = true } = {}) {
  await assertBudget();
  let out;
  try {
    out = await getEnv().AI.run(config.bot.gemmaModel, thinking ? input : { ...input, chat_template_kwargs: { enable_thinking: false } });
  } catch (err) {
    // 4006: 오늘 무료 한도(뉴런)를 다 씀 → 그날은 끔
    if (/4006|daily free allocation|neurons/i.test(String(err?.message ?? err))) {
      await markExhausted();
      throw new BudgetError();
    }
    throw err;
  }
  await addUsage(out?.usage);
  const msg = out?.choices?.[0]?.message; // OpenAI 모양 응답
  const rawCalls = msg?.tool_calls ?? out?.tool_calls ?? [];
  return {
    text: stripThinking(msg?.content ?? out?.response ?? ''),
    calls: rawCalls.map((c) => ({ id: c.id ?? `c${randomHex(4)}`, name: c.function?.name ?? c.name, args: parseArgs(c.function?.arguments ?? c.arguments) })),
  };
}

async function gemmaChat({ system, messages, tools, maxTokens, thinking }) {
  if (!tools?.length) return runGemma({ messages: toGemmaMessages(system, messages), max_tokens: maxTokens }, { thinking });
  try {
    const res = await runGemma({
      messages: toGemmaMessages(system, messages),
      tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
      max_tokens: maxTokens,
    });
    if (!res.calls.length) {
      const fallback = callFromText(res.text);
      if (fallback) return { text: '', calls: [fallback] };
    }
    return res;
  } catch (err) {
    if (err instanceof BudgetError) throw err;
    // 도구 호출이 거절되면: 도구 목록을 글로 주고 "JSON 한 줄"로 고르게 해서 한 번 더 (의도 분류 → 서버가 실행)
    console.warn('[bot] Gemma 도구 호출 실패, JSON 방식으로 다시', err?.message);
    const list = tools.map((t) => `- ${t.name}: ${t.description} 인자: ${JSON.stringify(t.parameters.properties ?? {})}`).join('\n');
    const res = await runGemma({
      messages: toGemmaMessages(
        `${system}\n\n쓸 수 있는 도구:\n${list}\n\n도구가 필요하면 다른 말 없이 {"tool":"도구 이름","args":{…}} JSON 한 줄만 답하세요. 필요 없으면 평소처럼 답하세요.`,
        messages,
        { plain: true },
      ),
      max_tokens: maxTokens,
    });
    const call = callFromText(res.text);
    return call ? { text: '', calls: [call] } : res;
  }
}

// ── 공통 ──
export async function chat({ system, messages, tools = [], maxTokens = 2048, thinking = true }) {
  if (provider() === 'gemma') return gemmaChat({ system, messages, tools, maxTokens, thinking });
  if (provider() === 'claude') return claudeChat({ system, messages, tools, maxTokens });
  throw new Error('AI 가 설정되지 않았어요.');
}

export async function complete({ system, prompt, maxTokens = 2048 }) {
  // 글 한 번 쓰기(문서 답 · 요약 · 주간보고 초안 · 공문 읽기)는 생각 없이: 빈 답 막기 + AI 사용량 약 1/8
  return (await chat({ system, messages: [{ role: 'user', content: prompt }], maxTokens, thinking: false })).text;
}

export function errorText(err) {
  if (err instanceof BudgetError) return err.message;
  if (err instanceof Anthropic.RateLimitError) return 'AI 사용량이 많아요. 잠시 후 다시 물어봐 주세요.';
  if (err instanceof Anthropic.AuthenticationError) return 'AI 키가 올바르지 않아요. 관리자에게 알려 주세요.';
  if (err instanceof Anthropic.APIConnectionError) return 'AI 서비스에 연결하지 못했어요. 잠시 후 다시 물어봐 주세요.';
  return '답을 만들지 못했어요. 잠시 후 다시 물어봐 주세요.';
}
