export const emailFields = {
  subject: 'Subject', preview: 'Hidden preview', plain: 'Plain text',
  html: 'HTML body text', labels: 'Image labels'
};

export function validateFallbackEmail(email, wording) {
  if (!email || typeof email !== 'object' || Array.isArray(email) ||
      Object.keys(email).some(key => !Object.hasOwn(emailFields, key))) {
    throw Error('Invalid fallback email fields');
  }
  const fields = {};
  for (const key of Object.keys(emailFields)) {
    const value = email[key];
    if (!Object.hasOwn(email, key)) continue;
    if (typeof value !== 'string' || value.length > 3000 || /[\u0000\u202a-\u202e\ufffd]/u.test(value)) {
      throw Error('Invalid fallback email text');
    }
    fields[key] = value;
  }
  const bodies = [fields.plain, fields.html].filter(value => value !== undefined);
  if (!fields.subject?.trim() || !fields.preview?.trim() || !bodies.length ||
      bodies.some(body => body.trim() !== wording.trim())) {
    throw Error('Fallback email needs a subject, a hidden preview and bodies matching the exact fallback wording');
  }
  return fields;
}
