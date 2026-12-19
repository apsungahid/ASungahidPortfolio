// Suggested title, caption and description for a photo, written by Google Gemini (free tier), or by
// OpenAI when Gemini fails (llm.js tries them in order), from a
// small copy of the photo plus what the admin already knows (album, place, year, camera, a hint).
// Server side only: the key stays in .env. Nothing is saved: the admin reviews the words first.
// The image sent is a 1024px copy made from the original without any metadata (no GPS).
import { z } from 'zod';
import { httpError } from './validate.js';
import { withFallback, openaiText } from './llm.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 30000;
export const RETRY_MS = 1500;

const out = z.object({
  title: z.string().trim().min(1).transform(s => s.replace(/^["'“]+|["'”.]+$/g, '').slice(0, 120)),
  caption: z.string().trim().transform(s => s.slice(0, 1000)),
  alt: z.string().trim().transform(s => s.slice(0, 250))
});

export function buildPrompt(ctx = {}) {
  const known = [
    ctx.album && `Album: ${ctx.album}`,
    ctx.location && `Place: ${ctx.location}`,
    ctx.year && `Year: ${ctx.year}`,
    ctx.categories?.length && `Categories: ${ctx.categories.join(', ')}`,
    ctx.camera && `Camera: ${ctx.camera}`,
    ctx.hint && `Photographer's note: ${ctx.hint}`
  ].filter(Boolean);
  return [
    `You write the words for photographs in ${ctx.siteName || 'a photographer'}'s online portfolio.`,
    'Look at the photo and write:',
    '- title: 2 to 6 words, evocative but plain, no quotation marks, no full stop.',
    '- caption: one or two short sentences for the photo viewer: what is happening, the light, the mood. No hashtags, no emoji, no exclamation marks.',
    '- alt: one factual sentence describing what the photo shows, for blind visitors (under 200 characters, do not start with "Image of" or "Photo of").',
    'Only name a species, place, person or event if it is given below or you are certain; otherwise describe it generally.',
    'The small "©" text in a corner is a watermark: ignore it.',
    known.length ? 'What the photographer already knows:\n' + known.join('\n') : ''
  ].filter(Boolean).join('\n');
}

const readWords = text => {
  try { return out.parse(JSON.parse(text)); } catch { throw httpError(502, 'The suggestion came back in an unexpected form. Try again.'); }
};

// { title, caption, alt, provider }: provider is the service that wrote them.
export async function suggestWords(config, jpeg, ctx) {
  const prompt = buildPrompt(ctx);
  const { result, provider } = await withFallback(config, {
    gemini: g => geminiWords(g, jpeg, prompt),
    openai: o => openaiWords(o, jpeg, prompt)
  }, 'Suggestions are not set up yet: add GEMINI_API_KEY or OPENAI_API_KEY to .env and restart.');
  return { ...result, provider };
}

async function openaiWords(o, jpeg, prompt) {
  const str = { type: 'string' };
  return readWords(await openaiText(o, {
    model: o.model,
    input: [{ role: 'user', content: [{ type: 'input_text', text: prompt }, { type: 'input_image', image_url: 'data:image/jpeg;base64,' + jpeg.toString('base64'), detail: 'low' }] }],
    text: { format: { type: 'json_schema', name: 'photo_words', strict: true, schema: { type: 'object', properties: { title: str, caption: str, alt: str }, required: ['title', 'caption', 'alt'], additionalProperties: false } } }
  }, { timeout: TIMEOUT_MS }));
}

async function geminiWords(g, jpeg, prompt) {
  const body = {
    contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: jpeg.toString('base64') } }, { text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { title: { type: 'STRING' }, caption: { type: 'STRING' }, alt: { type: 'STRING' } }, required: ['title', 'caption', 'alt'] }
    }
  };
  const send = () => fetch(`${API}/${g.model}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': g.key }, body: JSON.stringify(body)
  });
  let res;
  try {
    res = await send();
    // The free tier is sometimes briefly busy: try once more after a short pause.
    if (res.status === 500 || res.status === 503) { await new Promise(r => setTimeout(r, RETRY_MS)); res = await send(); }
  } catch { throw httpError(502, 'The suggestion service could not be reached. Try again in a moment.'); }
  if (res.status === 500 || res.status === 503) throw httpError(503, 'Google\'s free service is busy right now. Try again in a minute.');
  if (res.status === 429) throw httpError(429, 'The free suggestion limit has been reached for now. Try again in a minute (or tomorrow, if the daily limit is used up).');
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    const msg = (await res.json().catch(() => null))?.error?.message || '';
    throw httpError(502, /api key/i.test(msg) ? 'Google refused the GEMINI_API_KEY. Check it in .env.' : `The suggestion service refused the request${msg ? ': ' + msg.slice(0, 200) : '.'}`);
  }
  if (res.status === 404) throw httpError(502, `The model "${g.model}" is not available. Set GEMINI_MODEL in .env to a current Gemini model.`);
  if (!res.ok) throw httpError(502, `The suggestion service answered ${res.status}.`);
  const data = await res.json().catch(() => null);
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  if (!text) throw httpError(502, data?.promptFeedback?.blockReason ? 'The suggestion service would not describe this photo.' : 'The suggestion service gave no answer. Try again.');
  return readWords(text);
}
