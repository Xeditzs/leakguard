import { runWorker } from '../python.js';

const writer = new URL('./export_report.py', import.meta.url);
const statuses = new Set(['Open', 'In review', 'Resolved']);

export async function exportReport(source, asOf, body) {
  const reviews = body?.reviews ?? {};
  if (typeof reviews !== 'object' || Array.isArray(reviews) || !Object.values(reviews).every(item =>
    item && statuses.has(item.status) && typeof item.note === 'string' && item.note.length <= 2000)) {
    throw Object.assign(Error('Invalid investigation notes or status.'), { status: 400 });
  }
  const report = await source.analysis(asOf);
  return runWorker(writer, JSON.stringify({ report, source_name: source.name, reviews }));
}
