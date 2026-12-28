#!/usr/bin/env python3
"""
三字体子集化脚本（#29）：
- 中文：霞鹜文楷 LXGW WenKai，按页面实际用字拆成多个互不重叠（unicode-range 不相交）的
  <100KB woff2 分片：core 覆盖首页/博客列表/关于/工具与全站顶栏页脚；shared 覆盖多篇文章共用字；
  每篇文章独有字单独分片。浏览器只加载当前页面实际用到的分片。
- 英文/数字：EB Garamond（常规 + 斜体）；代码：Fira Code。
- 生成 `src/assets/fonts/*.woff2` 与 `src/styles/font-faces.css`（含 unicode-range）。

用法（先 `pnpm build` 以获得页面实际渲染文本）：
  python scripts/subset-fonts.py \
    --lxgw-source /path/to/LXGWWenKai-Regular.ttf \
    --eb-garamond /path/to/EBGaramond[wght].ttf \
    --eb-garamond-italic /path/to/EBGaramond-Italic[wght].ttf \
    --fira-code /path/to/FiraCode[wght].ttf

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
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = ROOT / "src/assets/fonts"
CSS_OUT = ROOT / "src/styles/font-faces.css"
MAX_SUBSET_BYTES = 100 * 1024
MAX_GLYPHS_PER_CHUNK = 300

# 全站顶栏/页脚固定文案（构建产物若未包含时也纳入覆盖）
FIXED_COPY = (
    "拾阶大道三千，拾阶而上博客工具关于少年登山画窗后续块接入切换明暗模式全站导航首页前往页面印"
    "·©2026慢笔记事，不问归期"
)
EB_EXTRA_CHARS = "".join(
    [chr(c) for c in range(0x20, 0x7F)]
    + [chr(c) for c in range(0xA0, 0x100)]
    + [chr(c) for c in range(0x2010, 0x2028)]
    + [chr(c) for c in range(0x2030, 0x205F)]
    + ["€", "™"]
)
LATIN_RANGE = "U+0020-007E, U+00A0-00FF, U+2010-2027, U+2030-205E, U+20AC, U+2122"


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


def code_chars(source: str) -> set[str]:
    return {ch for ch in html.unescape(source) if not ch.isspace() and ord(ch) >= 0x20}


def run_subset(source: Path, chars: set[str], out: Path, features: str, workdir: Path) -> None:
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
        f"--layout-features={features}",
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


def instantiate_static(source: Path, out: Path, weight: int = 400) -> Path:
    """把可变字体固定到指定字重（Fira Code 代码字体只用 Regular 400）。"""
    font = TTFont(source)
    if "fvar" not in font:
        return source
    instantiateVariableFont(font, {"wght": weight}, inplace=True)
    # 源可变字体默认实例名为 Light，固定到 400 后同步名称表避免被误判为 Light 字重
    for record in font["name"].names:
        if record.platformID != 3:
            continue
        if record.nameID in (1, 16):
            record.string = "Fira Code"
        elif record.nameID in (2, 17):
            record.string = "Regular"
        elif record.nameID == 4:
            record.string = "Fira Code Regular"
        elif record.nameID == 6:
            record.string = "FiraCode-Regular"
    font.save(out)
    return out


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
    parser.add_argument("--eb-garamond", required=True, type=Path)
    parser.add_argument("--eb-garamond-italic", required=True, type=Path)
    parser.add_argument("--fira-code", required=True, type=Path)
    args = parser.parse_args()

    dist = ROOT / "dist"
    if not dist.exists():
        print("未找到 dist/，请先运行 `pnpm build`。", file=sys.stderr)
        return 1
    for label, path in [
        ("lxgw", args.lxgw_source),
        ("eb-garamond", args.eb_garamond),
        ("eb-garamond-italic", args.eb_garamond_italic),
        ("fira-code", args.fira_code),
    ]:
        if not path.exists():
            print(f"缺少字体源文件（{label}）：{path}", file=sys.stderr)
            return 1

    html_files = sorted(dist.rglob("*.html"))
    article_re = re.compile(r"^blog/[^/]+/index\.html$")
    core_chars = cjk_chars(FIXED_COPY)
    article_chars: dict[str, set[str]] = {}
    code_text = ""

    for file in html_files:
        rel = file.relative_to(dist).as_posix()
        raw = file.read_text(encoding="utf-8")
        text = strip_html_text(raw)
        if article_re.match(rel):
            slug = rel.split("/")[1]
            article_chars.setdefault(slug, set()).update(cjk_chars(text))
        else:
            core_chars |= cjk_chars(text)
        for block in re.findall(r"<(?:pre|code)\b[^>]*>[\s\S]*?</(?:pre|code)>", raw, flags=re.I):
            code_text += strip_html_text(block)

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
        for fence in re.findall(r"```[^\n]*\n([\s\S]*?)```", source):
            code_text += fence

    # 组装文楷分片（全局互不重叠，避免重叠 unicode-range 触发额外下载）：
    # core（全站公共）→ shared（多篇文章共用字，按使用篇数判定）→ 每篇文章独有字 → 草稿/额外字符兜底
    article_usage: dict[str, list[str]] = {}
    for slug, chars in article_chars.items():
        for ch in chars:
            if ch not in core_chars:
                article_usage.setdefault(ch, []).append(slug)
    shared_chars = {ch for ch, slugs in article_usage.items() if len(slugs) >= 2}
    unique_by_article: dict[str, set[str]] = {}
    for slug, chars in article_chars.items():
        unique_by_article[slug] = {
            ch for ch in chars
            if ch not in core_chars and ch not in shared_chars
        }

    lxgw_plan: list[tuple[str, set[str]]] = []
    lxgw_plan.extend(chunk_chars(core_chars, "core", single_label=True))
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
    required_cjk |= draft_chars
    missing_plan = required_cjk - assigned
    if missing_plan:
        raise RuntimeError(f"字符规划未覆盖：{''.join(sorted(missing_plan))}")

    eb_chars = set(EB_EXTRA_CHARS)
    # 页面用到的非 ASCII 拉丁符号（如 · … — “ ”）一并纳入 EB Garamond
    for chars in [*article_chars.values(), draft_chars, core_chars]:
        eb_chars |= {ch for ch in chars if ord(ch) <= 0xFF or 0x2000 <= ord(ch) <= 0x206F}
    fira_chars = set(chr(c) for c in range(0x20, 0x7F)) | code_chars(code_text)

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
            run_subset(lxgw_src, chars, out, "*", workdir)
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

        eb_out = FONTS_DIR / "eb-garamond-subset.woff2"
        run_subset(args.eb_garamond, eb_chars, eb_out, "kern,liga,clig,calt,ccmp,locl,mark,mkmk", workdir)
        faces.append(("EB Garamond", "normal", "400 800", eb_out))
        print(f"EB Garamond: {len(eb_chars)} requested chars, {eb_out.stat().st_size} bytes")

        ebi_out = FONTS_DIR / "eb-garamond-italic-subset.woff2"
        run_subset(args.eb_garamond_italic, eb_chars, ebi_out, "kern,liga,clig,calt,ccmp,locl,mark,mkmk", workdir)
        faces.append(("EB Garamond", "italic", "400 800", ebi_out))
        print(f"EB Garamond Italic: {len(eb_chars)} requested chars, {ebi_out.stat().st_size} bytes")

        fira_static = instantiate_static(args.fira_code, workdir / "fira-code-regular.ttf", 400)
        fira_out = FONTS_DIR / "fira-code-subset.woff2"
        run_subset(fira_static, fira_chars, fira_out, "calt,ccmp,locl,mark,mkmk,kern,liga", workdir)
        faces.append(("Fira Code", "normal", "400", fira_out))
        print(f"Fira Code: {len(fira_chars)} requested chars, {fira_out.stat().st_size} bytes")

    # 覆盖校验：全部 woff2 的 cmap 并集覆盖所有页面/文章/固定文案的非 ASCII 字符
    union_cmap: set[int] = set()
    for file in sorted(FONTS_DIR.glob("*.woff2")):
        union_cmap |= cmap_set(file)
    missing = sorted(ch for ch in required_cjk if ord(ch) not in union_cmap)
    if missing:
        raise RuntimeError(f"子集缺字：{''.join(missing)}")

    lines = [
        "/* 由 scripts/subset-fonts.py 生成：三字体子集 @font-face（按页面实际用字分片，均 <100KB） */",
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
    print(f"写入 {CSS_OUT.relative_to(ROOT)}（{len(union_cmap)} 个字形映射，覆盖 {len(required_cjk)} 个页面汉字）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
