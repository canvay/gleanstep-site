#!/usr/bin/env python3
"""
两字体子集化脚本（#29 修订 / #32 性能优化）：
- 中文与英文/数字：霞鹜文楷 LXGW WenKai（A5），按页面实际用字拆成多个互不重叠（unicode-range 不相交）的
  <100KB woff2 分片：core 只覆盖首屏关键页（首页）用字、固定文案、HUD 动态文案与基本拉丁字符（英文/数字）；
  pages 覆盖 about/projects/tools/blog 等内页共用字；shared 覆盖多篇文章共用字；每篇文章独有字单独分片。
  浏览器只加载当前页面实际用到的分片（#32：首页仅加载一个 ~25KB 的 core 分片并预加载）。
- 代码：Intel One Mono（SIL OFL 1.1）：直接复用官方提供 woff2（不修改字体文件，随附官方 OFL 许可）。
- 生成 `src/assets/fonts/*.woff2` 与 `src/styles/font-faces.css`（含 unicode-range）。

用法（先 `pnpm build` 以获得页面实际渲染文本）：
  python scripts/subset-fonts.py \
    --lxgw-source /path/to/LXGWWenKai-Regular.ttf \
    --intel-one-mono /path/to/IntelOneMono-Regular.woff2

依赖：Python + fontTools + brotli（与仓库验收脚本的字形覆盖检查相同）。
"""
from __future__ import annotations

import argparse
import html
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = ROOT / "src/assets/fonts"
CSS_OUT = ROOT / "src/styles/font-faces.css"
MAX_SUBSET_BYTES = 100 * 1024
MAX_GLYPHS_PER_CHUNK = 300

# 全站顶栏/页脚固定文案（构建产物若未包含时也纳入覆盖）
FIXED_COPY = (
    "拾阶大道三千，拾阶而上博客作品关于少年登山画窗后续块接入切换明暗模式全站导航首页前往页面印"
    "·©2026慢笔记事，不问归期"
)
# HUD 按钮在移动端/减动效静帧初始化时会把「暂停攀登」改写为「继续攀登」，该文案不在初始 HTML 中；
# 与固定文案一起并入 core，避免运行期触发额外分片（首页移动端曾因此多下载 ~30KB）。#32
DYNAMIC_COPY = "继续"
# 英文/数字由文楷呈现：基本拉丁字符随 core 分片下发（全站每页都会加载）
ASCII_PRINTABLE = "".join(chr(c) for c in range(0x20, 0x7F))
# 只保留默认启用特性与竖排替换（vert/vrt2）；不再用 * 打包 fwid/halt/salt/frac 等未启用特性，
# core 体积因此从 ~67KB 降到 ~25KB（#32）。
LAYOUT_FEATURES = "ccmp,locl,liga,clig,calt,vert,vrt2"


def strip_html_text(source: str) -> str:
    source = re.sub(r"<script\b[\s\S]*?</script>", "", source, flags=re.I)
    source = re.sub(r"<style\b[\s\S]*?</style>", "", source, flags=re.I)
    source = re.sub(r"<[^>]+>", "", source)
    return html.unescape(source)


def is_cjk_char(ch: str) -> bool:
    cp = ord(ch)
    return cp > 0x7E and not ch.isspace()


def cjk_chars(text: str) -> set[str]:
    return {ch for ch in text if is_cjk_char(ch)}


def run_subset(source: Path, chars: set[str], out: Path, workdir: Path) -> None:
    text_file = workdir / f"{out.stem}.txt"
    text_file.write_text("".join(sorted(chars)), encoding="utf-8")
    cmd = [
        sys.executable,
        "-m",
        "fontTools.subset",
        str(source),
        f"--text-file={text_file}",
        "--flavor=woff2",
        f"--output-file={out}",
        f"--layout-features={LAYOUT_FEATURES}",
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"subset failed for {out.name}: {result.stderr.strip()}")
    size = out.stat().st_size
    if size >= MAX_SUBSET_BYTES:
        raise RuntimeError(f"{out.name} 体积 {size} 超过 {MAX_SUBSET_BYTES} 字节目标，请拆小分片")


def unicode_ranges(path: Path) -> str:
    cmap = sorted(TTFont(path).getBestCmap().keys())
    ranges: list[tuple[int, int]] = []
    start = prev = cmap[0]
    for cp in cmap[1:]:
        if cp == prev + 1:
            prev = cp
            continue
        ranges.append((start, prev))
        start = prev = cp
    ranges.append((start, prev))
    parts = [
        f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}"
        for a, b in ranges
    ]
    return ", ".join(parts)


