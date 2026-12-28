import type { TrailTopic } from '../../shared/api';

export interface UnitGroup { key: string; name: string | null; topics: TrailTopic[] }
/** Agrupa os tópicos por unidade, na ordem da trilha. Os sem unidade ficam juntos no fim. */
export function byUnit(topics: TrailTopic[]): UnitGroup[] {
  const out: UnitGroup[] = []; const loose: TrailTopic[] = [];
  for (const t of topics) { if (!t.unit) { loose.push(t); continue; } const g = out.find((x) => x.key === t.unit!.slug); if (g) g.topics.push(t); else out.push({ key: t.unit.slug, name: t.unit.name, topics: [t] }); }
  if (loose.length) out.push({ key: '-', name: null, topics: loose }); return out;
}
