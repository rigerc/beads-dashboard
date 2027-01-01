import fs from "node:fs";
import path from "node:path";

import {
  clearProjectScanCache,
  getProjectStats,
  scanProjectDirectoryCached,
  type IProject,
  type IProjectStatsOptions,
} from "./db";
import { ensureEventsJournalEnabled } from "./eventsJournal";

export const PROJECT_SETTINGS_FILE_NAME = ".projects.json";

interface IProjectSettingsEntry {
  path: string;
}

interface IProjectSettingsFile {
  projects: IProjectSettingsEntry[];
}

export interface IConfiguredProjectSetting {
  path: string;
  resolvedPath: string;
  name: string | null;
  issueCount?: number;
  isValid: boolean;
  error: string | null;
}

export interface IProjectSettings {
  exists: boolean;
  projects: IConfiguredProjectSetting[];
}

interface IProjectSettingsState {
  exists: boolean;
  entries: IProjectSettingsEntry[];
}

interface IResolvedProjectCandidate {
  path: string;
  resolvedPath: string;
  project: IProject | null;
  error: string | null;
}

interface IProjectSettingsSummary {
  exists: boolean;
  projects: IConfiguredProjectSetting[];
  configuredProjects: IProject[];
}

function isProjectSettingsEntry(value: unknown): value is IProjectSettingsEntry {
  return typeof value === "object" && value !== null && "path" in value && typeof value.path === "string";
}

function isProjectSettingsFile(value: unknown): value is IProjectSettingsFile {
  return (
    typeof value === "object" &&
    value !== null &&
    "projects" in value &&
    Array.isArray(value.projects) &&
    value.projects.every(isProjectSettingsEntry)
  );
}

function sanitizeProjectPath(projectPath: string): string {
  const trimmedProjectPath = projectPath.trim();
  if (trimmedProjectPath.length === 0) {
    throw new Error("Project path is required.");
  }

  return trimmedProjectPath;
}

function resolveConfiguredPath(settingsFilePath: string, configuredPath: string): string {
  if (path.isAbsolute(configuredPath)) {
    return path.normalize(configuredPath);
  }

  return path.resolve(path.dirname(settingsFilePath), configuredPath);
}

function readProjectSettingsState(settingsFilePath: string): IProjectSettingsState {
  if (!fs.existsSync(settingsFilePath)) {
    return { exists: false, entries: [] };
  }

  const content = fs.readFileSync(settingsFilePath, "utf8");
  const parsedContent: unknown = JSON.parse(content);

  if (!isProjectSettingsFile(parsedContent)) {
    throw new Error('Invalid .projects.json format. Expected {"projects":[{"path":"..."}]}');
  }

  return {
    exists: true,
    entries: parsedContent.projects.map((entry) => ({ path: sanitizeProjectPath(entry.path) })),
  };
}

function writeProjectSettingsState(settingsFilePath: string, entries: IProjectSettingsEntry[]): void {
  const nextSettings: IProjectSettingsFile = {
    projects: entries.map((entry) => ({ path: entry.path })),
  };

  fs.writeFileSync(settingsFilePath, `${JSON.stringify(nextSettings, null, 2)}\n`);
}

