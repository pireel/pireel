
type JsonSchema = Record<string, unknown>;

interface FieldBase<T> {
  jsonSchema: JsonSchema;
  fallback?: T;
  required?: true;
  coerce: (v: unknown) => T | undefined;
}

export type Field<T> = FieldBase<T>;

export function en<const V extends readonly string[]>(
  values: V,
  fallback: V[number],
  description?: string,
): Field<V[number]> {
  return {
    jsonSchema: { type: 'string', enum: [...values], default: fallback, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => (typeof v === 'string' && (values as readonly string[]).includes(v) ? (v as V[number]) : undefined),
  };
}

export function num(min: number, max: number, fallback: number, description?: string): Field<number> {
  return {
    jsonSchema: { type: 'number', minimum: min, maximum: max, default: fallback, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => {
      const n = typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? Number(v) : NaN;
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
    },
  };
}

export function bool(fallback: boolean, description?: string): Field<boolean> {
  return {
    jsonSchema: { type: 'boolean', default: fallback, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => (typeof v === 'boolean' ? v : undefined),
  };
}

export function text(maxLen: number, fallback = '', description?: string): Field<string> {
  return {
    jsonSchema: { type: 'string', maxLength: maxLen, default: fallback, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => (typeof v === 'string' ? v.slice(0, maxLen) : typeof v === 'number' ? String(v).slice(0, maxLen) : undefined),
  };
}

export function reqText(maxLen: number, placeholder: string, description?: string): Field<string> {
  return {
    jsonSchema: { type: 'string', maxLength: maxLen, minLength: 1, ...(description ? { description } : {}) },
    required: true,
    fallback: placeholder,
    coerce: (v) => {
      const s = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
      const t = s.slice(0, maxLen);
      return t.trim() ? t : undefined;
    },
  };
}

export function color(fallback = '', description?: string): Field<string> {
  return {
    jsonSchema: { type: 'string', format: 'color', default: fallback, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => {
      if (typeof v !== 'string') return undefined;
      const t = v.trim();
      if (!t) return '';
      return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) ? t : undefined;
    },
  };
}

export function shownWhen<T>(f: Field<T>, field: string, values: string[]): Field<T> {
  return { ...f, jsonSchema: { ...f.jsonSchema, showWhen: { field, in: values } } };
}

export function legacy<T>(f: Field<T>): Field<T> {
  return { ...f, jsonSchema: { ...f.jsonSchema, 'x-hidden': true } };
}

export function rows<F extends Record<string, Field<unknown>>>(
  fields: F,
  maxItems: number,
  fallback: Array<{ [K in keyof F]: F[K] extends Field<infer T> ? T : never }> = [],
  description?: string,
): Field<Array<{ [K in keyof F]: F[K] extends Field<infer T> ? T : never }>> {
  type Row = { [K in keyof F]: F[K] extends Field<infer T> ? T : never };
  const rowSchema: JsonSchema = {
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.jsonSchema])),
    required: Object.entries(fields)
      .filter(([, f]) => f.required)
      .map(([k]) => k),
  };
  return {
    jsonSchema: { type: 'array', items: rowSchema, maxItems, ...(description ? { description } : {}) },
    fallback,
    coerce: (v) => {
      if (!Array.isArray(v)) return undefined;
      const out: Row[] = [];
      for (const item of v.slice(0, maxItems)) {
        if (typeof item !== 'object' || item === null) continue;
        const row: Record<string, unknown> = {};
        for (const [k, f] of Object.entries(fields)) {
          const c = f.coerce((item as Record<string, unknown>)[k]);
          row[k] = c !== undefined ? c : f.fallback;
        }
        out.push(row as Row);
      }
      return out;
    },
  };
}

export type PropsOf<S> = S extends Schema<infer F> ? { [K in keyof F]: F[K] extends Field<infer T> ? T : never } : never;

export interface Schema<F extends Record<string, Field<unknown>>> {
  jsonSchema: JsonSchema;
  defaults: { [K in keyof F]: F[K] extends Field<infer T> ? T : never };
  parse: (input: unknown) => { [K in keyof F]: F[K] extends Field<infer T> ? T : never };
}

export function defineSchema<F extends Record<string, Field<unknown>>>(fields: F): Schema<F> {
  type P = { [K in keyof F]: F[K] extends Field<infer T> ? T : never };
  const defaults = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.fallback])) as P;
  return {
    jsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.jsonSchema])),
      required: Object.entries(fields)
        .filter(([, f]) => f.required)
        .map(([k]) => k),
    },
    defaults,
    parse: (input: unknown): P => {
      const src = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
      const out: Record<string, unknown> = {};
      for (const [k, f] of Object.entries(fields)) {
        const c = f.coerce(src[k]);
        out[k] = c !== undefined ? c : f.fallback;
      }
      return out as P;
    },
  };
}
