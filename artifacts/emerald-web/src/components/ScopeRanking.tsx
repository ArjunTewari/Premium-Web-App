import type { CSSProperties } from "react";
import type { ScopedAeo } from "./ScopeInsights";

const scopes = [
  ["air-quality", "Air quality", "#3d8ef0"],
  ["climate", "Climate", "#e8743b"],
  ["sustainability", "Sustainability", "#34a56f"],
] as const;
type Response = { model: string; question: string; text: string; week?: string };
type Aeo = ScopedAeo & { responses?: Response[] };
const cell: CSSProperties = { textAlign: "left", padding: "9px 10px", borderBottom: "1px solid var(--border-col)" };
function ranks(values: (number | null)[]) {
  return new Map([...new Set(values.filter((v): v is number => v !== null))].sort((a,b) => b-a).map((v,i) => [v,i+1]));
}
export default function ScopeRanking({ orgs, data }: { orgs: string[]; data?: Record<string, Aeo> }) {
  const rows = [...new Set(orgs)].map((org) => {
    const scores = scopes.map(([id]) => {
      const v = data?.[id]?.scores?.[org];
      if (!v || !Number.isFinite(v.score) || v.score < 0 || v.score > 100 ||
        (v.models && !Object.values(v.models).some((m) => Number.isFinite(m.total) && m.total > 0))) return null;
      return v.score;
    });
    const overall = scores.every((v) => v !== null)
      ? Math.round(scores.reduce<number>((a,b) => a + (b ?? 0), 0) / scores.length * 100) / 100 : null;
    return { org, scores, overall };
  });
  const perScope = scopes.map((_,i) => ranks(rows.map((r) => r.scores[i])));
  const overallRanks = ranks(rows.map((r) => r.overall));
  rows.sort((a,b) => (overallRanks.get(a.overall ?? -1) ?? Infinity) - (overallRanks.get(b.overall ?? -1) ?? Infinity) || a.org.localeCompare(b.org));
  return <section style={{ background: "var(--elevate-1)", border: "1px solid var(--border-col)", borderRadius: 12, padding: 16, marginBottom: 16, color: "var(--text-main)" }}>
    <h3>LLM visibility ranking</h3>
    <p>Percentage of saved model answers mentioning each organisation. Overall rank uses the equally weighted average of all three scopes. Ties share a rank. A dash means data is unavailable.</p>
    {scopes.map(([id,label]) => data?.[id]?.note && <p key={id}><b>{label}</b> · {data[id].note}</p>)}
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
      <thead><tr><th style={cell}>Rank</th><th style={cell}>Organisation</th>
        {scopes.map(([id,label,color]) => <th key={id} style={{ ...cell, color }}>{label}</th>)}<th style={cell}>Overall</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.org}><td style={cell}>{r.overall === null ? "—" : "#" + overallRanks.get(r.overall)}</td><th style={cell}>{r.org}</th>
        {r.scores.map((score,i) => <td key={scopes[i][0]} style={cell}>{score === null ? "—" : <><b style={{ color: scopes[i][2] }}>{score}%</b> · #{perScope[i].get(score)}</>}</td>)}
        <td style={cell}>{r.overall === null ? "—" : r.overall + "%"}</td></tr>)}</tbody>
    </table></div>
    {scopes.some(([id]) => data?.[id]?.responses?.length) ? scopes.map(([id,label]) => !!data?.[id]?.responses?.length &&
      <details key={id} style={{ marginTop: 12 }}><summary>{label} LLM responses</summary>
        {data[id].responses?.map((r,i) => <div key={i} style={{ padding: 10, borderBottom: "1px solid var(--border-col)" }}>
          <b>{r.model}{r.week ? " · " + r.week : ""}</b><p>{r.question}</p><p style={{ whiteSpace: "pre-wrap" }}>{r.text}</p>
        </div>)}
      </details>) : <p>Individual response text was not saved for this period.</p>}
  </section>;
}
