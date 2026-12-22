"use strict";

// Rank comparable saved LLM visibility scores. Missing measurements never count as zero.
const SCOPES = [
  ["air-quality", "Air quality", "#3d8ef0"],
  ["climate", "Climate", "#e8743b"],
  ["sustainability", "Sustainability", "#34a56f"],
];
const escape = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
function denseRanks(values) {
  const distinct = [...new Set(values.filter((v) => v !== null))].sort((a,b) => b-a);
  return new Map(distinct.map((v,i) => [v,i+1]));
}
function rankScopes(scopeAeo, orgs) {
  const rows = [...new Set(orgs || [])].map((org) => {
    const scores = SCOPES.map(([id]) => {
      const v = scopeAeo?.[id]?.scores?.[org];
      if (!v || !Number.isFinite(v.score) || v.score < 0 || v.score > 100) return null;
      if (v.models && !Object.values(v.models).some((m) => Number.isFinite(m.total) && m.total > 0)) return null;
      return v.score;
    });
    const overall = scores.every((v) => v !== null) ? Math.round(scores.reduce((a,b) => a+b,0) / scores.length * 100) / 100 : null;
    return { org, scores, overall };
  });
  const ranks = SCOPES.map((_,i) => denseRanks(rows.map((r) => r.scores[i])));
  const overallRanks = denseRanks(rows.map((r) => r.overall));
  return rows.map((r) => ({...r, rank: overallRanks.get(r.overall) ?? null,
    scopeRanks: r.scores.map((s,i) => ranks[i].get(s) ?? null)}))
    .sort((a,b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.org.localeCompare(b.org));
}
function renderScopeRanking(scopeAeo, orgs) {
  const rows = rankScopes(scopeAeo, orgs);
  const cell = (score, rank, color) => score === null ? '<td style="padding:9px;color:#8993a1">—</td>' :
    '<td style="padding:9px"><b style="color:' + color + '">' + score + '%</b> <small>· #' + rank + '</small></td>';
  const notes = SCOPES.map(([id,label]) => scopeAeo?.[id]?.note ? '<p><b>' + label + '</b> · ' + escape(scopeAeo[id].note) + '</p>' : '').join('');
  const responses = SCOPES.map(([id,label]) => {
    const items = scopeAeo?.[id]?.responses;
    if (!Array.isArray(items) || !items.length) return '';
    return '<details style="margin:12px 0"><summary>' + label + ' LLM responses</summary>' +
      items.map((r) => '<div style="padding:10px;border-bottom:1px solid #64748b55"><b>' + escape(r.model) + (r.week ? ' · ' + escape(r.week) : '') + '</b><p>' + escape(r.question) + '</p><p style="white-space:pre-wrap">' + escape(r.text) + '</p></div>').join('') + '</details>';
  }).join('');
  const headers = SCOPES.map(([,label,color]) => '<th style="padding:9px;color:' + color + ';text-align:left">' + label + '</th>').join('');
  const body = rows.map((r) => '<tr style="border-bottom:1px solid #64748b44"><td style="padding:9px">' + (r.rank === null ? '—' : '#' + r.rank) + '</td><td style="padding:9px"><b>' + escape(r.org) + '</b></td>' +
    r.scores.map((s,i) => cell(s,r.scopeRanks[i],SCOPES[i][2])).join('') +
    '<td style="padding:9px">' + (r.overall === null ? '—' : r.overall + '%') + '</td></tr>').join('');
  return '<section class="sec" id="scope-llm-ranking"><div class="sh"><div class="se">Across scopes</div><h2 class="st">LLM visibility ranking</h2></div>' +
    '<p>Scores show the percentage of saved model answers mentioning each organisation. Scope ranks use these scores. Overall rank uses the equally weighted average of all three scopes. Ties share a rank. A dash means data is unavailable.</p>' +
    notes + '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr><th>Rank</th><th>Organisation</th>' + headers + '<th>Overall</th></tr></thead><tbody>' + body + '</tbody></table></div>' +
    (responses || '<p>Individual response text was not saved for this period.</p>') + '</section>';
}
module.exports = { rankScopes, renderScopeRanking, SCOPES };
