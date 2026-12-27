import { describe, it } from 'node:test';
import assert from 'node:assert';
import { assertSafeFileNames } from '../src/utils/fileNames.js';

describe('assertSafeFileNames', () => {
  it('accepts ordinary names', () => {
    assert.doesNotThrow(() => assertSafeFileNames([
      'Main.java', 'src/Main.json', 'Übung 1 (Lösung) & "Tipps".md', "Anna's $Test_2.java",
      'src/Box<T>.java', 'Map<K,V>.java', 'Map<K, V>.json',
    ]));
  });

  it('rejects markup and control characters', () => {
    for (const name of ['<img src=x onerror=alert(1)>.java', 'a>b.md', 'a\nb.java',
      '<<T>img src=x onerror=alert(1)>.java', '<script>alert(1)<!--.java', '<A href=x>.java', '<T onclick=x>.md']) {
      assert.throws(() => assertSafeFileNames(['Main.java', name]), /unzulässiger Dateiname/);
    }
  });
});
