/** Casa "/admin/revisoes/:id" contra o caminho; devolve os parâmetros ou null. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean); const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    const seg = a[i]!;
    if (seg.startsWith(':')) { try { params[seg.slice(1)] = decodeURIComponent(b[i]!); } catch { return null; } }
    else if (seg !== b[i]) return null;
  }
  return params;
}
