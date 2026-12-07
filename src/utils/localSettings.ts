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
 * Prefer the machine-local invoices root. Fall back to the legacy DB path for display
 * only — Electron will not trust FS IPC until the root is set via the folder dialog.
 */
export async function getEffectiveRootFolderPath(dbPath?: string | null): Promise<string | null> {
  const localPath = await getLocalRootFolderPath();
  return localPath || dbPath || null;
}
