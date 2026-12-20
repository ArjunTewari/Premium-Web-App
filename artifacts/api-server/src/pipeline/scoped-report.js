"use strict";
// Scoped exports use the same Client View stylesheet as the full report.
function renderScopedReport(ds, opts = {}) {
  const { injectReportTag } = require("./report-tag");
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const scope = ds.scopes.find((s) => s.id === opts.topic);
  if (!scope) throw new Error("Unknown report scope");
  const picked = Array.isArray(opts.orgs) ? opts.orgs.filter((o) => ds.orgs.includes(o)) : [];
  const orgs = picked.length ? ds.orgs.filter((o) => picked.includes(o)) : ds.orgs;
  const posts = (ds.posts || []).filter((p) => p.s === scope.id && orgs.includes(p.o));
  const arts = (ds.articles || []).filter((a) => a.s === scope.id && orgs.includes(a.o) && !a.z);
  const platforms = { li: "LinkedIn", x: "X", ig: "Instagram", yt: "YouTube" };
  const n = (v) => Number.isFinite(v) && v >= 0 ? v : 0;
  const link = (url, title) => /^https?:\/\//i.test(String(url || "")) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title || url)}</a>` : esc(title || "");
  const section = (id, number, title, desc, content) => `<section class="sec" id="${id}"><div class="sh"><div class="se">Section ${String(number).padStart(2, "0")}</div><h2 class="st">${esc(title)}</h2><div class="sd">${esc(desc)}</div><div class="sdiv"></div></div>${content}</section>`;
  const palette = ["3d8ef0","e05c3a","4caf74","c9922a","a371f7","e05c5c","14b8a6","f97316","8b5cf6","06b6d4","84cc16","ef4444","ec4899"];
  const orgColors = new Map(ds.orgs.map((o,i) => [esc(o), "#" + palette[i % palette.length]]));
  const table = (headers, rows) => `<div style="overflow-x:auto"><table class="nt"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v,i) => i === 0 && orgColors.has(v) ? `<td><span style="font-family:monospace;font-weight:700;color:${orgColors.get(v)}">${v}</span></td>` : `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const count = (o, kind) => arts.filter((a) => a.o === o && a.k === kind).length;
  const orgRows = (kind) => [...orgs].sort((a,b) => count(b,kind)-count(a,kind)).map((o) => [esc(o), count(o,kind)]);
  const aeo = ds.scopeAeo?.[scope.id];
  const models = [...new Set(orgs.flatMap((o) => Object.keys(aeo?.scores?.[o]?.models || {})))];
  const llmRows = [...orgs].sort((a,b) => n(aeo?.scores?.[b]?.mentions)-n(aeo?.scores?.[a]?.mentions)).map((o) => {
    const s = aeo?.scores?.[o];
    return [esc(o), s ? esc(s.score) + "/100" : "—", s ? esc(s.mentions) : "—", ...models.map((m) => {
      const v = s?.models?.[m]; return v ? `${esc(v.mentions)}/${esc(v.total)}` : "—";
    })];
  });
  const { renderScopedSocial } = require("./scoped-social-table");
  const citeRows = arts.map((a) => [esc(a.o), esc(a.x), esc(a.d), link(a.u,a.t)]);
  const sections = [
    ["sov", "Press Analytics", "Article mentions for the selected scope and organisations.", table(["Organisation","Press articles"], orgRows("press"))],
    ["tv", "TV Channel Coverage", "Television news coverage for the selected scope.", table(["Organisation","TV articles"], orgRows("tv"))],
    ["appendix", "Citations", "Saved article sources for this scope.", citeRows.length ? table(["Organisation","Outlet","Date","Article"], citeRows) : "<p>No saved articles for this scope.</p>"],
    ["aeo", "LLM Visibility", "Saved AI visibility measurements for this scope.", aeo
      ? `<p class="sd">${esc(aeo.source)}. ${esc(aeo.note || "")} Model columns show mentions per questions measured.</p>${table(["Organisation","AEO score","Mentions",...models],llmRows)}`
      : "<p>No saved LLM measurement is available for this scope and period.</p>"],
    ["social", "Social Media Presence", "Scope-specific social presence by organisation, with platform colours, engagement rates, audience sizes and share of voice.", renderScopedSocial(posts, orgs, ds.orgs)],
    ["score", "Organisation Summary", "Counts for the selected scope and organisations.", table(["Organisation","Press","TV","Social posts","LLM mentions"],orgs.map((o) => [esc(o),count(o,"press"),count(o,"tv"),posts.filter((p) => p.o === o).length, aeo?.scores?.[o] ? esc(aeo.scores[o].mentions) : "—"]))]
  ];
  const css = require("./report-theme")(orgs, `175px ${orgs.map(() => "1fr").join(" ")}`);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="emerald-interactive" content="${esc(scope.id)}"><title>${esc(scope.label)} Media Intelligence</title><style>${css}</style>
<script>try{if(localStorage.getItem('emerald-theme')==='light')document.documentElement.setAttribute('data-theme','light')}catch(e){}function toggleTheme(){var r=document.documentElement;var light=r.getAttribute('data-theme')!=='light';if(light)r.setAttribute('data-theme','light');else r.removeAttribute('data-theme');try{localStorage.setItem('emerald-theme',light?'light':'dark')}catch(e){}document.getElementById('theme-btn').textContent=light?'Dark Mode':'Light Mode'}</script></head><body>
<div class="edit-bar" id="edit-bar"><span class="org-count-badge">${orgs.length} orgs analysed</span><button class="edit-btn" id="theme-btn" onclick="toggleTheme()">Light Mode</button><button class="edit-btn" onclick="window.print()">Print</button></div>
<div class="shell"><nav class="sidenav"><a href="#header" class="sidenav-logo-link"><div class="sidenav-logo"><div class="badge-type"><span class="bt-type">CLIENT VIEW</span> · <span class="bt-meta">${esc(ds.dateFrom)}</span></div><div class="sidenav-logo-name">Starline Tech</div><div class="sidenav-logo-sub">Media Intelligence</div></div></a>
<div class="nav-lbl">Report sections</div>${sections.map(([id,title]) => `<a href="#${id}" class="nav-a">${esc(title)}</a>`).join("")}
<div class="sidenav-footer">CONFIDENTIAL</div></nav>
<div class="mob-nav">${sections.map(([id,title]) => `<a href="#${id}">${esc(title)}</a>`).join("")}</div>
<main class="main"><header class="rh" id="header"><div class="ey">Media Intelligence · India</div><h1 class="rt">${esc(scope.label)}<br><span class="rti">Media Pulse</span></h1>
<div class="rm">Period: ${esc(ds.dateFrom)} &rarr; ${esc(ds.dateTo)}</div><div class="chips">${orgs.map((o) => `<span class="chip">${esc(o)}</span>`).join("")}</div></header>
${ds.coverage?.note ? `<p class="sd">${esc(ds.coverage.note)}</p>` : ""}
${ds.articlesSample ? '<p class="sd">Some historical article data may be placeholders. Placeholder records are excluded.</p>' : ""}
${sections.map(([id,title,desc,content], i) => section(id,i+1,title,desc,content)).join("")}
</main></div></body></html>`;
  return injectReportTag(html, { kind: `${scope.label} report`, from: ds.dateFrom, to: ds.dateTo });
}
module.exports = { renderScopedReport };
