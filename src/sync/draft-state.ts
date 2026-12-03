import { isDeepStrictEqual } from 'node:util';

type Row = { id?: string; path?: string; name?: string; childTableId?: string; values: Record<string, unknown> };

function byPath(rows: Row[]): Map<string, Row> {
  const result = new Map<string, Row>();
  for (const row of rows) {
    const path = row.path || String(row.id || '');
    if (!path || result.has(path)) throw new Error(`Invalid or duplicate HubDB row path: ${path}`);
    result.set(path, row);
  }
  return result;
}

function content(row?: Row) {
  return row && { name: row.name, path: row.path, childTableId: row.childTableId, values: row.values };
}

export function unrelatedDraftPaths(published: Row[], draft: Row[], allowedPaths: string[] = []): string[] {
  const publishedByPath = byPath(published);
  const draftByPath = byPath(draft);
  const allowed = new Set(allowedPaths);
  return [...new Set([...publishedByPath.keys(), ...draftByPath.keys()])]
    .filter(path => !allowed.has(path) && !isDeepStrictEqual(content(publishedByPath.get(path)), content(draftByPath.get(path))))
    .sort();
}
