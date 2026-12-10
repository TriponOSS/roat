// Message markdown rendering (inline + block), extracted from App.tsx.
// Pure apart from injected nameOf/copyText so the cache stays module-local.
import type { ReactNode } from "react";
import type { Msg } from "./types";
import { escapeRe, mediaKind } from "./utils";
import { LazyImage, Spoiler } from "./components";

const MD_CACHE = new Map<string, ReactNode[]>();

export function renderInline(text: string, mentionNames: string[], kp: string): ReactNode[] {
  const inlineCacheKey = `i:${kp}:${mentionNames.join("\u0000")}:${text}`;
  const cachedInline = MD_CACHE.get(inlineCacheKey);
  if (cachedInline) return cachedInline;
  const mentionAlt = mentionNames.length ? `(@(?:${mentionNames.slice().sort((a, b) => b.length - a.length).map(escapeRe).join("|")}))` : "(?!)";
  const pattern = new RegExp([
    "(`{1,2})([\\s\\S]+?)\\1",
    "(\\|\\|[^|\\n]+\\|\\|)",
    "(\\[[^\\]]+\\]\\((?:https?:\\/\\/)[^\\s)]+\\))",
    "((?:https?:\\/\\/|www\\.)[^\\s<]+)",
    "(\\*\\*[^*\\n]+\\*\\*)",
    "(~~[^~\\n]+~~)",
    "(\\*[^*\\n]+\\*)",
    "(_[^_\\n]+_)",
    mentionAlt,
  ].join("|"), "g");
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  let mm: RegExpExecArray | null;
  while ((mm = pattern.exec(text)) !== null) {
    if (mm.index > last) out.push(text.slice(last, mm.index));
    const full = mm[0];
    const key = `${kp}-${k++}`;
    if (mm[2] !== undefined) { let codeText = mm[2]; if (codeText.length > 1 && codeText.startsWith(" ") && codeText.endsWith(" ") && codeText.trim()) codeText = codeText.slice(1, -1); out.push(<code key={key} className="md-code">{codeText}</code>); }
    else if (mm[3]) out.push(<Spoiler key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</Spoiler>);
    else if (mm[4]) {
      const lm = full.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const kind = lm ? mediaKind(lm[2]) : null;
      if (!lm) out.push(full);
      else if (kind === "image") out.push(<span key={key} className="block my-1"><LazyImage src={lm[2]} alt={lm[1]} onClick={() => { window.open(lm[2], "_blank", "noopener,noreferrer"); }} /></span>);
      else if (kind === "video") out.push(<video key={key} controls preload="metadata" src={lm[2]} className="w-full max-w-[420px] max-h-64 rounded-md my-1 block" onDoubleClick={(e) => e.stopPropagation()} />);
      else out.push(<a key={key} href={lm[2]} target="_blank" rel="noreferrer noopener" className="md-link" onClick={(e) => e.stopPropagation()}>{renderInline(lm[1], mentionNames, key)}</a>);
    } else if (mm[5]) {
      let url = full;
      while (url.length > 0 && /[.,!?;:]/.test(url.slice(-1))) url = url.slice(0, -1);
      while (url.endsWith(")") && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
      const href = url.startsWith("www.") ? `https://${url}` : url;
      const kind = mediaKind(href);
      if (kind === "image") out.push(<span key={key} className="block my-1"><LazyImage src={href} alt={url} onClick={() => { window.open(href, "_blank", "noopener,noreferrer"); }} /></span>);
      else if (kind === "video") out.push(<video key={key} controls preload="metadata" src={href} className="w-full max-w-[420px] max-h-64 rounded-md my-1 block" onDoubleClick={(e) => e.stopPropagation()} />);
      else out.push(<a key={key} href={href} target="_blank" rel="noreferrer noopener" className="md-link" onClick={(e) => e.stopPropagation()}>{url}</a>);
      last = mm.index + url.length;
      continue;
    }
    else if (mm[6]) out.push(<strong key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</strong>);
    else if (mm[7]) out.push(<s key={key}>{renderInline(full.slice(2, -2), mentionNames, key)}</s>);
    else if (mm[8] || mm[9]) out.push(<em key={key}>{renderInline(full.slice(1, -1), mentionNames, key)}</em>);
    else if (mm[10]) out.push(<span key={key} className="mention">{full}</span>);
    last = mm.index + full.length;
  }
  if (last < text.length) out.push(text.slice(last));
  if (MD_CACHE.size > 500) MD_CACHE.clear();
  MD_CACHE.set(inlineCacheKey, out);
  return out;
}

export function renderMarkdown(m: Msg, nameOf: (userid?: string) => string, copyText: (text: string, ok?: string) => Promise<boolean>): ReactNode[] {
  const mentionNames = [...new Set((m.mentions ?? []).map((u) => nameOf(u)).filter(Boolean))];
  const mdCacheKey = `m:${mentionNames.join("\u0000")}:${m.body}`;
  const cachedMd = MD_CACHE.get(mdCacheKey);
  if (cachedMd) return cachedMd;
  const blocks: ReactNode[] = [];
  let key = 0;
  const segments: { code: boolean; text: string; lang?: string }[] = [];
  let scan = 0;
  while (scan < m.body.length) {
    const start = m.body.indexOf("```", scan);
    if (start === -1) { segments.push({ code: false, text: m.body.slice(scan) }); break; }
    const close = m.body.indexOf("```", start + 3);
    if (close === -1) { segments.push({ code: false, text: m.body.slice(scan) }); break; }
    if (start > scan) segments.push({ code: false, text: m.body.slice(scan, start) });
    const inner = m.body.slice(start + 3, close);
    let lang = "";
    let content = inner;
    const nl = inner.indexOf("\n");
    if (nl !== -1) {
      const firstLine = inner.slice(0, nl).trim();
      if (/^[\w+#.-]*$/.test(firstLine)) { lang = firstLine; content = inner.slice(nl + 1); }
    }
    content = content.replace(/^\n/, "").replace(/\n$/, "");
    segments.push({ code: true, text: content, lang });
    scan = close + 3;
  }
  for (const seg of segments) {
    if (seg.code) {
      const bk = key++;
      if (seg.lang) {
        blocks.push(
          <div key={`b${bk}`} className="md-codeblock">
            <div className="md-codeblock-head"><span>{seg.lang}</span><button className="md-copy" onClick={() => { void copyText(seg.text, "Copied"); }}>Copy</button></div>
            <pre className="md-pre"><code>{seg.text}</code></pre>
          </div>
        );
      } else {
        blocks.push(<pre key={`b${bk}`} className="md-pre"><code>{seg.text}</code></pre>);
      }
      continue;
    }
    const lines = seg.text.split("\n");
    let para: string[] = [];
    const flushPara = () => {
      if (!para.length) return;
      const t = para.join("\n");
      const bk = key++;
      blocks.push(<p key={`b${bk}`} className="m-0 whitespace-pre-wrap">{renderInline(t, mentionNames, `b${bk}`)}</p>);
      para = [];
    };
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      const quote = line.match(/^>\s?(.*)$/);
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (!line.trim()) { flushPara(); i++; continue; }
      if (heading) {
        flushPara();
        const lvl = Math.min(3, heading[1].length);
        const cls = lvl === 1 ? "text-[19px]" : lvl === 2 ? "text-[17px]" : "text-[15.5px]";
        const bk = key++;
        blocks.push(<p key={`b${bk}`} role="heading" aria-level={2} className={`m-0 font-display font-semibold ${cls} mt-1`}>{renderInline(heading[2].replace(/\s+#+\s*$/, ""), mentionNames, `h${bk}`)}</p>);
        i++;
        continue;
      }
      if (line.match(/^-#\s+(.*)$/)) {
        flushPara();
        const sub = line.match(/^-#\s+(.*)$/)![1];
        const bk = key++;
        blocks.push(<p key={`b${bk}`} className="m-0 text-[13px] text-[#8a8a8a] my-0.5">{renderInline(sub, mentionNames, `s${bk}`)}</p>);
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushPara();
        blocks.push(<hr key={`b${key++}`} className="md-hr" />);
        i++;
        continue;
      }
      if (quote) {
        flushPara();
        const qlines: string[] = [];
        while (i < lines.length) { const qm = lines[i].match(/^>\s?(.*)$/); if (!qm) break; qlines.push(qm[1]); i++; }
        const bk = key++;
        blocks.push(<div key={`b${bk}`} className="border-l-2 pl-2.5 my-1 opacity-90" style={{ borderColor: "var(--accent)" }}>{qlines.map((ql, qi) => (<span key={qi}>{renderInline(ql, mentionNames, `q${bk}-${qi}`)}{qi < qlines.length - 1 ? <br /> : null}</span>))}</div>);
        continue;
      }
      if (ul || ol) {
        flushPara();
        const items: string[] = [];
        const re = ul ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
        while (i < lines.length) { const im = lines[i].match(re); if (!im) break; items.push(im[1]); i++; }
        const bk = key++;
        const inner = items.map((it, ii) => {
          const tm = it.match(/^\[( |x|X)\]\s+(.*)$/);
          if (tm) {
            const done = tm[1].toLowerCase() === "x";
            return (<li key={ii} className={done ? "opacity-60 line-through" : undefined}><span aria-hidden="true">{done ? "☑" : "☐"}</span> {renderInline(tm[2], mentionNames, `l${bk}-${ii}`)}</li>);
          }
          return (<li key={ii}>{renderInline(it, mentionNames, `l${bk}-${ii}`)}</li>);
        });
        blocks.push(ul ? (<ul key={`b${bk}`} className="list-disc pl-5 my-1 m-0">{inner}</ul>) : (<ol key={`b${bk}`} className="list-decimal pl-5 my-1 m-0">{inner}</ol>));
        continue;
      }
      para.push(line);
      i++;
    }
    flushPara();
  }
  if (MD_CACHE.size > 500) MD_CACHE.clear();
  MD_CACHE.set(mdCacheKey, blocks);
  return blocks;
}
