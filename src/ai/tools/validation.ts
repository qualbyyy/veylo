export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

export function fail(message: string): never {
  throw new ToolError(message);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown, field = 'args'): Record<string, unknown> {
  if (!isRecord(value)) fail(`Поле "${field}" должно быть объектом`);
  return value;
}

export function optionalString(
  args: Record<string, unknown>,
  key: string
): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') fail(`Поле "${key}" должно быть строкой`);
  return value;
}

export function requiredString(args: Record<string, unknown>, key: string): string {
  const value = optionalString(args, key);
  if (value === undefined || value.trim().length === 0) {
    fail(`Поле "${key}" обязательно и должно быть непустой строкой`);
  }
  return value.trim();
}

export function optionalNumber(
  args: Record<string, unknown>,
  key: string,
  bounds?: { min?: number; max?: number }
): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`Поле "${key}" должно быть числом`);
  }
  if (bounds?.min !== undefined && value < bounds.min) {
    fail(`Поле "${key}" должно быть ≥ ${bounds.min}`);
  }
  if (bounds?.max !== undefined && value > bounds.max) {
    fail(`Поле "${key}" должно быть ≤ ${bounds.max}`);
  }
  return value;
}

export function requiredNumber(
  args: Record<string, unknown>,
  key: string,
  bounds?: { min?: number; max?: number }
): number {
  const value = optionalNumber(args, key, bounds);
  if (value === undefined) fail(`Поле "${key}" обязательно`);
  return value;
}

export function optionalBoolean(
  args: Record<string, unknown>,
  key: string
): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') fail(`Поле "${key}" должно быть boolean`);
  return value;
}

export function optionalEnum<T extends string>(
  args: Record<string, unknown>,
  key: string,
  allowed: readonly T[]
): T | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    fail(`Поле "${key}" должно быть одним из: ${allowed.join(', ')}`);
  }
  return value as T;
}

export function normalizeHexColor(value: string, field = 'color'): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  fail(`Поле "${field}" должно быть HEX-цветом (#rrggbb)`);
}
