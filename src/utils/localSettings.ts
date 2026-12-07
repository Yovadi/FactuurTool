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
 * Prefer the machine-local invoices root. If missing, one-time bootstrap from the
 * legacy DB path so installs that only stored root_folder_path in company_settings
 * keep working with the FS IPC jail.
 */
export async function getEffectiveRootFolderPath(dbPath?: string | null): Promise<string | null> {
  const localPath = await getLocalRootFolderPath();
  if (localPath) return localPath;

  if (dbPath) {
    const bootstrapped = await setLocalRootFolderPath(dbPath);
    if (bootstrapped) return dbPath;
  }

  return dbPath || null;
}
