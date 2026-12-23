// Checks where GitService keeps the git password and how old configs migrate.
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.sessionStorage = dom.window.sessionStorage;
Object.defineProperty(globalThis, 'localStorage', {
  value: dom.window.localStorage, configurable: true,
});

const { GitService } = await import('../src/utils/GitService.js');
const { default: LocalStorageManager } = await import('../src/utils/LocalStorageManager.js');

const URL_ = 'https://git.example/u/r.git';
const storageDump = () => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]);

describe('GitService config', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    GitService._password = null;
    LocalStorageManager._migrationDone = false;
  });

  it('never writes the password to browser storage', () => {
    GitService._storeConfig(URL_, 'user', 's3cret');
    assert.deepStrictEqual(GitService.getStoredConfig(), { url: URL_, username: 'user', password: 's3cret' });
    assert.ok(GitService.hasSessionCredentials());
    assert.ok(!storageDump().includes('s3cret'));
  });

  it('stays connected after a reload but asks for the password', () => {
    GitService._storeConfig(URL_, 'user', 's3cret');
    GitService._password = null; // what a reload does
    assert.ok(GitService.isConnected());
    assert.deepStrictEqual(GitService.getStoredConfig(), { url: URL_, username: 'user', password: '' });
    assert.ok(!GitService.hasSessionCredentials());
  });

  it('does not ask for a password for repositories connected without login', () => {
    GitService._storeConfig(URL_, '', '');
    GitService._password = null;
    assert.ok(GitService.hasSessionCredentials());
  });

  for (const [where, storage] of [['sessionStorage', () => sessionStorage], ['localStorage', () => localStorage]]) {
    it(`migrates an old config with password from ${where}`, () => {
      storage().setItem('b2j_git_config', JSON.stringify({ url: URL_, username: 'user', password: 's3cret' }));
      assert.ok(GitService.isConnected());
      assert.strictEqual(GitService.getStoredConfig().password, 's3cret');
      assert.ok(GitService.hasSessionCredentials());
      assert.ok(!storageDump().includes('s3cret'));
    });
  }

  it('asks for the password when only an old URL + username entry exists', () => {
    sessionStorage.setItem('b2j_git_persist', JSON.stringify({ url: URL_, username: 'user' }));
    assert.ok(GitService.isConnected());
    assert.ok(!GitService.hasSessionCredentials());
  });

  it('forgets everything on disconnect', () => {
    GitService._storeConfig(URL_, 'user', 's3cret');
    GitService.clearConfig();
    assert.ok(!GitService.isConnected());
    assert.ok(!GitService.hasSessionCredentials());
  });
});
