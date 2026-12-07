import assert from 'node:assert/strict';

type SettingResult = { success: boolean; value?: string | null; error?: string };

const store: Record<string, string> = {};
let allowDialogPath: string | null = null;

const api = {
  getLocalSetting: async (key: string): Promise<SettingResult> => ({
    success: true,
    value: store[key] ?? null,
  }),
  setLocalSetting: async (key: string, value: string): Promise<SettingResult> => {
    if (key === 'root_folder_path') {
      if (!value) return { success: false, error: 'empty' };
      if (store.root_folder_path === value) return { success: true };
      if (allowDialogPath && allowDialogPath === value) {
        store.root_folder_path = value;
        allowDialogPath = null;
        return { success: true };
      }
      return { success: false, error: 'dialog required' };
    }
    store[key] = value;
    return { success: true };
  },
  savePDF: async () => ({ success: true }),
};

(globalThis as any).window = { electronAPI: api };

async function main() {
  const {
    getLocalRootFolderPath,
    setLocalRootFolderPath,
    getEffectiveRootFolderPath,
    withTrustedRootFolder,
  } = await import('./localSettings.ts');

  assert.equal(await getLocalRootFolderPath(), null);

  // In Electron, DB fallback must not become an operational FS root.
  assert.equal(await getEffectiveRootFolderPath('C:\\HAL5\\Facturen'), null);
  assert.equal(await getLocalRootFolderPath(), null);

  const cleared = withTrustedRootFolder({ root_folder_path: 'C:\\HAL5\\Facturen' }, null);
  assert.equal(cleared?.root_folder_path, null);

  allowDialogPath = 'C:\\HAL5\\Facturen';
  assert.equal(await setLocalRootFolderPath('C:\\HAL5\\Facturen'), true);
  assert.equal(await getEffectiveRootFolderPath('D:\\Other'), 'C:\\HAL5\\Facturen');

  const trusted = withTrustedRootFolder({ root_folder_path: 'D:\\Other' }, 'C:\\HAL5\\Facturen');
  assert.equal(trusted?.root_folder_path, 'C:\\HAL5\\Facturen');

  assert.equal(await setLocalRootFolderPath('D:\\Evil'), false);

  // Outside Electron, missing API must not block settings saves / display fallback.
  (globalThis as any).window = {};
  assert.equal(await setLocalRootFolderPath('C:\\Anywhere'), true);
  assert.equal(await getEffectiveRootFolderPath('C:\\Browser'), 'C:\\Browser');

  console.log('localSettings.test.ts: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
