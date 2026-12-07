function hasElectronFsApi(): boolean {
  const electronAPI = (window as any).electronAPI;
  return !!(electronAPI?.setLocalSetting || electronAPI?.savePDF);
}

export async function getLocalRootFolderPath(): Promise<string | null> {
  const electronAPI = (window as any).electronAPI;
  if (!electronAPI?.getLocalSetting) return null;

  try {
    const result = await electronAPI.getLocalSetting('root_folder_path');
    if (result?.success && result.value) return result.value;
  } catch {}

  return null;
}

export async function setLocalRootFolderPath(path: string): Promise<boolean> {
  const electronAPI = (window as any).electronAPI;
  // Outside Electron there is no local jail to update; treat as a no-op success so
  // browser/Netlify settings saves are not blocked by a missing desktop API.
  if (!electronAPI?.setLocalSetting) return true;

  try {
    const result = await electronAPI.setLocalSetting('root_folder_path', path);
    return !!result?.success;
  } catch {
    return false;
  }
}

/**
 * Operational invoices root for FS work.
 * In Electron only the dialog-confirmed local root is trusted — never the legacy DB path.
 * Outside Electron the DB path remains available for display-only/non-FS flows.
 */
export async function getEffectiveRootFolderPath(dbPath?: string | null): Promise<string | null> {
  const localPath = await getLocalRootFolderPath();
  if (localPath) return localPath;
  if (hasElectronFsApi()) return null;
  return dbPath || null;
}

/** Overlay settings with the trusted local root; clear DB fallback in Electron when unset. */
export function withTrustedRootFolder<T extends { root_folder_path?: string | null }>(
  settings: T | null | undefined,
  localPath: string | null
): T | null {
  if (!settings) return null;
  if (hasElectronFsApi()) {
    return { ...settings, root_folder_path: localPath };
  }
  if (localPath) {
    return { ...settings, root_folder_path: localPath };
  }
  return settings;
}
