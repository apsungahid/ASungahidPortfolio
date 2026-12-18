// Assistant state only: which mode is open, what was typed, which portfolio photos are attached.
// It knows nothing about galleries or the DOM, so either side can change independently.
import { lsGet, lsSet } from './util.js';

const KEY = 'pf.assistant.v1';
const saved = lsGet(KEY, {});
export const A = {
  open: !!saved.open, mode: saved.mode || 'plan',
  inputs: { plan: {}, gear: {}, cull: {}, quote: {}, ...(saved.inputs || {}) },
  ctx: Array.isArray(saved.ctx) ? saved.ctx : []
};
const subs = new Set();
export const onAssistant = f => { subs.add(f); return () => subs.delete(f); };
function commit(kind) { lsSet(KEY, A); subs.forEach(f => f(kind, A)); }

export function setOpen(v) { A.open = !!v; commit('open'); }
export function setMode(m) { A.mode = m; commit('mode'); }
export function setInput(mode, k, v) { A.inputs[mode] = { ...A.inputs[mode], [k]: v }; commit('input'); }
export function setInputs(mode, obj, rerender) { A.inputs[mode] = { ...A.inputs[mode], ...obj }; commit(rerender ? 'form' : 'input'); }
export function hasCtx(id) { return A.ctx.includes(id); }
export function toggleCtx(id) { A.ctx = hasCtx(id) ? A.ctx.filter(x => x !== id) : [...A.ctx, id].slice(-12); commit('ctx'); return hasCtx(id); }
export function clearCtx() { A.ctx = []; commit('ctx'); }
export const exportState = () => JSON.parse(JSON.stringify(A));
export function importState(s) { if (!s) return; Object.assign(A, { open: !!s.open, mode: s.mode || A.mode, inputs: { ...A.inputs, ...(s.inputs || {}) }, ctx: s.ctx || A.ctx }); commit('form'); }
