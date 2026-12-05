const DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173";

interface ICorsEnvironment {
  CORS_ORIGINS?: string;
  CORS_ORIGIN?: string;
}

export function getAllowedCorsOrigins(environment: ICorsEnvironment): Set<string> {
  const rawAllowedOrigins = environment.CORS_ORIGINS || environment.CORS_ORIGIN || DEFAULT_CORS_ORIGINS;

  return new Set(
    rawAllowedOrigins
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

/**
 * True when `origin` names the server that received the request, i.e. the packaged dashboard calling its own
 * API or loading its own module scripts and stylesheets (browsers send `Origin` for those too). Such requests
 * must not depend on the allowlist, or the UI breaks whenever it is opened through any address other than the
 * dev-server defaults, such as a LAN IP or hostname.
 */
export function isSameOrigin(origin: string, host: string | undefined): boolean {
  if (!host) {
    return false;
  }

  try {
    return new URL(origin).host === host.toLowerCase();
  } catch {
    return false;
  }
}
