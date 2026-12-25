import template from './agentConsent.html' with { type: 'text' };

export type AuthorizeRequest = {
  query: string;
  clientName: string;
  redirectUri: string;
  scope: string;
};

export function renderConsent(request: AuthorizeRequest | null, error?: string) {
  const page = new HTMLRewriter().on('.error', {
    element(node) {
      if (error === undefined) node.remove();
      else node.setInnerContent(error);
    },
  });
  if (!request) {
    return page
      .on('title, h1', { element: (node) => { node.setInnerContent('Authorization error'); } })
      .on('section', { element: (node) => { node.remove(); } })
      .transform(template);
  }

  const scopes = new Set(request.scope.split(' '));
  page.on('#client', { element: (node) => { node.setInnerContent(request.clientName); } })
    .on('#redirect', { element: (node) => { node.setInnerContent(request.redirectUri); } })
    .on('li[data-scope]', {
      element(node) {
        if (!scopes.has(node.getAttribute('data-scope') ?? '')) node.remove();
      },
    });
  return page.on('input[name="oauth_query"]', {
    element(node) { node.setAttribute('value', Bun.escapeHTML(request.query)); },
  }).transform(template);
}
