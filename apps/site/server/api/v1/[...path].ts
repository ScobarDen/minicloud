// The only Nitro server route of the site: forwards /api/v1/** from the
// browser to apps/api. Called by pages/register.vue via the api-client.
// It is a pure proxy on purpose: all business rules live in the api, so the
// storefront never becomes a second backend that could disagree with it.
export default defineEventHandler((event) => {
  const { apiInternalUrl } = useRuntimeConfig(event);
  const path = getRouterParam(event, 'path') ?? '';
  const query = getRequestURL(event).search;
  return proxyRequest(event, `${apiInternalUrl}/api/v1/${path}${query}`);
});
