/**
 * 全站字体加载门禁的纯逻辑（#28 / #29）：
 * - 3 秒超时阈值与页面字符样本采集（供 document.fonts.load 只请求当前页面需要的文楷分片）；
 * - 中文与英文/数字统一由霞鹜文楷呈现；代码块与等宽正文（[data-font-mono]）额外等待 Intel One Mono；
 * - 无 DOM 依赖，供 BaseLayout 客户端脚本与单元测试复用。
 */
export const FONT_GATE_TIMEOUT_MS = 3000;

/** 页面没有任何文本时的兜底样本：覆盖文楷 core 分片（含基本拉丁字符） */
export const DEFAULT_FONT_SAMPLE =
  '拾阶大道三千，拾阶而上 0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export interface FontLoadRequest {
  font: string;
  text: string;
}

/** 抽取页面文本中不重复的非空白字符（保留出现顺序；含英文/数字以命中文楷 core 分片） */
export function collectFontSample(text: string): string {
  const seen = new Set<string>();
  let out = '';
  for (const ch of text) {
    if (/\s/.test(ch) || seen.has(ch)) continue;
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
 * 文楷按页面实际用字触发对应分片（英文/数字也在文楷 core 内）；
 * 代码块或等宽正文（[data-font-mono]）才等待 Intel One Mono
 * （其中的汉字由文楷回退呈现）。
 */
export function buildFontLoadRequests(options: {
  text: string;
  hasCode: boolean;
  codeText?: string;
  monoText?: string;
}): FontLoadRequest[] {
  const sample = collectFontSample(options.text) || DEFAULT_FONT_SAMPLE;
  const requests: FontLoadRequest[] = [
    { font: '400 16px "LXGW WenKai"', text: sample },
  ];
  const code = options.hasCode ? collectCodeSample(options.codeText ?? '') : '';
  const mono = collectCodeSample(options.monoText ?? '');
  const intelSample = collectCodeSample(`${code}${mono}`);
  if (intelSample) {
    requests.push({ font: '400 16px "Intel One Mono"', text: intelSample });
  }
  return requests;
}
