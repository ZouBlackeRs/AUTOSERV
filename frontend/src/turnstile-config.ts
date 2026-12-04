const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

export function isTurnstileConfigured(): boolean {
  return Boolean(SITE_KEY);
}

export function turnstileSiteKey(): string {
  return SITE_KEY;
}
