// The AI services used by the admin (suggested words, contest search), tried in order: when one fails
// (no credit, limit reached, busy, refused), the next one is asked. Server side only: keys stay in .env.
// Each service's own request code lives with its feature (ai.js, contests.js); OpenAI's shared call is here.
import { httpError } from './validate.js';

export const AI_NAMES = { gemini: 'Gemini', openai: 'ChatGPT' };
const OPENAI = 'https://api.openai.com/v1/responses';

// The services that have a key, in the order of AI_ORDER.
export const aiProviders = config => (config.aiOrder || ['gemini', 'openai']).filter(n => config[n]);

// Runs fns[name](settings) for each service in order until one succeeds: { result, provider }.
// One service set up: its own error as written. Several: every service's error, so the owner sees why.
export async function withFallback(config, fns, notSetUp) {
  const list = aiProviders(config).filter(n => fns[n]);
  if (!list.length) throw httpError(503, notSetUp);
  const errors = [];
  for (const name of list) {
    try { return { result: await fns[name](config[name]), provider: name }; }
    catch (e) { if (!e.expose) throw e; errors.push([name, e]); }
  }
  if (errors.length === 1) throw errors[0][1];
  const busy = errors.some(([, e]) => e.status === 429 || e.status === 503);
  throw httpError(busy ? 503 : 502, errors.map(([n, e]) => `${AI_NAMES[n]}: ${e.message}`).join('\n'));
}

// One OpenAI Responses API call; returns the answer's text. Errors are written for the owner.
export async function openaiText(o, body, { timeout = 60000 } = {}) {
  let res;
  try {
    res = await fetch(OPENAI, {
      method: 'POST', signal: AbortSignal.timeout(timeout),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.key}` }, body: JSON.stringify(body)
    });
  } catch { throw httpError(502, 'OpenAI could not be reached. Try again in a moment.'); }
  if (!res.ok) {
    const err = (await res.json().catch(() => null))?.error || {};
    const code = String(err.code || ''), type = String(err.type || '');
    if (res.status === 401) throw httpError(502, 'OpenAI refused the OPENAI_API_KEY. Check it in .env.');
    if (res.status === 429 && (/credit|quota|spend_limit/.test(code) || type === 'insufficient_quota')) {
      throw httpError(429, 'The OpenAI credit is used up (or a spending limit was reached). Add credit at platform.openai.com, Settings › Billing.');
    }
    if (res.status === 429) {
      // A long wait means the account's allowance is used up (accounts without a payment method get very little).
      const wait = Number(res.headers.get('retry-after')) || 0;
      if (wait > 300 || /payment method/i.test(String(err.message))) {
        const hours = Math.max(1, Math.round(wait / 3600));
        throw httpError(429, `OpenAI's limit for this account is used up${wait ? ` for about ${hours} hour${hours === 1 ? '' : 's'}` : ''}. Adding a payment method and credit at platform.openai.com, Settings › Billing, raises it.`);
      }
      throw httpError(429, 'OpenAI is limiting requests right now. Try again in a minute.');
    }
    if (res.status === 404 || code === 'model_not_found') throw httpError(502, `The model "${body.model}" is not available on OpenAI. Set the OpenAI model in .env to a current one.`);
    if (res.status >= 500) throw httpError(503, 'OpenAI is busy right now. Try again in a minute.');
    throw httpError(502, `OpenAI refused the request${err.message ? ': ' + String(err.message).slice(0, 200) : '.'}`);
  }
  const data = await res.json().catch(() => null);
  const parts = (data?.output || []).filter(i => i.type === 'message').flatMap(i => i.content || []);
  const text = parts.filter(c => c.type === 'output_text').map(c => c.text || '').join('');
  if (!text) throw httpError(502, parts.some(c => c.type === 'refusal') ? 'ChatGPT would not answer this.' : 'ChatGPT gave no answer. Try again.');
  return text;
}
