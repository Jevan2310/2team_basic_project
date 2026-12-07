import { registerTool } from './registry.js';
import { answer } from '../bot.service.js';

// 드라이브 문서 내용으로 답하기 (기존 12단계 봇: 봇 허용 폴더 중 묻는 사람이 볼 수 있는 문서만, 출처 카드)
// 봇 도구는 요청한 사람에게만 보이는 곳(봇 방·나만 보는 답)에서만 돌기 때문에 묻는 사람 권한으로 찾는다
registerTool({
  name: 'ask_documents',
  description: '회사 문서(규정·양식·안내 등) 내용에 대한 질문에 답해요. 예) "연차 신청 어떻게 해?", "출장비 기준 알려줘".',
  params: { question: { type: 'string', description: '문서에서 찾을 질문' } },
  required: ['question'],
  final: true,
  async run({ user }, { question }) {
    const r = await answer(question, { room: { type: 'bot' }, asker: user });
    return { text: r.content, sources: r.sources, mode: r.mode };
  },
});
