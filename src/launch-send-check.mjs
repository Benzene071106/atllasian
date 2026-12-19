import { locateCopyCorrections } from './launch-copy-recall.mjs';

const normalize = text => text.replace(/\r\n?/g, '\n');

export function recordLaunchDraft(body, copy) {
  const draft = normalize(body);
  const lines = draft.split('\n').map(line => line.trim());
  if (copy.nextCursor || !copy.approved.some(item => lines.includes(item.wording))) {
    throw Error('Use a complete copy batch and put an approved claim on its own line.');
  }
  return structuredClone({ draft, copy });
}

export function checkQueuedDraft(record, queued, live) {
  const { draft, copy } = record;
  const [report] = locateCopyCorrections([{ channel: 'Launch email', text: draft }], copy, live);
  const { corrections } = report;
  if (corrections.some(item => !item.replacement)) {
    return { ready: false, reason: 'A recorded claim needs fresh approval or a manual edit.', corrections };
  }

  const lines = draft.split('\n');
  for (const { line, original, replacement } of corrections) {
    lines[line - 1] = original.replace(original.trim(), () => replacement);
  }
  const expected = lines.join('\n');
  if (locateCopyCorrections([{ channel: 'Launch email', text: expected }], copy, live)[0].corrections.length) {
    return { ready: false, reason: 'The replacement still contains affected wording.', corrections };
  }

  const actual = normalize(queued);
  if (actual !== expected) {
    const actualLines = actual.split('\n');
    let line = lines.findIndex((text, index) => text !== actualLines[index]) + 1;
    if (!line) line = lines.length + 1;
    return {
      ready: false, expected, corrections,
      reason: 'Queued copy differs from the checked version at line ' + line + '.'
    };
  }
  return {
    ready: true, corrections, checkedAt: live.checkedAt,
    reason: 'Queued copy matches the checked version and its recorded claims passed.'
  };
}
