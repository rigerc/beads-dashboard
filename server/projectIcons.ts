import { open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { characterEntities } from "character-entities";
import { characterEntitiesLegacy } from "character-entities-legacy";

/*
 * Project icon discovery, following T3 Code's ProjectFaviconResolver
 * (github.com/pingdotgg/t3code, apps/server/src/project/ProjectFaviconResolver.ts, MIT) without its
 * t3.json `iconPath` override. Lookup order, first hit wins:
 *   1. well-known icon paths,
 *   2. an icon declared with `<link rel="icon">` (or a JSX/object `rel: "icon"`) in an HTML or root route file,
 *   3. Flutter's default `web/favicon.png`.
 * When all of those miss, a dashboard-specific step scans the repo for brand icons (see `findBrandIcon`), so
 * projects that keep their icon in e.g. `assets/brand/` or `docs/public/` still get one.
 * Every candidate must resolve, symlinks included, to a file inside the project directory.
 */

const ICON_CACHE_CAPACITY = 512;
const ICON_SOURCE_SCAN_BYTES = 128 * 1024;
const ICON_POSITIVE_CACHE_TTL_MS = 10 * 60_000;
const ICON_NEGATIVE_CACHE_TTL_MS = 60_000;
/** Icons larger than this are not served; real favicons and app icons are far smaller. */
const MAX_SERVED_ICON_BYTES = 1024 * 1024;

export const PROJECT_ICON_CANDIDATES = [
  "favicon.svg",
  "favicon.ico",
  "favicon.png",
  "public/favicon.svg",
  "public/favicon.ico",
  "public/favicon.png",
  "app/favicon.ico",
  "app/favicon.png",
  "app/icon.svg",
  "app/icon.png",
  "app/icon.ico",
  "src/favicon.ico",
  "src/favicon.svg",
  "src/app/favicon.ico",
  "src/app/icon.svg",
  "src/app/icon.png",
  "assets/icon.svg",
  "assets/icon.png",
  "assets/logo.svg",
  "assets/logo.png",
  ".idea/icon.svg",
  "Resources/AppIcon.icns",
  "AppIcon.icns",
] as const;

// Flutter's default favicon ranks below icons a project declares in its source.
const FALLBACK_ICON_CANDIDATES = ["web/favicon.png"] as const;

// Brand icon scan (dashboard extension, after T3 Code's lookup).
const BRAND_SCAN_MAX_DEPTH = 5;
const BRAND_SCAN_MAX_ENTRIES = 20_000;
const BRAND_ICON_MIN_SCORE = 30;
const BRAND_ICON_EXTENSIONS = new Set([".svg", ".png", ".ico", ".webp"]);
// Build output, dependencies, tool state, and sub-projects whose icons are not the repo's own.
const BRAND_SCAN_SKIP_DIRS = new Set([
  "node_modules", ".git", ".beads", "target", "dist", "build", "out", "coverage", ".next", ".nuxt", ".cache",
  ".venv", "venv", "__pycache__", "vendor", "third_party", ".dart_tool", ".gradle", "Pods", ".idea", ".vscode",
  "apps", "packages", "examples", "example", "templates", "template", "fixtures", "test", "tests", "__tests__",
  "mockups", "blog", "screenshots",
]);
// Names of images that are not square app icons.
const BRAND_ICON_EXCLUDED_NAME_RE =
  /wordmark|horizontal|banner|splash|screenshot|preview|social|og-image|foreground|background|tray|maskable|site-name|board/i;
// Name tokens too generic to tie a file to the project ("feishin-app" must not favour every "app_icon").
const GENERIC_NAME_TOKENS = new Set(["app", "apps", "cli", "web", "api", "lib", "core", "plugin", "plugins", "the"]);

export const PROJECT_ICON_SOURCE_FILES = [
  "index.html",
  "public/index.html",
  "app/routes/__root.tsx",
  "src/routes/__root.tsx",
  "app/root.tsx",
  "src/root.tsx",
  "src/index.html",
] as const;

const ICON_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".icns": "image/icns",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

// A quote opens a value only right after `=`; the lookahead+backreference keeps it atomic so
// backtracking cannot re-read the value as plain text.
// A comment (to `-->`, `--!>` or the end) hides the links inside it, as in a browser.
const HTML_LINK_RE =
  /<!--(?:-?>|[\s\S]*?--!?>|[\s\S]*)|<link\b(?:[^<>=]|=(?=([\t\n\f\r ]*(?:"[^"]*"|'[^']*')|))\1)*>/gi;
// `rel` is an unordered, whitespace-separated token list; any `icon` token marks an icon link.
const ICON_REL_VALUE = String.raw`(?:"(?:[^"]*[\t\n\f\r ])?icon(?=[\t\n\f\r "])|'(?:[^']*[\t\n\f\r ])?icon(?=[\t\n\f\r ']))`;
// HTML attribute syntax: a name, then an optional double-quoted, single-quoted, or unquoted value.
const HTML_ATTRIBUTE_RE = /([^\t\n\f\r "'<>/=]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]+)))?/g;
const ICON_REL_RE = new RegExp(String.raw`(?:^|[\s,{]|\*\/)(?:"rel"|'rel'|rel)\s*:\s*${ICON_REL_VALUE}`, "i");
const ICON_HREF_RE = /(?:^|[\s,{]|\*\/)(?:"href"|'href'|href)\s*:\s*(["'])((?:\\[^?#]|(?!\1)[^\\?#])+)/i;
// https://html.spec.whatwg.org/multipage/parsing.html#numeric-character-reference-end-state
const HTML_C1_REPLACEMENTS: Readonly<Partial<Record<number, number>>> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

type IconProbe<T> = (item: T) => Promise<string | null>;

interface IHtmlAttribute {
  value: string;
  quoted: boolean;
}

interface IIconCacheEntry {
  promise: Promise<string | null>;
  expiresAt: number;
}

interface IPngSize {
  width: number;
  height: number;
}

interface IBrandIconCandidate {
  relativePath: string;
  score: number;
  /** Distance of a PNG's size from 256px; breaks ties between size variants. */
  sizeDistance: number;
}

export interface IServableProjectIcon {
  /** Absolute path of the icon file. */
  filePath: string;
  contentType: string;
  /** Changes whenever the file changes; used to bust browser caches. */
  version: string;
}

export function decodeHtmlAttribute(value: string, html: boolean): string {
  return value.replace(
    /&(?:([a-z][a-z\d]*)([;=]?)|#(?:(\d+)|x([a-f\d]+));?)/gi,
    (reference, name?: string, terminator?: string, decimal?: string, hex?: string) => {
      if (name !== undefined) {
        // HTML attributes, unlike JSX, decode legacy names without `;` unless `=` or an alphanumeric follows.
        const decoded =
          terminator === ";"
            ? Object.hasOwn(characterEntities, name)
            : terminator === "" && html && characterEntitiesLegacy.includes(name);
        return decoded ? characterEntities[name]! : reference;
      }
      const codePoint = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
      if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
        return "�";
      }
      return String.fromCodePoint(HTML_C1_REPLACEMENTS[codePoint] ?? codePoint);
    },
  );
}

export function* extractIconHrefs(source: string, html: boolean): Generator<string> {
  for (const [tag] of source.matchAll(HTML_LINK_RE)) {
    if (tag.startsWith("<!--")) continue;
    const attributes = new Map<string, IHtmlAttribute>();
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of tag.slice("<link".length).matchAll(HTML_ATTRIBUTE_RE)) {
      const key = name!.toLowerCase();
      if (attributes.has(key)) continue;
      const quotedValue = doubleQuoted ?? singleQuoted;
      attributes.set(key, { value: quotedValue ?? unquoted ?? "", quoted: quotedValue !== undefined });
    }
    const rawRel = attributes.get("rel")?.value;
    if (rawRel === undefined) continue;
    const rel = (html ? decodeHtmlAttribute(rawRel, true) : rawRel).toLowerCase().split(/[\t\n\f\r ]+/);
    if (!rel.includes("icon")) continue;
    const href = attributes.get("href");
    // An unquoted `{...}` is a JSX expression, not a path.
    if (!href || (!href.quoted && href.value.startsWith("{"))) continue;
    const iconPath = decodeHtmlAttribute(href.value, html).split(/[?#]/, 1)[0];
    if (iconPath) yield iconPath;
  }
  for (const run of source.split("}")) {
    if (!ICON_REL_RE.test(run)) continue;
    const [, quote, href] = run.match(ICON_HREF_RE) ?? [];
    if (href) {
      yield href.replace(/\\([\s\S])/g, (escape, character: string) => (character === quote ? character : escape));
    }
  }
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveIconHref(href: string, sourceFile: string): string[] {
  // `data:`, `https:` and `//host` icons name no project file, and a long data URL fails `stat`.
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href.trim())) return [];
  // Browsers strip surrounding whitespace from URL attributes; file paths keep theirs.
  const clean = safeDecodeURIComponent(href.trim().replace(/^\//, ""));
  // A decoded NUL fails `stat` instead of missing.
  if (clean.includes("\0")) return [];
  const candidates = [path.join("public", clean), clean];
  // A relative href in HTML resolves against that file's directory (e.g. Vite `root: "src"`).
  const htmlDir = sourceFile.endsWith(".html") ? path.dirname(sourceFile) : ".";
  if (htmlDir !== "." && !href.trim().startsWith("/")) {
    candidates.push(path.join(htmlDir, clean));
  }
  return candidates;
}

function isMissingFileError(error: unknown): boolean {
  // A path through a file (ENOTDIR) or a symlink loop (ELOOP) names no file either.
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP";
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relativePath = path.relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !path.isAbsolute(relativePath));
}

/** Returns the real path of `relativePath` when it is a regular file inside `projectRoot` (itself a real path). */
async function findFileWithinRoot(projectRoot: string, relativePath: string): Promise<string | null> {
  if (path.isAbsolute(relativePath)) return null;
  const lexicalPath = path.resolve(projectRoot, relativePath);
  if (!isWithinRoot(projectRoot, lexicalPath)) return null;

  try {
    // Resolve symlinks so a link cannot point the dashboard at files outside the project.
    const realPath = await realpath(lexicalPath);
    if (!isWithinRoot(projectRoot, realPath)) return null;
    return (await stat(realPath)).isFile() ? realPath : null;
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }
}

async function findExistingFile(projectRoot: string, relativeCandidates: readonly string[]): Promise<string | null> {
  for (const relativePath of relativeCandidates) {
    const found = await findFileWithinRoot(projectRoot, relativePath);
    if (found) return found;
  }
  return null;
}

async function readSourcePrefix(filePath: string): Promise<string> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(ICON_SOURCE_SCAN_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, ICON_SOURCE_SCAN_BYTES, 0);
    return new TextDecoder().decode(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

async function findIconFromSource(projectRoot: string, sourceFile: string): Promise<string | null> {
  const sourcePath = await findFileWithinRoot(projectRoot, sourceFile);
  if (!sourcePath) return null;

  let source: string;
  try {
    source = await readSourcePrefix(sourcePath);
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }

  const hrefs = Array.from(extractIconHrefs(source, sourceFile.endsWith(".html")));
  return findExistingFile(
    projectRoot,
    hrefs.flatMap((href) => resolveIconHref(href, sourceFile)),
  );
}

/**
 * Probes concurrently but takes results in list order, so a lower-ranked probe cannot win over a
 * higher-ranked hit. A failure surfaces only if no earlier probe found a file.
 */
async function firstInOrder<T>(items: readonly T[], probe: IconProbe<T>): Promise<string | null> {
  const probes = items.map((item) => probe(item));
  // Later probes may reject after an earlier hit returns; keep those rejections handled.
  probes.forEach((pending) => pending.catch(() => undefined));
  for (const pending of probes) {
    const found = await pending;
    if (found) return found;
  }
  return null;
}

async function readPngSize(filePath: string): Promise<IPngSize | null> {
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(24);
    const { bytesRead } = await handle.read(header, 0, 24, 0);
    // PNG signature, then the IHDR chunk with width and height as big-endian 32-bit integers.
    if (bytesRead < 24 || header.toString("latin1", 12, 16) !== "IHDR") return null;
    return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
}

function getProjectNameTokens(projectRoot: string): string[] {
  return path
    .basename(projectRoot)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !GENERIC_NAME_TOKENS.has(token));
}

async function scoreBrandIcon(
  projectRoot: string,
  relativePath: string,
  nameTokens: readonly string[],
): Promise<IBrandIconCandidate | null> {
  const extension = path.extname(relativePath).toLowerCase();
  const fileName = path.basename(relativePath, extension).toLowerCase();
  const directories = path.dirname(relativePath).toLowerCase().split(path.sep).filter((part) => part !== ".");
  if (BRAND_ICON_EXCLUDED_NAME_RE.test(fileName)) return null;

  let score: number;
  if (/app[-_]?icon/.test(fileName)) score = 45;
  else if (fileName.includes("favicon")) score = 40;
  else if (/icon|mark/.test(fileName)) score = 35;
  else if (directories.at(-1) === "icons") score = 30;
  else if (fileName.includes("logo")) score = 25;
  else return null;

  if (nameTokens.some((token) => fileName.includes(token))) score += 20;
  if (directories.some((part) => part === "brand" || part === "branding")) score += 15;
  if (directories.includes("public")) score += 10;
  if (directories.includes("assets")) score += 5;
  if (/(^|[-_])(light|dark|mono)([-_]|$)/.test(fileName)) score -= 5;
  score -= 5 * Math.max(directories.length - 1, 0);

  let sizeDistance = 0;
  if (extension === ".svg") {
    // Vector icons scale cleanly, so they beat any PNG export of the same icon.
    score += 20;
  } else if (extension === ".png") {
    const size = await readPngSize(path.join(projectRoot, relativePath));
    // App icons are square; anything else is a banner, screenshot or wordmark.
    if (!size || size.width !== size.height) return null;
    score += 5;
    if (size.width >= 128 && size.width <= 512) score += 10;
    else if (size.width >= 64 && size.width < 1024) score += 5;
    else if (size.width < 64) score -= 10;
    sizeDistance = Math.abs(size.width - 256);
  } else if (extension === ".webp") {
    score += 5;
  }

  return { relativePath, score, sizeDistance };
}

/**
 * Dashboard extension to T3 Code's lookup: walks the repo (depth 5, skipping build output, dependencies and
 * sub-projects) for icon-like images and returns the best-scoring one, or null when none scores high enough.
 * Symlinks are not followed.
 */
async function findBrandIcon(projectRoot: string): Promise<string | null> {
  const nameTokens = getProjectNameTokens(projectRoot);
  const candidatePaths: string[] = [];
  let visitedEntries = 0;

  async function walk(relativeDirectory: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(path.join(projectRoot, relativeDirectory), { withFileTypes: true });
    } catch (error) {
      if (isMissingFileError(error) || (error as NodeJS.ErrnoException).code === "EACCES") return;
      throw error;
    }
    for (const entry of entries) {
      if (++visitedEntries > BRAND_SCAN_MAX_ENTRIES) return;
      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) {
        if (depth < BRAND_SCAN_MAX_DEPTH && !BRAND_SCAN_SKIP_DIRS.has(entry.name)) {
          await walk(relativePath, depth + 1);
        }
      } else if (entry.isFile() && BRAND_ICON_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        candidatePaths.push(relativePath);
      }
    }
  }

  await walk(".", 1);

  const scored = (
    await Promise.all(candidatePaths.map((relativePath) => scoreBrandIcon(projectRoot, relativePath, nameTokens)))
  ).filter((candidate): candidate is IBrandIconCandidate => candidate !== null && candidate.score >= BRAND_ICON_MIN_SCORE);
  scored.sort(
    (left, right) =>
      right.score - left.score ||
      left.sizeDistance - right.sizeDistance ||
      left.relativePath.localeCompare(right.relativePath),
  );

  return findExistingFile(
    projectRoot,
    scored.map((candidate) => candidate.relativePath),
  );
}

/** Resolves a project's icon without the cache. Returns an absolute real path, or null when there is none. */
export async function resolveProjectIconUncached(projectPath: string): Promise<string | null> {
  let projectRoot: string;
  try {
    projectRoot = await realpath(projectPath);
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }

  const wellKnown = await firstInOrder(PROJECT_ICON_CANDIDATES, (candidate) => findFileWithinRoot(projectRoot, candidate));
  if (wellKnown) return wellKnown;

  const sourceDeclared = await firstInOrder(PROJECT_ICON_SOURCE_FILES, (sourceFile) =>
    findIconFromSource(projectRoot, sourceFile),
  );
  if (sourceDeclared) return sourceDeclared;

  const flutterDefault = await findExistingFile(projectRoot, FALLBACK_ICON_CANDIDATES);
  if (flutterDefault) return flutterDefault;

  return findBrandIcon(projectRoot);
}

const iconCache = new Map<string, IIconCacheEntry>();

function cacheIconLookup(projectPath: string): Promise<string | null> {
  const entry: IIconCacheEntry = { promise: resolveProjectIconUncached(projectPath), expiresAt: Number.POSITIVE_INFINITY };
  iconCache.delete(projectPath);
  iconCache.set(projectPath, entry);
  if (iconCache.size > ICON_CACHE_CAPACITY) {
    // Maps keep insertion order, so the first key is the oldest lookup.
    const oldestKey = iconCache.keys().next().value;
    if (oldestKey !== undefined) iconCache.delete(oldestKey);
  }

  entry.promise.then(
    (iconPath) => {
      entry.expiresAt = Date.now() + (iconPath === null ? ICON_NEGATIVE_CACHE_TTL_MS : ICON_POSITIVE_CACHE_TTL_MS);
    },
    () => {
      // Failures are not cached; the next request retries.
      if (iconCache.get(projectPath) === entry) iconCache.delete(projectPath);
    },
  );
  return entry.promise;
}

/**
 * Cached icon lookup: hits are kept for 10 minutes and misses for 1 minute. A cached hit is checked
 * again on every call and looked up afresh if the file has gone.
 */
export async function resolveProjectIcon(projectPath: string): Promise<string | null> {
  const cached = iconCache.get(projectPath);
  const iconPath = await (cached && cached.expiresAt > Date.now() ? cached.promise : cacheIconLookup(projectPath));
  if (iconPath === null) return null;

  try {
    if ((await stat(iconPath)).isFile()) return iconPath;
  } catch (error) {
    if (!isMissingFileError(error)) throw error;
  }
  return cacheIconLookup(projectPath);
}

/** Forgets the cached icon lookups, e.g. in tests or after projects are reconfigured. */
export function clearProjectIconCache(): void {
  iconCache.clear();
}

export function getProjectIconContentType(filePath: string): string | null {
  return ICON_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? null;
}

/**
 * The project's icon as the dashboard serves it: only image file types, and only files up to 1 MiB.
 * Returns null when the project has no icon that can be served.
 */
export async function getServableProjectIcon(projectPath: string): Promise<IServableProjectIcon | null> {
  const filePath = await resolveProjectIcon(projectPath);
  if (!filePath) return null;

  const contentType = getProjectIconContentType(filePath);
  if (!contentType) return null;

  const fileStats = await stat(filePath);
  if (fileStats.size > MAX_SERVED_ICON_BYTES) return null;

  return {
    filePath,
    contentType,
    version: `${Math.trunc(fileStats.mtimeMs).toString(36)}-${fileStats.size.toString(36)}`,
  };
}
