const TRACKED_EVENTS = new Set(['test:start', 'test:pass', 'test:fail']);

function errorMessage(error) {
  if (!error) return null;
  return String(error.cause?.message ?? error.message ?? error);
}

export default async function* jsonReporter(source) {
  for await (const event of source) {
    if (!TRACKED_EVENTS.has(event.type)) continue;
    const { name, nesting, file, details } = event.data;
    yield `${JSON.stringify({
      type: event.type,
      name,
      nesting,
      file,
      kind: details?.type ?? null,
      duration: details?.duration_ms ?? null,
      error: errorMessage(details?.error),
    })}\n`;
  }
}
