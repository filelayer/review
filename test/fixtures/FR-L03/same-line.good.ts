export function retry(code: string) { const delay = Math.random() * 1000; return { code, delay }; }
