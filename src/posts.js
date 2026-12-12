// Articles and news share one editor, one table and one publishing step. This is where they differ.
import { missing as missingArticle } from './insights/render.js';
import { missingNews } from './news/render.js';

export const isNews = (doc) => doc?.type === 'news';
export const missing = (doc) => (isNews(doc) ? missingNews(doc) : missingArticle(doc));
export const pathOf = (doc) => (isNews(doc) ? '/news' : '/insights');
export const nounOf = (doc) => (isNews(doc) ? 'news story' : 'article');
