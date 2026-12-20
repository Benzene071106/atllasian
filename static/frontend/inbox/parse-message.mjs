import PostalMime from 'postal-mime';
import { parse } from 'parse5';

const blocks = new Set('address article blockquote br div footer h1 h2 h3 h4 h5 h6 header hr li p section table td th tr'.split(' '));
const unsupported = new Set(['script', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'form']);

// Parse inert text nodes only. No DOM insertion, image downloads or link navigation.
function readHtml(html) {
  const body = [];
  const preview = [];
  const labels = [];
  function visit(node, hidden, depth) {
    if (depth > 100 || unsupported.has(node.tagName) || /\[if\s/i.test(node.data || '')) {
      throw Error('This email contains unsupported HTML. Review it manually.');
    }
    // Comment text is never shown to recipients, but scan it so stale wording cannot hide there.
    if (node.nodeName === '#comment') { if (node.data?.trim()) labels.push(node.data.trim()); return; }
    if (node.tagName === 'style' || node.tagName === 'head') return;
    const attrs = Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value]));
    for (const key of ['alt', 'aria-label', 'title']) {
      if (attrs[key]?.trim()) labels.push(attrs[key]);
    }
    const concealed = hidden || 'hidden' in attrs || /pre[-_ ]?header|preview[-_ ]?text/i.test([attrs.class, attrs.id].join(' ')) ||
      /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*[;!]|$)|max-height\s*:\s*0\b/i.test(attrs.style || '');
    const parts = concealed ? preview : body;
    if (node.nodeName === '#text') parts.push(node.value);
    if (!node.childNodes) return;
    if (blocks.has(node.tagName)) parts.push('\n');
    for (const child of node.childNodes) visit(child, concealed, depth + 1);
    if (blocks.has(node.tagName)) parts.push('\n');
  }
  visit(parse(html), false, 0);
  return { html: body.join(''), preview: preview.join(''), labels: labels.join('\n') };
}

export async function readTestEmail(file) {
  if (!file?.size || file.size > 1024 * 1024 || !/\.eml$/i.test(file.name)) {
    throw Error('Choose an .eml test email up to 1 MB.');
  }
  let message;
  try {
    message = await PostalMime.parse(await file.arrayBuffer(), {
      maxNestingDepth: 16, maxPartCount: 100, maxHeadersSize: 131072, forceRfc822Attachments: true
    });
  } catch {
    throw Error('Could not read this test email. Export a new .eml file.');
  }
  if (message.headers.filter(header => header.key === 'subject').length !== 1 || !message.subject?.trim()) {
    throw Error('Choose a test email with one readable subject.');
  }
  if (message.attachments.some(part => !/^image\//i.test(part.mimeType))) {
    throw Error('Review attachments separately and export a test without attachments.');
  }
  const fields = { subject: message.subject };
  if (message.text != null) fields.plain = message.text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (message.html != null) Object.assign(fields, readHtml(message.html));
  if (!fields.plain?.trim() && !fields.html?.trim()) throw Error('The email has no readable body.');
  if (Object.values(fields).some(text => /[\u0000\u202a-\u202e\ufffd]/u.test(text))) {
    throw Error('The email contains ambiguous or unreadable characters. Review the source.');
  }
  return fields;
}
