export function connectionError(error: unknown): Error | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^(?=.*[0-9])[0-9A-Z]{5}$/.test(code))
    return undefined;
  return error instanceof Error ? error : new Error(String(error));
}
