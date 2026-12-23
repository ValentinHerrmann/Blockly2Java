import { describe, it } from 'node:test';
import assert from 'node:assert';
import { assertSafeFileNames } from '../src/utils/fileNames.js';

describe('assertSafeFileNames', () => {
  it('accepts ordinary names', () => {
    assert.doesNotThrow(() => assertSafeFileNames([
      'Main.java', 'src/Main.json', 'Übung 1 (Lösung) & "Tipps".md', "Anna's $Test_2.java",
    ]));
  });

  it('rejects markup and control characters', () => {
    for (const name of ['<img src=x onerror=alert(1)>.java', 'a>b.md', 'a\nb.java']) {
      assert.throws(() => assertSafeFileNames(['Main.java', name]), /unzulässiger Dateiname/);
    }
  });
});
