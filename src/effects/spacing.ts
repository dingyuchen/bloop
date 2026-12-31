// SkParagraph adds tracking to every glyph advance, including the last.
export function fitSpacing(spacing: number, measured: number, drawn: number, glyphs: number) {
  return glyphs > 0 && measured > 0 && drawn > 0
    ? spacing + (measured - drawn) / glyphs
    : spacing;
}
