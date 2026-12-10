/**
 * GTK label markup (Pango) is not renderable text; show the plain string.
 *
 * A tag is `<`, one or more characters that are not `>`, then `>`. An empty
 * `<>` is text. The scan reads the text once: the label comes from the opened
 * document, and the pattern this replaces (`/<[^>]+>/g`) read to the end of
 * the text again from every `<` that no `>` followed.
 */
export function plainText(text: string): string {
  let result = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<', from);
    if (open === -1) break;
    const close = text.indexOf('>', open + 1);
    // No `>` is left, so no later `<` opens a tag either.
    if (close === -1) break;
    if (close === open + 1) {
      result += text.slice(from, close);
      from = close;
      continue;
    }
    result += text.slice(from, open);
    from = close + 1;
  }
  return result + text.slice(from);
}
