/**
 * Rejects file names from imported archives or cloned repositories that
 * contain markup or control characters. The embedded Online-IDE shows file
 * names as HTML in some places (e.g. the error list), so such a name could
 * run script code in this page.
 *
 * @param {Iterable<string>} names
 * @throws {Error} naming the first unsafe file name
 */
export function assertSafeFileNames(names) {
  for (const name of names) {
    if (/[<>\p{Cc}]/u.test(name)) {
      throw new Error(`Import abgebrochen – unzulässiger Dateiname: ${name}`);
    }
  }
}
