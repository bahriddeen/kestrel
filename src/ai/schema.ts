// Checks a tool call against its JSON schema (the subset shared/tools.json uses). Returns what is wrong, or null.
export interface Call { name: string; input: Record<string, unknown> }
export interface Tool { name: string; description: string; input_schema: { type: string; properties: Record<string, { type: string; enum?: string[]; minimum?: number; maximum?: number; pattern?: string }>; required?: string[] } }
export function invalid(tools: Tool[], c: Call): string | null {
  const t = tools.find((x) => x.name === c.name); if (!t) return `There is no command called ${c.name}.`; const s = t.input_schema, v = c.input; if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'The input must be an object.';
  for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) return `${k} is missing.`;
  for (const [k, x] of Object.entries(v)) {
    if (!Object.hasOwn(s.properties, k)) return `${k} is not an input of ${c.name}.`; const p = s.properties[k];
    if (p.type === 'number' || p.type === 'integer') { if (typeof x !== 'number' || !Number.isFinite(x) || (p.type === 'integer' && !Number.isInteger(x))) return `${k} must be a number.`; if (p.minimum !== undefined && x < p.minimum) return `${k} must be at least ${p.minimum}.`; if (p.maximum !== undefined && x > p.maximum) return `${k} must be at most ${p.maximum}.`; }
    else if (typeof x !== p.type) return `${k} must be a ${p.type}.`;
    if (p.enum && !p.enum.includes(x as string)) return `${k} must be one of ${p.enum.join(', ')}.`; if (p.pattern && !new RegExp(p.pattern).test(x as string)) return `${k} has the wrong form.`;
  } return null;
}
