import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";

import {
  clearProjectIconCache,
  decodeHtmlAttribute,
  extractIconHrefs,
  getProjectIconContentType,
  getServableProjectIcon,
  resolveProjectIcon,
  resolveProjectIconUncached,
} from "../projectIcons";

const tempPaths: string[] = [];

afterEach(() => {
  clearProjectIconCache();
  for (const tempPath of tempPaths.splice(0, tempPaths.length)) {
    rmSync(tempPath, { recursive: true, force: true });
  }
});

function createTempRoot(): string {
  const tempDir = join(process.cwd(), ".tmp");
  mkdirSync(tempDir, { recursive: true });

  const rootPath = realpathSync(mkdtempSync(join(tempDir, "beads-dashboard-icons-")));
  tempPaths.push(rootPath);
  return rootPath;
}

function writeProjectFile(projectPath: string, relativePath: string, content = "icon"): string {
  const filePath = join(projectPath, relativePath);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
  return filePath;
}

describe("resolveProjectIconUncached", () => {
  it("returns null when the project has no icon or does not exist", async () => {
    const projectPath = createTempRoot();
    writeProjectFile(projectPath, "README.md", "# no icon");

    expect(await resolveProjectIconUncached(projectPath)).toBeNull();
    expect(await resolveProjectIconUncached(join(projectPath, "missing"))).toBeNull();
  });

  it("prefers the highest-ranked well-known path", async () => {
    const projectPath = createTempRoot();
    writeProjectFile(projectPath, "assets/icon.svg");
    const favicon = writeProjectFile(projectPath, "public/favicon.svg");

    expect(await resolveProjectIconUncached(projectPath)).toBe(favicon);
  });

  it("ranks well-known paths above source-declared icons, and source-declared icons above web/favicon.png", async () => {
    const projectPath = createTempRoot();
    writeProjectFile(projectPath, "web/favicon.png");
    writeProjectFile(projectPath, "index.html", '<link rel="icon" href="/brand/mark.svg">');
    const declared = writeProjectFile(projectPath, "brand/mark.svg");

    expect(await resolveProjectIconUncached(projectPath)).toBe(declared);

    const wellKnown = writeProjectFile(projectPath, "assets/logo.png");
    expect(await resolveProjectIconUncached(projectPath)).toBe(wellKnown);
  });

  it("falls back to Flutter's web/favicon.png", async () => {
    const projectPath = createTempRoot();
    const flutterIcon = writeProjectFile(projectPath, "web/favicon.png");

    expect(await resolveProjectIconUncached(projectPath)).toBe(flutterIcon);
  });

  it("resolves declared hrefs against public/, the project root, and the HTML file's directory", async () => {
    const publicProject = createTempRoot();
    writeProjectFile(publicProject, "index.html", '<link rel="shortcut icon" href="/static/icon.png?v=2">');
    const publicIcon = writeProjectFile(publicProject, "public/static/icon.png");
    expect(await resolveProjectIconUncached(publicProject)).toBe(publicIcon);

    const viteRootProject = createTempRoot();
    writeProjectFile(viteRootProject, "src/index.html", '<link rel="icon" href="images/mark.svg">');
    const viteIcon = writeProjectFile(viteRootProject, "src/images/mark.svg");
    expect(await resolveProjectIconUncached(viteRootProject)).toBe(viteIcon);
  });

  it("reads icons declared in JSX route files", async () => {
    const projectPath = createTempRoot();
    writeProjectFile(
      projectPath,
      "src/routes/__root.tsx",
      'export const head = () => ({ links: [{ rel: "stylesheet", href: "/app.css" }, { rel: "icon", href: "/mark.svg" }] });',
    );
    writeProjectFile(projectPath, "public/app.css", "body {}");
    const icon = writeProjectFile(projectPath, "public/mark.svg");

    expect(await resolveProjectIconUncached(projectPath)).toBe(icon);
  });

  it("ignores links inside comments, remote and data URLs", async () => {
    const projectPath = createTempRoot();
    writeProjectFile(
      projectPath,
      "index.html",
      [
        '<!-- <link rel="icon" href="/commented.svg"> -->',
        '<link rel="icon" href="https://example.com/remote.svg">',
        '<link rel="icon" href="data:image/svg+xml,<svg/>">',
      ].join("\n"),
    );
    writeProjectFile(projectPath, "commented.svg");

    expect(await resolveProjectIconUncached(projectPath)).toBeNull();
  });

  it("never resolves to a file outside the project, by path or by symlink", async () => {
    const rootPath = createTempRoot();
    const projectPath = join(rootPath, "project");
    mkdirSync(projectPath);
    writeProjectFile(rootPath, "outside.svg");
    writeProjectFile(projectPath, "index.html", '<link rel="icon" href="../outside.svg">');
    mkdirSync(join(projectPath, "assets"));
    symlinkSync(join(rootPath, "outside.svg"), join(projectPath, "assets/icon.svg"));

    expect(await resolveProjectIconUncached(projectPath)).toBeNull();
  });

  it("follows symlinks that stay inside the project", async () => {
    const projectPath = createTempRoot();
    const target = writeProjectFile(projectPath, "brand/icon.svg");
    symlinkSync(target, join(projectPath, "favicon.svg"));

    expect(await resolveProjectIconUncached(projectPath)).toBe(target);
  });
});

