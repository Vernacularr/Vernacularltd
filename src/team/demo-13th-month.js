import { THIRTEENTH_MONTH } from '../forms/seed.js';

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();

// more made-up 13th Month answers (also used by scripts/responses-local.mjs): hours ago, name, profile, platforms, content, followers, availability, tags
export const MONTH13 = [
  [3, 'Bola Ade', 'https://www.tiktok.com/@bola.cooks', 'TikTok, YouTube', 'Food and beverage', '120k', 0, ['shortlisted']],
  [7, 'Chidera Eze', '@chideraeze', 'Instagram', 'Fashion and beauty', '18,500 followers', 0, []],
  [21, 'Musa Danjuma', 'youtube.com/@musatravels', 'YouTube, Facebook, Other: Threads', 'Travel', '640,000', 1, ['maybe']],
  [30, 'Seyi Coker', 'instagram.com/seyicoker', 'Instagram, X / Twitter', 'Comedy', 'IG 45k, X 12k', 0, []],
  [31, 'Amaka Obi', 'https://instagram.com/amaka.fit', 'Instagram, TikTok', 'Fitness and wellness', '9,200', 0, ['not a fit']],
  [54, 'Bola Ade', 'https://www.tiktok.com/@bola.cooks', 'TikTok', 'Food and beverage', '118k', 0, []],
  [76, 'Halima Yusuf', 'instagram.com/halimastyles', 'Instagram, TikTok, YouTube', 'Fashion and beauty', '1.1M', 1, ['shortlisted']],
  [120, 'Kunle Bright', 'x.com/kunlebright', 'X / Twitter', 'Business and education', 'growing fast', 0, []],
  [170, 'Ngozi Ike', 'tiktok.com/@ngozidances', 'TikTok', 'Music and entertainment', '72,300', 0, []],
].map(([h, name, handle, platform, content, followers, later, tags]) => {
  const email = `${name.toLowerCase().replace(/ /g, '.')}@example.com`;
  const answers = [name, email, '0803 555 0100', handle, platform, content, followers,
    'I have wanted to do something for the people who work through December and never get a bonus. My audience asks me about money every single week, and this feels like a story they would tell with me.',
    'A week of short videos where I hand a 13th month to people on my street: the bread seller, the bus conductor, my old teacher. Each one ends with them choosing who gets the next.',
    later ? "I'd like to discuss the timing" : "Yes, I'm available", 'Yes'];
  return { created_at: ago(h), kind: 'creator', tags, name, email, phone: '0803 555 0100', handle, platform, followers, content_type: content, page: '/13th-month',
    fields: [{ label: 'Campaign', value: '13th Month challenge' }, ...THIRTEENTH_MONTH.questions.map((q, i) => ({ label: q.label, value: answers[i] }))] };
});
