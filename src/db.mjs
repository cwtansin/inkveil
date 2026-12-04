import { parse, now, id } from './core.mjs';

export function database(binding) {
  const statement = (sql, values) => binding.prepare(sql).bind(...values);
  return {
    first: (sql, ...values) => statement(sql, values).first(),
    all: async (sql, ...values) => (await statement(sql, values).all()).results,
    run: (sql, ...values) => statement(sql, values).run(),
    batch: steps => binding.batch(steps.map(([sql,...values]) => statement(sql, values)))
  };
}

export const defaults = {
  model: '', prompt: '', daily: 0, monthly: 0, inputRate: 0, outputRate: 0,
  comments: true, discovery: true, maxOutputTokens: 4096, provider: 'default',
  hideDemo: false
};
export async function settings(db, env = {}) {
  const row = await db.first("SELECT value FROM settings WHERE key='settings'");
  return { ...defaults, provider:env.TRANSLATION_PROVIDER||defaults.provider, ...parse(row?.value, {}) };
}
export const event = (db, level, category, message) => db.run(
  'INSERT INTO events VALUES (?,?,?,?,?)', id(), level, category, String(message).slice(0,800), now()
);

const bookFields = `n.*, (SELECT COUNT(*) FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL) AS chapter_count,
  (SELECT COUNT(*) FROM chapters c WHERE c.novel_id=n.id) AS source_count,
  (SELECT MIN(c.ordinal) FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL) AS first_chapter,
  (SELECT ROUND(AVG(r.rating),1) FROM reviews r WHERE r.novel_id=n.id AND r.hidden=0) AS rating,
  (SELECT COUNT(*) FROM reviews r WHERE r.novel_id=n.id AND r.hidden=0) AS rating_count,
  COALESCE((SELECT SUM(c.views) FROM chapters c WHERE c.novel_id=n.id),0) AS views,
  COALESCE((SELECT SUM(m.views) FROM reading_metrics m JOIN chapters c ON m.chapter_id=c.id WHERE c.novel_id=n.id AND m.day>=date('now','-7 day')),0) AS trend`;
export const bookShape = row => row && ({ ...row, genres:parse(row.genres,[]), tags:parse(row.tags,[]), aliases:parse(row.aliases,[]) });
export async function bookBySlug(db, slug) {
  return bookShape(await db.first(`SELECT ${bookFields} FROM novels n WHERE n.slug=? AND n.hidden=0`,slug));
}
export async function browse(db, options = {}, config = {}) {
  const where = ['n.hidden=0','EXISTS(SELECT 1 FROM chapters c WHERE c.novel_id=n.id AND c.published_version IS NOT NULL)'];
  const values = [];
  if (config.hideDemo) where.push('n.demo=0');
  if (options.q) {
    const needle = '%' + options.q.toLowerCase() + '%';
    where.push('(LOWER(n.title) LIKE ? OR LOWER(n.author) LIKE ? OR LOWER(n.original) LIKE ? OR LOWER(n.aliases) LIKE ? OR LOWER(n.tags) LIKE ? OR LOWER(n.genres) LIKE ?)');
    values.push(needle,needle,needle,needle,needle,needle);
  }
  if (options.genre) {
    where.push('EXISTS(SELECT 1 FROM json_each(n.genres) WHERE lower(value)=lower(?))');
    values.push(options.genre);
  }
  if (options.language) { where.push('n.language=?'); values.push(options.language); }
  if (options.status) { where.push('n.status=?'); values.push(options.status); }
  if (options.chapters) { where.push('chapter_count>=?'); values.push(options.chapters); }
  if (options.rating) { where.push('rating>=?'); values.push(options.rating); }
  if (options.since) { where.push('n.updated>=?'); values.push(options.since); }
  if (options.featured) where.push('n.featured=1');
  const sorts = { popular:'views DESC', trending:'trend DESC,views DESC', rating:'rating DESC,rating_count DESC', chapters:'chapter_count DESC', newest:'n.created DESC', title:'n.title COLLATE NOCASE', featured:'n.featured DESC,n.created ASC' };
  const order=Object.hasOwn(sorts,options.sort) ? sorts[options.sort] : 'n.updated DESC';
  return (await db.all(`SELECT ${bookFields} FROM novels n WHERE ${where.join(' AND ')}
    ORDER BY ${order},n.slug LIMIT ? OFFSET ?`, ...values, options.limit||24,options.offset||0)).map(bookShape);
}
export async function headlines(db, limit=8, offset=0, hideDemo=false) {
  return db.all(`SELECT c.id,c.ordinal,c.title,c.published,n.slug,n.title AS novel_title,n.cover,n.genres
    FROM chapters c JOIN novels n ON n.id=c.novel_id WHERE c.published_version IS NOT NULL
    AND n.hidden=0 AND (?=0 OR n.demo=0) ORDER BY c.published DESC,c.id LIMIT ? OFFSET ?`,Number(hideDemo),limit,offset);
}
export async function readingRows(db, user, mode = 'progress') {
  if (!user) return [];
  const table = mode === 'bookmarks' ? 'bookmarks' : 'progress';
  return db.all(`SELECT p.position,p.updated,c.id,c.ordinal,c.title,n.slug,n.title AS novel_title,n.cover,n.genres
    FROM ${table} p JOIN chapters c ON c.id=p.chapter_id JOIN novels n ON n.id=c.novel_id
    WHERE p.user_id=? AND c.published_version IS NOT NULL AND n.hidden=0 ORDER BY p.updated DESC LIMIT 100`,user.id);
}
