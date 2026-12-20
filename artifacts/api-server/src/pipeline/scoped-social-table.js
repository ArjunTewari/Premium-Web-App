"use strict";
function renderScopedSocial(posts, orgs, allOrgs) {
  const esc = (v) => String(v ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const palette = ["3d8ef0","e05c3a","4caf74","c9922a","a371f7","e05c5c","14b8a6","f97316","8b5cf6","06b6d4","84cc16","ef4444","ec4899"];
  const platforms = [{id:"li",name:"LI",color:"#4a7fd4"},{id:"x",name:"X",color:"#4a9fd4"},{id:"ig",name:"IG",color:"#e05c9c"},{id:"yt",name:"YT",color:"#e53935"}];
  const num = (x) => Number.isFinite(x) && x >= 0 ? x : 0;
  const fmt = (x) => Math.round(x).toLocaleString("en-IN");
  const color = (o) => "#" + palette[Math.max(0,allOrgs.indexOf(o)) % palette.length];
  const rows = orgs.map((o) => {
    const cells = platforms.map((p) => {
      const mine = posts.filter((x) => x.o === o && x.p === p.id);
      const withFollowers = mine.filter((x) => num(x.f) > 0);
      const withViews = mine.filter((x) => num(x.v) > 0);
      const measured = withFollowers.length ? withFollowers : withViews;
      const follower = withFollowers.length ? withFollowers[0].f : 0;
      const er = measured.length ? 100 * measured.reduce((s,x) => s + num(x.l) + num(x.c) + (["li","x"].includes(p.id) ? num(x.h) : 0),0) /
        measured.reduce((s,x) => s + (withFollowers.length ? num(x.f) : num(x.v)),0) : null;
      return {...p, count:mine.length, follower, er, measured:measured.length, basis:withFollowers.length ? (p.id === "yt" ? "subscribers" : "followers") : "views",
        likes:mine.reduce((s,x)=>s+num(x.l),0), comments:mine.reduce((s,x)=>s+num(x.c),0), shares:mine.reduce((s,x)=>s+num(x.h),0), views:mine.reduce((s,x)=>s+num(x.v),0)};
    });
    return {o,cells,total:cells.reduce((s,c)=>s+c.count,0)};
  }).sort((a,b)=>b.total-a.total);
  const total = rows.reduce((s,r)=>s+r.total,0);
  const cols = platforms.flatMap((p)=>[`${p.name} posts`,`${p.name} ER%`,`${p.name} ${p.id === "yt" ? "subs" : "flw"}`].map(name=>({name,color:p.color})));
  const head = [{name:"#",color:"var(--muted2)"},{name:"Org",color:"var(--muted2)"},...cols,{name:"Total",color:"var(--amber)"},{name:"SoV%",color:"#4caf74"}];
  const cell = (v,c,weight=600) => `<td style="padding:8px 12px;text-align:center;font-family:monospace;font-size:18px;font-weight:${weight};color:${c}">${v}</td>`;
  const dash = '<span style="color:var(--muted)">—</span>';
  let rank=0,last=null;
  const body = rows.map((r) => {
    if (r.total !== last) { rank++; last=r.total; }
    return `<tr style="border-top:1px solid var(--border)">${cell("#"+rank,"var(--muted2)")}<td style="padding:8px 12px"><span style="font-family:monospace;font-size:18px;font-weight:700;color:${color(r.o)}">${esc(r.o)}</span></td>
      ${r.cells.map(c=>cell(c.count ? fmt(c.count) : "0",c.color,700)+
        cell(c.er === null ? dash : `<span title="${c.measured}/${c.count} posts, based on ${c.basis}">${c.er.toFixed(2)}%${c.measured < c.count ? "*" : ""}</span>`,c.color)+
        cell(c.follower ? fmt(c.follower) : dash,c.color)).join("")}
      ${cell(fmt(r.total),color(r.o),700)}${cell((total ? 100*r.total/total : 0).toFixed(1)+"%","#4caf74")}</tr>`;
  }).join("");
  const cohort = `<tr style="background:var(--surface);border-top:1px solid var(--border)"><td colspan="2" style="padding:5px 12px;font-family:monospace;font-weight:700;color:var(--muted)">COHORT</td>
    ${platforms.map((p,i)=>cell(fmt(rows.reduce((s,r)=>s+r.cells[i].count,0)),p.color)+cell(dash,"var(--muted)")+cell(dash,"var(--muted)")).join("")}
    ${cell(fmt(total),"var(--amber)")}${cell(total ? "100%" : "—","#4caf74")}</tr>`;
  const detail = rows.filter(r=>r.total).map(r=>`<details style="border-top:1px solid var(--border);padding:10px 12px"><summary style="cursor:pointer;color:${color(r.o)};font-weight:700">${esc(r.o)}</summary>
    <div style="overflow-x:auto"><table class="nt"><thead><tr><th>Platform</th><th>Likes</th><th>Comments</th><th>Shares</th><th>Views</th></tr></thead><tbody>
    ${r.cells.filter(c=>c.count).map(c=>`<tr><td style="color:${c.color}">${c.name}</td><td>${fmt(c.likes)}</td><td>${fmt(c.comments)}</td><td>${fmt(c.shares)}</td><td>${fmt(c.views)}</td></tr>`).join("")}</tbody></table></div></details>`).join("");
  return `<div style="overflow-x:auto;border:1px solid var(--border);border-radius:8px;margin-bottom:16px"><table style="width:100%;border-collapse:collapse;font-size:17px">
    <thead><tr style="background:var(--surface2)">${head.map(h=>`<th style="padding:8px 12px;text-align:center;font-size:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${h.color};white-space:nowrap">${h.name}</th>`).join("")}</tr>${cohort}</thead><tbody>${body}</tbody></table></div>
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:10px 14px;font-family:monospace;font-size:14px;color:var(--muted2);line-height:1.9;margin-bottom:16px">
    <strong>LEGEND</strong> · <span style="color:#4a7fd4">LI</span> LinkedIn · <span style="color:#4a9fd4">X</span> X/Twitter · <span style="color:#e05c9c">IG</span> Instagram · <span style="color:#e53935">YT</span> YouTube<br>
    flw = followers · subs = subscribers · SoV% = share of saved scope posts. ER uses engagement divided by followers or subscribers, with views as a fallback. Hover for coverage. A dash indicates unavailable data. Counts reflect saved posts.</div>
    <h3 style="color:var(--text)">Engagement details</h3>${detail}`;
}
module.exports = { renderScopedSocial };
