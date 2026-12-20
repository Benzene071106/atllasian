// Workspaces for Launch Send Check: the one linked to this page is auto-picked;
// otherwise the person's own workspaces are offered as buttons. Never grants access.
export async function findSendWorkspaces(read, pageId) {
  const onPage = pageId != null ? await read({ pageId: String(pageId) }) : [];
  const list = onPage.length ? onPage : await read({});
  return { list, auto: onPage.length === 1 ? onPage[0].id : '' };
}
