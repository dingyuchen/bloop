import type { TranscriptPhrase, FieldPatch, FieldId } from '../contracts';

const digits =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

export function normalizeWords(text: string) {
  return text
    .toLowerCase()
    .replace(/(\d)\s*\/\s*(?=\d)/g, '$1/')
    .replace(/(?<=[a-z])-(?=[a-z])/g, ' ')
    .replace(
      /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/g,
      (word) =>
        String(digits.includes(word) ? digits.indexOf(word) : (tens.indexOf(word) + 2) * 10),
    )
    .replace(/\b([2-9]0) ([1-9])\b/g, (_, a, b) => String(+a + +b))
    .replace(/\b(\d+) (hundred|thousand)\b/g, (_, a, b) =>
      String(+a * (b === 'hundred' ? 100 : 1000)),
    )
    .replace(/\b(\d+00) (?:and )?(\d{1,2})\b/g, (_, a, b) => String(+a + +b))
    .replace(/\b([12]) (\d{2})(?= bars?\b| and (?:finished|ended|surfaced)\b|$)/g, '$1$2')
    .replace(/\b(\d+) point (\d)\b/g, '$1.$2')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[^\p{L}\d\/:%°.'’-]+/gu, ' ')
    .trim()
    .replace(/[.]+$/, '');
}

export const units = {
  feet: 'feet|foot|ft',
  meters: 'meters?|metres?|m',
  pounds: 'pounds?|lbs?',
  kilograms: 'kilograms?|kgs?|kilos?',
  bar: 'bars?',
  psi: 'psi',
  celsius: '(?:degrees? |° ?)?(?:celsius|c)',
  fahrenheit: '(?:degrees? |° ?)?(?:fahrenheit|f)',
};

export function localDate(today: Date | string, back = 0) {
  const d = typeof today === 'string' ? new Date(today + 'T12:00:00') : new Date(today);
  d.setDate(d.getDate() - back);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

export function align(
  phrase: TranscriptPhrase,
  field: FieldId,
  value: FieldPatch['value'],
  today: Date | string = new Date(),
) {
  let pattern = '';
  let fallback = '';
  if (typeof value === 'object') {
    fallback = String(value.value);
    pattern = fallback.replace('.', '\\.') + ' ?(?:' + units[value.unit] + ')';
  } else if (field === 'oxygenPercent') {
    pattern = '(?:eanx?|nitrox) ?' + value + '%?' + (value === 21 ? '|air' : '');
    fallback = String(value);
  } else if (field === 'durationMinutes') {
    pattern = value + ' ?min(?:ute)?s?';
    fallback = String(value);
  } else if (field === 'date') {
    pattern =
      ['today', 'yesterday', 'day before yesterday'].find(
        (_, i) => localDate(today, i) === value,
      ) ?? '';
  } else if (field === 'startTime') {
    const [hour, min] = String(value).split(':');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) return [];
    pattern =
      +hour +
      ':' +
      min +
      '|' +
      (+hour % 12 || 12) +
      ':' +
      min +
      ' ?' +
      (+hour >= 12 ? 'p' : 'a') +
      '\\.?m';
  }
  const re = pattern ? new RegExp('^(?:' + pattern + ')$') : null;
  const target = normalizeWords(String(value));
  const words = phrase.words;
  let partial: string[] = [];
  for (let length = 1; length <= Math.max(7, target.split(' ').length); length++) {
    for (let i = 0; i + length <= words.length; i++) {
      const span = words.slice(i, i + length);
      const text = normalizeWords(span.map((w) => w.text).join(' '));
      if ((!fallback && text === target) || re?.test(text)) return span.map((w) => w.id);
      if (fallback && text === fallback && !partial.length) partial = span.map((w) => w.id);
    }
  }
  return partial;
}