def cmap_set(path: Path) -> set[int]:
    return set(TTFont(path).getBestCmap().keys())


def chunk_chars(chars: set[str], label: str, single_label: bool = False) -> list[tuple[str, set[str]]]:
    ordered = sorted(chars)
    if not ordered:
        return []
    count = max(1, (len(ordered) + MAX_GLYPHS_PER_CHUNK - 1) // MAX_GLYPHS_PER_CHUNK)
    if single_label and count == 1:
        return [(label, set(ordered))]
    size = (len(ordered) + count - 1) // count
    return [
        (f"{label}-{i + 1}", set(ordered[i * size:(i + 1) * size]))
        for i in range(count)
        if ordered[i * size:(i + 1) * size]
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lxgw-source", required=True, type=Path)
    parser.add_argument("--intel-one-mono", required=True, type=Path)
    args = parser.parse_args()

    dist = ROOT / "dist"
    if not dist.exists():
        print("未找到 dist/，请先运行 `pnpm build`。", file=sys.stderr)
        return 1
    for label, path in [
        ("lxgw", args.lxgw_source),
        ("intel-one-mono", args.intel_one_mono),
    ]:
        if not path.exists():
            print(f"缺少字体源文件（{label}）：{path}", file=sys.stderr)
            return 1

    html_files = sorted(dist.rglob("*.html"))
    article_re = re.compile(r"^blog/[^/]+/index\.html$")
    # core 只承载首屏关键页（首页）+ 固定文案 + 基本拉丁；其他内页与文章按页拆片，
    # 浏览器只下载当前页面实际用到的分片（#32：移动首页只下载 core）。
    core_chars = set(ASCII_PRINTABLE) | cjk_chars(FIXED_COPY + DYNAMIC_COPY)
    article_chars: dict[str, set[str]] = {}
    pages_chars: set[str] = set()

    for file in html_files:
        rel = file.relative_to(dist).as_posix()
        raw = file.read_text(encoding="utf-8")
        text = strip_html_text(raw)
        if rel == "index.html":
            core_chars |= cjk_chars(text)
        elif article_re.match(rel):
            slug = rel.split("/")[1]
            article_chars.setdefault(slug, set()).update(cjk_chars(text))
        else:
            pages_chars |= cjk_chars(text)
    # BaseLayout 以 ?url 预加载单个 core 分片；core 超过上限会拆成 core-1/core-2，需显式报错
    if len(core_chars) > MAX_GLYPHS_PER_CHUNK:
        raise RuntimeError(
            f"core 字符数 {len(core_chars)} 超过单分片上限 {MAX_GLYPHS_PER_CHUNK}，"
            "请从 core 移出非首屏用字（pages/article 分片），以保持单个 core 分片可预加载"
        )

    content_dir = ROOT / "src/content/blog"
    draft_chars: set[str] = set()
    for source_file in sorted(content_dir.glob("*.md*")):
        source = source_file.read_text(encoding="utf-8")
        chars = cjk_chars(source)
        slug = re.sub(r"\.mdx?$", "", source_file.name)
        if slug in article_chars:
            article_chars[slug] |= chars
        else:
            draft_chars |= chars

    # 组装文楷分片（全局互不重叠，避免重叠 unicode-range 触发额外下载）：
    # core（首页 + 固定文案 + 基本拉丁）→ pages（about/projects/tools/blog 等内页共用）
    # → shared（多篇文章共用字）→ 每篇文章独有字 → 草稿/额外字符兜底
    pages_required = set(pages_chars)
    pages_chars -= core_chars
    article_usage: dict[str, list[str]] = {}
    remaining_by_article: dict[str, set[str]] = {}
    for slug, chars in article_chars.items():
        rest = chars - core_chars - pages_chars
        remaining_by_article[slug] = rest
        for ch in rest:
            article_usage.setdefault(ch, []).append(slug)
    shared_chars = {ch for ch, slugs in article_usage.items() if len(slugs) >= 2}
    unique_by_article: dict[str, set[str]] = {}
    for slug, chars in remaining_by_article.items():
        unique_by_article[slug] = chars - shared_chars

    lxgw_plan: list[tuple[str, set[str]]] = []
    lxgw_plan.extend(chunk_chars(core_chars, "core", single_label=True))
    lxgw_plan.extend(chunk_chars(pages_chars, "pages"))
    lxgw_plan.extend(chunk_chars(shared_chars, "shared"))
    for slug in sorted(unique_by_article):
        lxgw_plan.extend(chunk_chars(unique_by_article[slug], slug))

    assigned: set[str] = set()
    for suffix, chars in lxgw_plan:
        overlap = assigned & chars
        if overlap:
            raise RuntimeError(f"文楷分片 {suffix} 与已有分片字符重叠：{''.join(sorted(overlap))}")
        assigned |= chars

    extra = draft_chars - assigned
    for suffix, chars in chunk_chars(extra, "extra"):
        overlap = assigned & chars
        if overlap:
            raise RuntimeError(f"文楷兜底分片 {suffix} 字符重叠：{''.join(sorted(overlap))}")
        lxgw_plan.append((suffix, chars))
        assigned |= chars

    required_cjk = set(core_chars)
    for chars in article_chars.values():
        required_cjk |= chars
    required_cjk |= pages_required
    required_cjk |= draft_chars
    missing_plan = required_cjk - assigned
    if missing_plan:
        raise RuntimeError(f"字符规划未覆盖：{''.join(sorted(missing_plan))}")

    with tempfile.TemporaryDirectory() as tmp:
        workdir = Path(tmp)
        lxgw_src = workdir / "lxgw-source"
        shutil.copyfile(args.lxgw_source, lxgw_src)
        # 先清掉旧分片，避免遗留过期字形
        for old in FONTS_DIR.glob("lxgw-wenkai-*.woff2"):
            old.unlink()

        faces: list[tuple[str, str, str, Path]] = []  # (family, style, weight, path)
        lxgw_cmaps: list[tuple[str, set[int]]] = []
        for suffix, chars in lxgw_plan:
            out = FONTS_DIR / f"lxgw-wenkai-{suffix}.woff2"
            run_subset(lxgw_src, chars, out, workdir)
            cmap = cmap_set(out)
            for prev_suffix, prev_cmap in lxgw_cmaps:
                inter = cmap & prev_cmap
                if inter:
                    raise RuntimeError(
                        f"文楷分片 {suffix} 与 {prev_suffix} cmap 重叠：{len(inter)} 个码点"
                    )
            lxgw_cmaps.append((suffix, cmap))
            faces.append(("LXGW WenKai", "normal", "400", out))
            print(f"LXGW WenKai {suffix}: {len(chars)} chars, {out.stat().st_size} bytes")

        intel_out = FONTS_DIR / "intel-one-mono.woff2"
        shutil.copyfile(args.intel_one_mono, intel_out)
        intel_buf = intel_out.read_bytes()
        if intel_buf[:4] != b"wOF2":
            raise RuntimeError("Intel One Mono 源文件应为官方 woff2")
        if len(intel_buf) >= MAX_SUBSET_BYTES:
            raise RuntimeError(f"{intel_out.name} 体积 {len(intel_buf)} 超过 {MAX_SUBSET_BYTES} 字节目标")
        intel_cmap = cmap_set(intel_out)
        missing_ascii = sorted(set(ASCII_PRINTABLE) - {chr(cp) for cp in intel_cmap})
        if missing_ascii:
            raise RuntimeError(f"Intel One Mono 缺少基本拉丁字符：{''.join(missing_ascii)}")
        faces.append(("Intel One Mono", "normal", "400", intel_out))
        print(f"Intel One Mono: 官方 woff2 直接复用, {intel_out.stat().st_size} bytes")

    # 覆盖校验：文楷分片（含基本拉丁）覆盖所有页面/文章/固定文案字符；Intel 官方 woff2 覆盖基本拉丁
    lxgw_cmap: set[int] = set()
    for file in sorted(FONTS_DIR.glob("lxgw-wenkai-*.woff2")):
        lxgw_cmap |= cmap_set(file)
    missing = sorted(ch for ch in required_cjk if ord(ch) not in lxgw_cmap)
    if missing:
        raise RuntimeError(f"文楷分片缺字：{''.join(missing)}")
    union_cmap = set(lxgw_cmap) | intel_cmap

    lines = [
        "/* 由 scripts/subset-fonts.py 生成：文楷分片 + Intel One Mono 官方 woff2 @font-face（均 <100KB） */",
    ]
    for family, style, weight, path in faces:
        rel = f"../assets/fonts/{path.name}"
        lines.extend(
            [
                "@font-face {",
                f"  font-family: '{family}';",
                f"  src: url('{rel}') format('woff2');",
                f"  font-style: {style};",
                f"  font-weight: {weight};",
                "  font-display: swap;",
                f"  unicode-range: {unicode_ranges(path)};",
                "}",
            ]
        )
    CSS_OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"写入 {CSS_OUT.relative_to(ROOT)}（{len(union_cmap)} 个字形映射，覆盖 {len(required_cjk)} 个页面字符）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
