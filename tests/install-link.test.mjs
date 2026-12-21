import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The one signed production install link. Copy it from the Developer Console; never retype it.
const CANONICAL = 'https://developer.atlassian.com/console/install/810ccb98-876e-4551-b2cd-7e76c7135e6b?signature=AYABeMF6bmXfrfgPwcFLMywUZHEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB9BYzIuELsWr4ExzHpJ795AAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOdIiq51OgATzugcMgIBEIA7rHrL00uwvo7%2Fe5PtK1LBWQmf%2BbuJQRUuUL6ZTO5kKJC7jOue%2BbHJRkCljOgLv079OFNauuwQ2E9fLGUAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGFg6PdomkZW%2FKAA9MqLNUaAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDQaP5AfkXmpylmfnAgEQgDtEWzvqdAaoV1AP695%2F%2Flf3O%2FyhzWOQ9C3AjvJNmEphel7a7Weop%2Byk%2FLxTlsAZ0tYQ%2BcRjTcaAm116DgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZvPsMzdmzZBzfxef6rKYOsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxvi5JeVjUa8XAt9J4CARCAOxdhN%2BdOzZVqNP2vkEkIuBOW9j39XgAmW4jK848WD6L8cIXLg2vFEdvZ4d%2FXH%2Bz0cWnfIcaitp1OmuhWAgAAAAAMAAAQAAAAAAAAAAAAAAAAALRi1Yy7tpW79osFUESJ%2Fub%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIGqsLDlS1CYOnAVhx6%2FnLCRs88LwmAeuMIRDcVe3IwgACZMwGEXEAu0MFiX9d4isTOq6334pZGgyWHU7K34jSVnIA%3D&product=confluence&product=jira';
// fileURLToPath, not .pathname: on Windows .pathname gives /C:/... which becomes C:\C:\...
const root = fileURLToPath(new URL('..', import.meta.url));
const skip = new Set(['node_modules', '.git', 'dist']);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(md|json|ya?ml|html|txt)$/.test(name)) yield path;
  }
}

test('every install link matches the canonical signed URL', () => {
  const found = [];
  for (const path of files(root)) {
    for (const [url] of readFileSync(path, 'utf8').matchAll(/https:\/\/developer\.atlassian\.com\/console\/install\/[^\s)"'<>`]+/g)) {
      found.push(path);
      assert.equal(url, CANONICAL, `Install link differs in ${path}`);
    }
  }
  assert.ok(found.length > 0, 'README must contain the install link');
});

test('canonical signature is complete base64', () => {
  const signature = new URL(CANONICAL).searchParams.get('signature');
  assert.equal(signature.length % 4, 0);
  const bytes = Buffer.from(signature, 'base64');
  assert.equal(bytes.toString('base64'), signature);
});
