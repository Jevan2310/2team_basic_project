// 봇 도구 모음. 새 도구 파일을 만들면 여기에 import 한 줄 추가 (registerTool 로 스스로 등록됨)
import './documents.js';
import './drive.js';
import './calendar.js';
import './chat.js';
import './people.js';
import './notices.js';
import './meetings.js';
import './reports.js';
import './officialDocs.js';
import './guides.js';

export { getTool, allTools, specsOf, checkArgs } from './registry.js';
