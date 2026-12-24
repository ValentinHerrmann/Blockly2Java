/**
 * Rejects file names from imported archives or cloned repositories that
 * contain markup or control characters. The embedded Online-IDE shows file
 * names as HTML in some places (e.g. the error list), so such a name could
 * run script code in this page.
 *
 * Type parameters such as in `Box<T>.java` or `Map<K,V>.java` stay allowed: a
 * tag with a one-letter name and no attributes is harmless, and existing
 * workspaces must remain importable.
 *
 * @param {Iterable<string>} names
 * @throws {Error} naming the first unsafe file name
 */
export function assertSafeFileNames(names) {
  for (const name of names) {
    if (/[<>\p{Cc}]/u.test(name.replace(/<[A-Z](, ?[A-Z])*>/g, ''))) {
      throw new Error(`Import abgebrochen – unzulässiger Dateiname: ${name}`);
    }
  }
}
