import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { readIssue } from './jira.mjs';

const resolver = new Resolver();

resolver.define('readIssue', async ({ payload, context }) => {
  if (!context?.accountId) throw new Error('Sign in to Atlassian to continue');
  // This resolver never accepts an account ID, URL, or permissions from the client.
  return readIssue(
    reference => api.asUser().requestJira(route`/rest/api/3/issue/${reference}?fields=status,fixVersions`, {
      headers: { Accept: 'application/json' }
    }),
    payload?.reference
  );
});

export const handler = resolver.getDefinitions();
