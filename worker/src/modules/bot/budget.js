import { config, getStore } from '../../env.js';

// Workers AI 하루 사용량 상한 (뉴런). 넘으면 그날(UTC 기준, Cloudflare 무료 한도와 같은 0시 초기화)은 AI 기능을 끈다.
// 기록은 실시간 객체(Durable Object)의 내장 저장소에 (DB 표를 새로 만들지 않음). 봇 AI 호출은 모두 그 객체 안에서 일어난다.
// 객체 밖(일반 API 요청)에서는 그 요청의 메모리에만 — 거기서는 AI 를 부르지 않으므로 상태 확인용으로만 쓰임

// 뉴런 환산: Workers AI 가격(뉴런 1,000개 = $0.011)과 gemma-4-26b-a4b-it 가격(100만 토큰당 입력 $0.10 · 출력 $0.30)
// → 입력 1토큰 ≈ 0.00909 뉴런, 출력 1토큰 ≈ 0.02727 뉴런. 모델을 바꾸면 이 두 값도 그 모델 가격으로
const NEURONS_PER_INPUT_TOKEN = 0.10 / 1e6 / (0.011 / 1000);
const NEURONS_PER_OUTPUT_TOKEN = 0.30 / 1e6 / (0.011 / 1000);

export class BudgetError extends Error {
  constructor() {
    super('오늘 쓸 수 있는 AI 사용량을 다 썼어요. 내일 오전 9시(한국 시간) 이후에 다시 이용해 주세요.');
    this.name = 'BudgetError';
  }
}

const memory = new Map();
const dayKey = (d = new Date()) => `ai-neurons:${d.toISOString().slice(0, 10)}`;
const storage = () => getStore()?.realtime?.ctx?.storage ?? null;

async function read(key = dayKey()) {
  const s = storage();
  return Number((s ? await s.get(key) : memory.get(key)) ?? 0);
}
async function write(value) {
  const key = dayKey();
  const s = storage();
  if (!s) return void memory.set(key, value);
  await s.put(key, value);
  await s.delete(dayKey(new Date(Date.now() - 86400_000))); // 어제 기록은 지움 (쌓이지 않게)
}

export const limit = () => config.bot.dailyNeurons;

// AI 를 부르기 전에: 오늘 상한에 닿았으면 BudgetError
export async function assertBudget() {
  if ((await read()) >= limit()) throw new BudgetError();
}

// 부른 뒤: 응답의 토큰 수로 뉴런을 더함 (usage 가 없으면 아무것도 안 함)
export async function addUsage(usage) {
  const input = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? 0);
  const output = Number(usage?.completion_tokens ?? usage?.output_tokens ?? 0);
  if (!input && !output) return;
  await write((await read()) + input * NEURONS_PER_INPUT_TOKEN + output * NEURONS_PER_OUTPUT_TOKEN);
}

// Cloudflare 가 "오늘 무료 한도를 다 씀"(4006)으로 거절했을 때: 우리 기록도 상한으로 맞춤
export async function markExhausted() {
  await write(Math.max(await read(), limit()));
}

export async function usageToday() {
  return { used: Math.round(await read()), limit: limit() };
}
