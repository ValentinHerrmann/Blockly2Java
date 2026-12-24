// Checks where GitService keeps the git password and how old configs migrate.
import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import git from 'isomorphic-git';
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

describe('GitService.parseGitUrl', () => {
  it('never leaves credentials in the URL', () => {
    assert.deepStrictEqual(GitService.parseGitUrl('https://user:100%x@git.example/r.git'),
      { url: 'https://git.example/r.git', username: 'user', password: '100%x' });
    assert.deepStrictEqual(GitService.parseGitUrl('https://user:p%40ss@git.example/r.git'),
      { url: 'https://git.example/r.git', username: 'user', password: 'p@ss' });
  });

  it('treats a token in the username position as password', () => {
    for (const token of [`ghp_${'a1'.repeat(18)}`, `github_pat_${'a1'.repeat(20)}`, `glpat-${'a1'.repeat(10)}`]) {
      for (const suffix of ['', ':x-oauth-basic']) {
        assert.deepStrictEqual(GitService.parseGitUrl(`https://${token}${suffix}@git.example/r.git`),
          { url: 'https://git.example/r.git', username: 'oauth2', password: token });
      }
    }
    assert.strictEqual(GitService.parseGitUrl('https://ghp_user@git.example/r.git').username, 'ghp_user');
  });
});

describe('GitService.pull', () => {
  it('is undone when a pulled file name is rejected', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b2j-'));
    const author = { name: 'a', email: 'a@example' };
    const commit = async (name) => {
      fs.writeFileSync(path.join(dir, name), 'x');
      await git.add({ fs, dir, filepath: name });
      return git.commit({ fs, dir, message: name, author });
    };
    mock.method(git, 'pull', () => commit('<img src=x>.md'));
    const { _fs, REPO_DIR, CORS_PROXY } = GitService;
    Object.assign(GitService, { _fs: fs, REPO_DIR: dir, CORS_PROXY: '/proxy' });
    try {
      await git.init({ fs, dir });
      const before = await commit('ok.md');
      GitService._storeConfig(URL_, 'user', 's3cret');
      await assert.rejects(GitService.pull(), /unzulässiger Dateiname/);
      assert.strictEqual(await git.resolveRef({ fs, dir, ref: 'HEAD' }), before);
      assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['.git', 'ok.md']);
    } finally {
      mock.restoreAll();
      Object.assign(GitService, { _fs, REPO_DIR, CORS_PROXY });
      fs.rmSync(dir, { recursive: true });
    }
  });
});
