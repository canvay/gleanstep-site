/**
 * 全站字体加载门禁的纯逻辑（#28 / #29）：
 * - 3 秒超时阈值与页面级字符样本采集（供 document.fonts.load 只请求当前页面需要的文楷分片）；
 * - 无 DOM 依赖，供 BaseLayout 客户端脚本与单元测试复用。
 */
export const FONT_GATE_TIMEOUT_MS = 3000;

/** 拉丁字母与数字样本：触发 EB Garamond 子集加载（单文件覆盖全部拉丁字符） */
export const LATIN_FONT_SAMPLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 页面没有任何汉字时的兜底文楷样本，保证门禁仍等待文楷就绪 */
export const CJK_FONT_SAMPLE = '拾阶大道三千，拾阶而上';

export interface FontLoadRequest {
  font: string;
  text: string;
}

/** 抽取页面文本中不重复的非 ASCII 非空白字符（保留出现顺序） */
export function collectCjkSample(text: string): string {
  const seen = new Set<string>();
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x7e || /\s/.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    out += ch;
  }
  return out;
}

/** 抽取代码块文本中不重复的非空白字符（保留出现顺序） */
export function collectCodeSample(text: string): string {
  const seen = new Set<string>();
  let out = '';
  for (const ch of text) {
    if (/\s/.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    out += ch;
  }
  return out;
}

/**
 * 生成当前页面需要等待的字体请求：
 * 文楷按页面实际汉字触发对应分片；EB Garamond 恒定等待（全站有拉丁/数字）；
 * 代码页才等待 Fira Code；存在斜体元素时才额外等待 EB Garamond Italic。
 */
export function buildFontLoadRequests(options: {
  text: string;
  hasCode: boolean;
  codeText?: string;
  hasItalic?: boolean;
}): FontLoadRequest[] {
  const cjk = collectCjkSample(options.text) || CJK_FONT_SAMPLE;
  const requests: FontLoadRequest[] = [
    { font: '400 16px "LXGW WenKai"', text: cjk },
    { font: '400 16px "EB Garamond"', text: LATIN_FONT_SAMPLE },
  ];
  if (options.hasItalic) {
    requests.push({ font: 'italic 400 16px "EB Garamond"', text: LATIN_FONT_SAMPLE });
  }
  if (options.hasCode) {
    const code = collectCodeSample(options.codeText ?? '');
    if (code) requests.push({ font: '400 16px "Fira Code"', text: code });
  }
  return requests;
}
