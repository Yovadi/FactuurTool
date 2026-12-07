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
    // Mirror main-process rule: only current root or a dialog-authorized path.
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
};

(globalThis as any).window = { electronAPI: api };

async function main() {
  const {
    getLocalRootFolderPath,
    setLocalRootFolderPath,
    getEffectiveRootFolderPath,
  } = await import('./localSettings.ts');

  assert.equal(await getLocalRootFolderPath(), null);

  // DB fallback is display-only; it must not silently pin the jail.
  const effective = await getEffectiveRootFolderPath('C:\\HAL5\\Facturen');
  assert.equal(effective, 'C:\\HAL5\\Facturen');
  assert.equal(await getLocalRootFolderPath(), null);

  assert.equal(await setLocalRootFolderPath('C:\\HAL5\\Facturen'), false);

  allowDialogPath = 'C:\\HAL5\\Facturen';
  assert.equal(await setLocalRootFolderPath('C:\\HAL5\\Facturen'), true);
  assert.equal(await getLocalRootFolderPath(), 'C:\\HAL5\\Facturen');

  assert.equal(await setLocalRootFolderPath('D:\\Evil'), false);
  assert.equal(await getLocalRootFolderPath(), 'C:\\HAL5\\Facturen');
  assert.equal(await setLocalRootFolderPath('C:\\HAL5\\Facturen'), true);

  // Outside Electron, missing API must not block settings saves.
  (globalThis as any).window = {};
  assert.equal(await setLocalRootFolderPath('C:\\Anywhere'), true);

  console.log('localSettings.test.ts: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
