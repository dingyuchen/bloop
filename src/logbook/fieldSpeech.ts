import type { SiteMatcher, SiteContext } from '../sites/contracts';
import { resolveSite } from '../sites/mention.ts';
import type { DiveDraft, FieldId } from '../capture/contracts';
import { normalizeWords, units } from '../capture/extraction/align.ts';
import { extractRules } from '../capture/extraction/rules.ts';
import { labels, lists, parseInput, units as choices } from '../components/fields.ts';

export function spokenSite(input: string, context: SiteContext, matcher?: SiteMatcher) {
  const raw = fieldSpeech('siteName', input, {}, '');
  if (typeof raw !== 'string') return;
  const words = raw.split(/\s+/);
  // The dive may have been elsewhere, so also try without its current location.
  const tries = [context, { past: [] }].map(c =>
    resolveSite(words, c, matcher) ?? resolveSite(['We', 'dove', ...words], c, matcher));
  const found = tries.find(t => t?.confident) ?? tries[0];
  return { siteName: found?.siteName || raw, location: found?.location ?? found?.place, suggestions: found?.suggestions };
}

export function fieldSpeech(field: FieldId, input: string, draft: DiveDraft, today: Date | string) {
  const raw = input.trim().replace(/^(?:make it|change (?:it )?to|set it to)\s+/i,'');
  if (!raw) return;
  if (field === 'notes') return raw;
  const value = raw.replace(/[.!?]+$/, '').replace(new RegExp('^'+labels[field]+' (?:is |was )?', 'i'), '').trim();
  if (!value) return;
  if (['siteName','location','exposureSuit'].includes(field)) return value;
  const old = draft[field];
  if (lists.includes(field)) {
    const items: string[] = Array.isArray(old) ? [...old] : [];
    const remove = /^remove /i.test(value);
    const names = value.replace(/^(?:remove|add|with|(?:we )?saw) /i,'').split(/,|\band\b/i);
    for (const name of names) {
      const key = name.trim().toLowerCase();
      if (!key) continue;
      const i = items.findIndex(item => item.toLowerCase() === key);
      if (remove && i >= 0) items.splice(i,1);
      if (!remove && i < 0) items.push(field === 'diveTypes' ? key : name.trim().replace(/^./u, c => c.toUpperCase()));
    }
    if (JSON.stringify(items) === JSON.stringify(old ?? [])) return;
    try { return items.length ? parseInput(field,items.join(',')) : []; } catch { return; }
  }
  let number = normalizeWords(value);
  if (field === 'oxygenPercent' && number === 'air') return 21;
  if (field === 'startTime') number = number.replace(/ (?:oh|0) (\d)\b/,':0$1').replace(/^(\d{1,2}) (\d\d)/,'$1:$2').replace(/^(\d{1,2}) *([ap])/,'$1:00 $2');
  if (field === 'date') {
    const date = number.replace(/(\d)(st|nd|rd|th)\b/g,'$1');
    const named = date.match(/^([a-z]+) (\d{1,2})(?: (\d{4}))?$/);
    if (named) {
      const year = named[3] ?? (typeof today === 'string' ? today.slice(0,4) : today.getFullYear());
      const months = 'january february march april may june july august september october november december'.split(' ');
      const month = months.findIndex(m=>m===named[1] || m.slice(0,3)===named[1])+1;
      number = [year, String(month).padStart(2,'0'), named[2].padStart(2,'0')].join('-');
    }
    try { return parseInput(field,number); } catch {}
  }
  const options = choices[field];
  if (options) {
    const match = number.match(/^(-?\d+(?:\.\d+)?) *(.*)$/);
    if (match) {
      const plain = field === 'waterTemperature' && /^(?:degrees?|°)$/.test(match[2]);
      const unit = plain ? Number(match[1]) > 40 ? 'fahrenheit' : old && typeof old === 'object' && 'unit' in old ? old.unit : 'celsius'
        : match[2] ? options.find(u => new RegExp('^('+units[u as keyof typeof units]+')$').test(match[2]))
        : old && typeof old === 'object' && 'unit' in old ? old.unit : options[0];
      try { return parseInput(field,match[1],unit); } catch { return; }
    }
  }
  if (field === 'oxygenPercent' || field === 'durationMinutes') {
    try { return parseInput(field,number.replace(/ *%$/,'')); } catch {}
  }
  const text = labels[field]+' '+number;
  const words = text.split(/\s+/).map((text,i)=>({text,id:String(i)}));
  return extractRules({id:'edit',text,words,isFinal:true},draft,today)
    .find(p=>p.field===field)?.value;
}
