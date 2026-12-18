const STOPWORDS = new Set([
  'a', 'about', 'am', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'do', 'does', 'for',
  'from', 'get', 'have', 'how', 'i', 'if', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'our', 'please',
  'should', 'tell', 'the', 'there', 'this', 'that', 'to', 'we', 'what', 'when', 'where', 'which', 'who',
  'will', 'with', 'would', 'you', 'your', 'he', 'she', 'his', 'her', 'their', 'they', 'kid', 'child', 'son',
  'daughter', 'alcovia',
]);

const SYNONYMS = new Map(Object.entries({
  move: 'reschedul', mov: 'reschedul', shift: 'reschedul', postpon: 'reschedul', rebook: 'reschedul', rearrang: 'reschedul',
  duration: 'long', length: 'long', minut: 'long',
  cost: 'fee', pric: 'fee', charg: 'fee', pay: 'payment', paid: 'payment',
  holiday: 'break', vacation: 'break', christma: 'break',
  program: 'programm', cours: 'programm',
  colleg: 'university', admission: 'university',
  reach: 'contact', talk: 'contact',
  skip: 'miss', absent: 'miss',
}));

const RELEVANCE_CUTOFF = 0.5;

function stem(word) {
  let w = word;
  if (w.length > 4) w = w.replace(/(ing|ed|es|s)$/, '');
  if (w.length > 4) w = w.replace(/e$/, '');
  return w;
}

export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !STOPWORDS.has(word))
    .map(stem)
    .map((word) => SYNONYMS.get(word) ?? word);
}

function scoreFaq(queryTokens, faq) {
  const questionTokens = new Set(tokenize(faq.question));
  const answerTokens = new Set(tokenize(faq.answer));
  let questionHits = 0;
  let answerHits = 0;
  for (const token of queryTokens) {
    if (questionTokens.has(token)) questionHits += 1;
    else if (answerTokens.has(token)) answerHits += 1;
  }
  const coversQuestion = questionHits > 0 && [...questionTokens].every((token) => queryTokens.includes(token));
  return { questionHits, answerHits, score: questionHits * 3 + answerHits + (coversQuestion ? 2 : 0) };
}

export function searchFaqs(faqs, query, limit = 5) {
  const queryTokens = [...new Set(tokenize(query))];
  if (queryTokens.length === 0) return [];
  const ranked = faqs
    .map((faq) => ({ faq, ...scoreFaq(queryTokens, faq) }))
    .filter(({ questionHits, answerHits }) => questionHits > 0 || answerHits >= 2)
    .sort((a, b) => b.score - a.score || b.faq.updated_at.localeCompare(a.faq.updated_at));
  const cutoff = (ranked[0]?.score ?? 0) * RELEVANCE_CUTOFF;
  return ranked
    .filter(({ score }) => score >= cutoff)
    .slice(0, limit)
    .map(({ faq }) => faq);
}
