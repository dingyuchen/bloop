import { BlendMode, Skia, TileMode } from '@shopify/react-native-skia';
import { PixelRatio } from 'react-native';

import type { FlightText } from '../capture/contracts';
import { fitSpacing } from './spacing';

export function texture(label: FlightText, sharpOnly: boolean) {
  const { rect, fontSize, fontWeight, lineHeight, letterSpacing, text } = label;
  const multiline = rect.height > lineHeight * 1.5;
  const pad = sharpOnly ? 4 : 26;
  const scale = PixelRatio.get();
  const width = Math.round(rect.width * scale) / scale + 2 * pad;
  const height = Math.round(rect.height * scale) / scale + 2 * pad;
  const surface = Skia.Surface.Make(Math.round(width * scale), Math.round(height * scale));
  if (!surface) throw new Error('Could not allocate glyph surface');
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('black'));
    canvas.scale(scale, scale);
    function layout(spacing: number) {
      const builder = Skia.ParagraphBuilder.Make({
        textStyle: {
          fontFamilies: ['.AppleSystemUIFont'],
          fontStyle: { weight: Number(fontWeight) },
          fontSize, letterSpacing: spacing, color: Skia.Color('white'),
          heightMultiplier: lineHeight / fontSize,
          halfLeading: true,
        },
      });
      const result = builder.addText(text).build();
      result.layout(multiline ? rect.width : Math.max(rect.width, 4096));
      return result;
    }

    let paragraph = layout(letterSpacing);
    let y = (rect.height - paragraph.getHeight()) / 2;
    if (!multiline && paragraph.getLineMetrics().length === 1) {
      // Skia 2.14's native TextStyle bridge ignores fontVariations (opsz).
      let glyphs = 0;
      let baseline = 0;
      paragraph.extendedVisit((_, run) => {
        if (!run) return;
        if (!glyphs) {
          // RN centers the natural font line inside the explicit line height.
          const { ascent, descent } = run.font.getMetrics();
          baseline = (lineHeight - ascent - descent) / 2;
        }
        glyphs += run.glyphs.length;
      });
      let spacing = letterSpacing;
      // Recheck after shaping in case tracking changed ligatures or kerning.
      for (let attempt = 0; glyphs && attempt < 2; attempt++) {
        const drawn = paragraph.getLongestLine();
        if (Math.abs(rect.width - drawn) < 0.1) break;
        spacing = fitSpacing(spacing, rect.width, drawn, glyphs);
        paragraph.dispose();
        paragraph = layout(spacing);
      }
      if (glyphs) y = Math.round(baseline * scale) / scale - paragraph.getLineMetrics()[0].baseline;
    }
    const passes = [['red', 0], ['lime', 1.6], ['blue', 6]] as const;
    for (const [color, sigma] of passes) {
      if (sharpOnly && sigma) break;
      const paint = Skia.Paint();
      const tint = Skia.ColorFilter.MakeBlend(Skia.Color(color), BlendMode.SrcIn);
      paint.setColorFilter(tint);
      paint.setBlendMode(BlendMode.Plus);
      const blur = sigma ? Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Decal) : null;
      if (blur) paint.setImageFilter(blur);
      canvas.saveLayer(paint);
      paragraph.paint(canvas, pad, pad + y);
      canvas.restore();
      blur?.dispose();
      paint.dispose();
      tint.dispose();
    }
    paragraph.dispose();
    // ParagraphBuilder has no native dispose(), although its type declares one.
    surface.flush();
    return { image: surface.makeImageSnapshot(), width, height };
  } finally {
    surface.dispose();
  }
}
