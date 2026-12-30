// A role read from a parsed document is no membership lookup (cold pass, 30 Dec 2026).
export function flatten(recordMap: any, blockId: string, entry: any) {
  recordMap.block[blockId] = { value: entry.value.value, role: entry.value.role ?? entry.role ?? 'reader' };
}
