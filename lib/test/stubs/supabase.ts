export const createClient = () => ({
  rpc: (globalThis as unknown as { __testRpc?: unknown }).__testRpc,
  auth: (globalThis as unknown as { __implexaAuth?: unknown }).__implexaAuth
    ?? { getSession: async () => ({ data: { session: { access_token: 'test-jwt' } } }) },
});
