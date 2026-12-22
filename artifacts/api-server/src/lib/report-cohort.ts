// The retired Monday schedule tracked this cohort before Dasra and Social Alpha were added.
export const CURRENT_REPORT_ORGS: string[] = [
  "Air Pollution Action Group",
  "Airveda",
  "Aurassure",
  "Centre for Science and Environment",
  "Chintan Environmental Research and Action Group",
  "Climate Trends",
  "Council on Energy, Environment and Water",
  "CREA",
  "CSTEP",
  "Dasra",
  "EnviroCatalysts",
  "EPIC India",
  "Health Effects Institute",
  "ICCT",
  "IIT Delhi",
  "IIT Kanpur",
  "RaahGiri",
  "Social Alpha",
  "SRIHER",
  "Sustainable Futures Collaborative",
  "TERI",
  "Vital Strategies",
  "WRI India"
];
export const LEGACY_REPORT_ORGS = CURRENT_REPORT_ORGS.filter((org) => org !== "Dasra" && org !== "Social Alpha");
export function sameCohort(a: string[], b: string[]): boolean {
  const expected = [...b].sort();
  return a.length === b.length && [...a].sort().every((org, i) => org === expected[i]);
}
