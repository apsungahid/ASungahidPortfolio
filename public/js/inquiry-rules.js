// Booking form rules, shared by the browser and the server (server/routes/public.js).
// Pure: no DOM, no network. `site` supplies the valid shoot types, usage and travel keys.
import { today, addDaysISO } from './util.js';

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const BUDGETS = [['', 'Prefer not to say'], ['<1k', 'Under 1,000'], ['1-3k', '1,000 to 3,000'], ['3-8k', '3,000 to 8,000'], ['8k+', 'Over 8,000']];

export function validateInquiry(v, site, todayISO = today()) {
  const e = {}, t = s => String(s ?? '').trim(), validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T12:00:00'));
  if (t(v.name).length < 2 || t(v.name).length > 80) e.name = 'Enter your name (2 to 80 characters).';
  if (!EMAIL.test(t(v.email))) e.email = 'Enter an email address like name@example.com.';
  if (t(v.phone) && !/^[+()\d\s.-]{7,20}$/.test(t(v.phone))) e.phone = 'Use digits, spaces, + and - only, 7 to 20 characters, or leave it empty.';
  if (!site.rates.some(r => r.key === v.type)) e.type = 'Choose a type of shoot.';
  if (!validDate(t(v.date))) e.date = 'Choose the date you have in mind.';
  else if (t(v.date) <= todayISO) e.date = 'Choose a date after today.';
  else if (t(v.date) > addDaysISO(todayISO, 730)) e.date = 'Choose a date within the next two years.';
  if (t(v.altDate) && (!validDate(t(v.altDate)) || t(v.altDate) <= todayISO)) e.altDate = 'The backup date must be after today, or leave it empty.';
  if (t(v.location).length < 2 || t(v.location).length > 120) e.location = 'Tell me where the shoot would be (2 to 120 characters).';
  const hrs = Number(v.hours), img = Number(v.images);
  if (!Number.isInteger(hrs) || hrs < 1 || hrs > 24) e.hours = 'Enter a whole number of hours from 1 to 24.';
  if (!Number.isInteger(img) || img < 1 || img > 400) e.images = 'Enter a whole number of images from 1 to 400.';
  if (!site.usage.some(u => u.key === v.usage)) e.usage = 'Choose how the images will be used.';
  if (!site.travel.some(x => x.key === v.travel)) e.travel = 'Choose a travel option.';
  if (t(v.message).length < 20) e.message = `Add a little more detail (${20 - t(v.message).length} more characters).`;
  else if (t(v.message).length > 1500) e.message = 'Keep the message under 1,500 characters.';
  if (!v.consent) e.consent = 'Please confirm you are happy to be contacted about this enquiry.';
  return e;
}