describe("resolveProjectIcon", () => {
  it("looks the icon up again when the cached file disappears", async () => {
    const projectPath = createTempRoot();
    const favicon = writeProjectFile(projectPath, "favicon.svg");
    const fallback = writeProjectFile(projectPath, "assets/icon.svg");

    expect(await resolveProjectIcon(projectPath)).toBe(favicon);
    unlinkSync(favicon);
    expect(await resolveProjectIcon(projectPath)).toBe(fallback);
  });
});

describe("getServableProjectIcon", () => {
  it("returns the content type and a version that changes with the file", async () => {
    const projectPath = createTempRoot();
    const favicon = writeProjectFile(projectPath, "favicon.svg", "<svg/>");

    const first = await getServableProjectIcon(projectPath);
    expect(first).toMatchObject({ filePath: favicon, contentType: "image/svg+xml" });

    writeFileSync(favicon, "<svg>changed</svg>");
    clearProjectIconCache();
    const second = await getServableProjectIcon(projectPath);
    expect(second?.version).not.toBe(first?.version);
  });

  it("does not serve non-image files or oversized icons", async () => {
    const textProject = createTempRoot();
    writeProjectFile(textProject, "index.html", '<link rel="icon" href="/notes.txt">');
    writeProjectFile(textProject, "notes.txt");
    expect(await getServableProjectIcon(textProject)).toBeNull();

    const largeProject = createTempRoot();
    writeProjectFile(largeProject, "favicon.png", "x".repeat(1024 * 1024 + 1));
    expect(await getServableProjectIcon(largeProject)).toBeNull();
  });
});

describe("icon href parsing", () => {
  it("decodes HTML attribute references like a browser", () => {
    expect(decodeHtmlAttribute("a&amp;b&#47;c&#x2F;d", true)).toBe("a&b/c/d");
    expect(decodeHtmlAttribute("&amp", true)).toBe("&");
    expect(decodeHtmlAttribute("&amp", false)).toBe("&amp");
    expect(decodeHtmlAttribute("&#0;", true)).toBe("�");
  });

  it("extracts icon links by rel token, skipping JSX expressions", () => {
    const html = [
      '<link rel="stylesheet" href="/a.css">',
      "<link REL='apple-touch-icon' href='/touch.png'>",
      "<link rel=icon href=/plain.ico>",
      "<link rel=\"icon\" href={iconUrl}>",
    ].join("\n");
    expect(Array.from(extractIconHrefs(html, true))).toEqual(["/plain.ico"]);
    expect(Array.from(extractIconHrefs('<link rel="alternate icon" href="/b.svg">', true))).toEqual(["/b.svg"]);
  });

  it("maps icon file extensions to content types", () => {
    expect(getProjectIconContentType("/x/favicon.ICO")).toBe("image/x-icon");
    expect(getProjectIconContentType("/x/icon.png")).toBe("image/png");
    expect(getProjectIconContentType("/x/notes.txt")).toBeNull();
  });
});