async function summarizeProjectSettings(
  settingsFilePath: string,
  statsOptions: IProjectStatsOptions = {},
): Promise<IProjectSettingsSummary> {
  const settingsState = readProjectSettingsState(settingsFilePath);
  const candidates: IResolvedProjectCandidate[] = await Promise.all(
    settingsState.entries.map(async (entry) => {
      const resolvedPath = resolveConfiguredPath(settingsFilePath, entry.path);
      const project = await scanProjectDirectoryCached(resolvedPath);

      return {
        path: entry.path,
        resolvedPath,
        project,
        error: project ? null : "No Beads project found by bd at the configured path.",
      };
    }),
  );

  const candidateIndexesByName = new Map<string, number[]>();
  for (const [index, candidate] of candidates.entries()) {
    if (!candidate.project) {
      continue;
    }

    const existingIndexes = candidateIndexesByName.get(candidate.project.name) ?? [];
    candidateIndexesByName.set(candidate.project.name, [...existingIndexes, index]);
  }

  for (const [projectName, candidateIndexes] of candidateIndexesByName) {
    if (candidateIndexes.length < 2) {
      continue;
    }

    for (const candidateIndex of candidateIndexes) {
      candidates[candidateIndex] = {
        ...candidates[candidateIndex],
        error: `Configured project name collides with another entry: ${projectName}`,
      };
    }
  }

  const statsByIndex = new Map<number, IProject>();
  const loadErrorByIndex = new Map<number, string>();
  await Promise.all(
    candidates.map(async (candidate, index) => {
      if (!candidate.project || candidate.error !== null) {
        return;
      }

      try {
        const [projectWithStats] = await getProjectStats([candidate.project], statsOptions);
        if (projectWithStats) {
          statsByIndex.set(index, projectWithStats);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        loadErrorByIndex.set(index, `Failed to load Beads project: ${message}`);
      }
    }),
  );

  const configuredProjects = candidates.flatMap((candidate, index) => {
    const projectWithStats = statsByIndex.get(index);
    return candidate.error === null && projectWithStats ? [projectWithStats] : [];
  });

  return {
    exists: settingsState.exists,
    configuredProjects,
    projects: candidates.map((candidate, index) => {
      const projectWithStats = statsByIndex.get(index);
      const loadError = loadErrorByIndex.get(index) ?? null;
      const error = candidate.error ?? loadError;
      return {
        path: candidate.path,
        resolvedPath: candidate.resolvedPath,
        name: candidate.project?.name ?? null,
        issueCount: projectWithStats?.issueCount,
        isValid: candidate.project !== null && error === null,
        error,
      };
    }),
  };
}

function ensureUniqueConfiguredPath(
  settingsFilePath: string,
  entries: ProjectSettingsEntry[],
  nextPath: string,
  ignorePath?: string,
): void {
  const nextResolvedPath = resolveConfiguredPath(settingsFilePath, nextPath);

  for (const entry of entries) {
    if (ignorePath !== undefined && entry.path === ignorePath) {
      continue;
    }

    if (resolveConfiguredPath(settingsFilePath, entry.path) === nextResolvedPath) {
      throw new Error("Project path is already configured.");
    }
  }
}

/** Whether the settings file exists; cheap (no bd calls), but still rejects an invalid file. */
export function projectSettingsFileExists(settingsFilePath: string): boolean {
  return readProjectSettingsState(settingsFilePath).exists;
}

export async function readProjectSettings(settingsFilePath: string): Promise<IProjectSettings> {
  // The settings dialog shows open-issue counts only, so skip the last-updated lookup.
  const summary = await summarizeProjectSettings(settingsFilePath, { includeLastUpdatedAt: false });
  return {
    exists: summary.exists,
    projects: summary.projects,
  };
}

export async function getConfiguredProjects(settingsFilePath: string): Promise<IProject[]> {
  return (await summarizeProjectSettings(settingsFilePath)).configuredProjects;
}

export async function addProjectSetting(settingsFilePath: string, projectPath: string): Promise<IProjectSettings> {
  const settingsState = readProjectSettingsState(settingsFilePath);
  const sanitizedProjectPath = sanitizeProjectPath(projectPath);

  ensureUniqueConfiguredPath(settingsFilePath, settingsState.entries, sanitizedProjectPath);
  writeProjectSettingsState(settingsFilePath, [...settingsState.entries, { path: sanitizedProjectPath }]);
  clearProjectScanCache();

  const settings = await readProjectSettings(settingsFilePath);
  const addedResolvedPath = resolveConfiguredPath(settingsFilePath, sanitizedProjectPath);
  const addedSetting = settings.projects.find((project) => project.resolvedPath === addedResolvedPath);
  if (addedSetting?.isValid) {
    await ensureEventsJournalEnabled(addedSetting.resolvedPath);
  }

  return settings;
}

export async function updateProjectSetting(
  settingsFilePath: string,
  currentPath: string,
  nextPath: string,
): Promise<IProjectSettings> {
  const settingsState = readProjectSettingsState(settingsFilePath);
  const sanitizedCurrentPath = sanitizeProjectPath(currentPath);
  const sanitizedNextPath = sanitizeProjectPath(nextPath);
  const nextEntries = settingsState.entries.map((entry) => ({ path: entry.path }));
  const entryIndex = nextEntries.findIndex((entry) => entry.path === sanitizedCurrentPath);

  if (entryIndex === -1) {
    throw new Error("Configured project was not found.");
  }

  ensureUniqueConfiguredPath(settingsFilePath, nextEntries, sanitizedNextPath, sanitizedCurrentPath);
  nextEntries[entryIndex] = { path: sanitizedNextPath };
  writeProjectSettingsState(settingsFilePath, nextEntries);
  clearProjectScanCache();

  const settings = await readProjectSettings(settingsFilePath);
  const nextResolvedPath = resolveConfiguredPath(settingsFilePath, sanitizedNextPath);
  const updatedSetting = settings.projects.find((project) => project.resolvedPath === nextResolvedPath);
  if (updatedSetting?.isValid) {
    await ensureEventsJournalEnabled(updatedSetting.resolvedPath);
  }

  return settings;
}

export async function removeProjectSetting(settingsFilePath: string, projectPath: string): Promise<IProjectSettings> {
  const settingsState = readProjectSettingsState(settingsFilePath);
  const sanitizedProjectPath = sanitizeProjectPath(projectPath);
  const nextEntries = settingsState.entries.filter((entry) => entry.path !== sanitizedProjectPath);

  if (nextEntries.length === settingsState.entries.length) {
    throw new Error("Configured project was not found.");
  }

  writeProjectSettingsState(settingsFilePath, nextEntries);
  clearProjectScanCache();
  return readProjectSettings(settingsFilePath);
}
