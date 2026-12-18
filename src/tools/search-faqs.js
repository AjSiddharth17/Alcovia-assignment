import { searchFaqs } from '../faq-search.js';
import { faqView } from '../views.js';
import { nonBlankText, objectSchema } from './schema.js';

const visibleTo = (caller) => (faq) => faq.audience === 'all' || (caller.role === 'coach' && faq.audience === 'internal');

export default {
  name: 'search_faqs',
  description: [
    'Searches the programme FAQs and returns up to five matches, best first.',
    'Answer policy questions from these entries only. An empty list means the FAQs don\'t cover it, so suggest asking the coach.',
  ].join(' '),
  schema: objectSchema({
    query: nonBlankText(300, 'The user\'s question in plain words, e.g. "how long is a mentor session".'),
  }, ['query']),
  handler({ store, caller }, args) {
    const results = searchFaqs(store.faqs.filter(visibleTo(caller)), args.query).map(faqView);
    return { results };
  },
};
