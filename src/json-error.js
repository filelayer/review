// Why a config file is not valid JSON, without its content. JSON.parse quotes a piece of the text
// next to some errors ("Unexpected token '/', "...":/s/Xq3vR8n"... is not valid JSON"), and a config
// can hold a share link's secret or a token in a query. So only the place is kept, when the message
// gives one (08 on PR 21, 31 Dec 2026).
export function jsonErrorPlace(e) {
  const m = String(e?.message ?? '');
  const lc = /line (\d+) column (\d+)/.exec(m);
  if (lc) return `at line ${lc[1]}, column ${lc[2]}`;
  const pos = /position (\d+)/.exec(m);
  if (pos) return `at character ${Number(pos[1]) + 1}`;
  return 'its content is not shown';
}
