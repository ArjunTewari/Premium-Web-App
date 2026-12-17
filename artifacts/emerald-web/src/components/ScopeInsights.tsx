import type { CSSProperties } from "react";

export type ScopedAeo = { source: string; note?: string; scores: Record<string, {
  score: number; mentions: number; models?: Record<string, { mentions: number; total: number }>;
}> };
type Post = { o: string; p: string; s: string | null; l: number; c: number; h: number; v: number; f?: number };
type Article = { o: string; k: "press" | "tv"; x: string; s: string; d: string; t: string; u: string; z?: number };
type Props = {
  scope: string; label: string; orgs: string[]; posts: Post[]; articles: Article[];
  platforms: string[]; kinds: string[]; aeo?: ScopedAeo;
};
const platformLabels: Record<string, string> = { li: "LinkedIn", x: "X", ig: "Instagram", yt: "YouTube" };
const box: CSSProperties = { background: "var(--elevate-1)", border: "1px solid var(--border-col)", borderRadius: 12, padding: 16, marginBottom: 16, color: "var(--text-main)" };
const cell: CSSProperties = { textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--border-col)", verticalAlign: "top" };
const safeUrl = (u: string) => /^https?:\/\//i.test(u || "") ? u : undefined;
const n = (v: number | undefined) => Number.isFinite(v) ? Math.max(0, Number(v)) : 0;

export function platformMetrics(posts: Post[]) {
  const followers = posts.filter((p) => n(p.f) > 0);
  const viewed = posts.filter((p) => n(p.v) > 0);
  const measured = followers.length ? followers : viewed;
  const basis = followers.length ? "followers" : viewed.length ? "views" : null;
  const rates = measured.map((p) => (n(p.l) + n(p.c) + (p.p === "ig" || p.p === "yt" ? 0 : n(p.h))) / (basis === "followers" ? n(p.f) : n(p.v)) * 100);
  return {
    posts: posts.length, likes: posts.reduce((a,p) => a+n(p.l),0), comments: posts.reduce((a,p) => a+n(p.c),0),
    shares: posts.reduce((a,p) => a+n(p.h),0), views: posts.reduce((a,p) => a+n(p.v),0),
    er: rates.length ? rates.reduce((a,b) => a+b,0)/rates.length : null, basis, measured: measured.length,
    audience: followers.length ? Math.max(...followers.map((p) => n(p.f))) : null,
  };
}

export default function ScopeInsights({ scope, label, orgs, posts, articles, platforms, kinds, aeo }: Props) {
  const scopedPosts = posts.filter((p) => p.s === scope && orgs.includes(p.o));
  const scopedArticles = articles.filter((a) => a.s === scope && orgs.includes(a.o) && kinds.includes(a.k));
  const total = scopedPosts.filter((p) => platforms.includes(p.p)).length;
  const rows = orgs.map((org) => {
    const mine = scopedPosts.filter((p) => p.o === org);
    return { org, count: mine.filter((p) => platforms.includes(p.p)).length,
      metrics: Object.fromEntries(platforms.map((p) => [p, platformMetrics(mine.filter((x) => x.p === p))])) };
  }).sort((a,b) => b.count-a.count || a.org.localeCompare(b.org));
  return <div aria-label={label + " details"}>
    <section style={box}>
      <h3>{label} · Social media</h3>
      <p>Engagement rate is the mean of post-level rates. Follower-based rates are preferred. Where followers are missing, views are used when available. Coverage is shown per cell.</p>
      <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead><tr><th style={cell}>Organisation</th>{platforms.map((p) => <th key={p} style={cell}>{platformLabels[p] || p}</th>)}<th style={cell}>Posts</th><th style={cell}>Social share</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.org}><th style={cell}>{r.org}</th>{platforms.map((p) => {
          const m = r.metrics[p];
          return <td key={p} style={cell}><details><summary>{m.posts} posts · {m.er === null ? "ER unavailable" : m.er.toFixed(2) + "% ER"}</summary>
            <div>{m.basis ? `${m.measured}/${m.posts} posts · ${m.basis}-based` : "No usable denominator"}</div>
            <div>Likes {m.likes} · Comments {m.comments} · Shares {m.shares} · Views {m.views}</div>
            {m.audience !== null && <div>Maximum recorded audience size {m.audience.toLocaleString()}</div>}
          </details></td>;
        })}<td style={cell}>{r.count}</td><td style={cell}>{total ? (100*r.count/total).toFixed(1) : "0.0"}%</td></tr>)}</tbody>
      </table></div>
    </section>
    <section style={box}>
      <h3>{label} · Press and TV</h3>
      {scopedArticles.some((a) => a.z) && <p role="note">Some entries are placeholders and are excluded from the counts below.</p>}
      <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead><tr><th style={cell}>Organisation</th><th style={cell}>Press</th><th style={cell}>TV</th><th style={cell}>Sources</th></tr></thead>
        <tbody>{orgs.map((o) => {
          const a = scopedArticles.filter((x) => x.o === o && !x.z);
          return <tr key={o}><th style={cell}>{o}</th><td style={cell}>{a.filter((x) => x.k === "press").length}</td>
            <td style={cell}>{a.filter((x) => x.k === "tv").length}</td><td style={cell}>
              {a.length ? <details><summary>View {a.length} sources</summary>{a.map((x,i) => <div key={i}>{safeUrl(x.u) ? <a href={safeUrl(x.u)} target="_blank" rel="noopener noreferrer">{x.t}</a> : x.t} · {x.x} · {x.d}</div>)}</details> : "—"}
            </td></tr>;
        })}</tbody>
      </table></div>
    </section>
    <section style={box}>
      <h3>{label} · LLM visibility</h3>
      {!aeo ? <p>No saved LLM measurement is available for this scope and period. Opening this view does not run paid queries.</p> : <>
        <p>Source {aeo.source}. {aeo.note}</p>
        <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
          <thead><tr><th style={cell}>Organisation</th><th style={cell}>AEO score</th><th style={cell}>Mentions</th><th style={cell}>Models</th></tr></thead>
          <tbody>{orgs.map((o) => { const s = aeo.scores[o]; return <tr key={o}><th style={cell}>{o}</th>
            <td style={cell}>{s ? s.score + "/100" : "—"}</td><td style={cell}>{s ? s.mentions : "—"}</td>
            <td style={cell}>{s?.models ? Object.entries(s.models).map(([m,v]) => <div key={m}>{m} {v.mentions}/{v.total}</div>) : "—"}</td></tr>; })}</tbody>
        </table></div>
      </>}
    </section>
  </div>;
}
