/**
 * Hand-written ambient types for `qrcode-terminal`, which ships no bundled
 * `.d.ts`. Only the `generate` surface the TOTP-setup script uses is declared;
 * extend here if a future caller needs more of the package's API.
 */
declare module 'qrcode-terminal' {
  function generate(
    text: string,
    opts?: { small?: boolean },
    callback?: (qr: string) => void,
  ): void
  export { generate }
  export default { generate }
}
