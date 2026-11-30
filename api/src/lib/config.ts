const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing app setting ${name}`);
  return v;
};

// Read lazily so a missing setting fails the request that needs it, not the whole host.
export const config = {
  get cosmosEndpoint() { return need('COSMOS_ENDPOINT'); },
  get cosmosDatabase() { return process.env.COSMOS_DATABASE ?? 'portfolio'; },
  get cosmosContainer() { return process.env.COSMOS_CONTAINER ?? 'items'; },
  get tenantId() { return need('ENTRA_TENANT_ID'); },
  get clientId() { return need('ENTRA_CLIENT_ID'); },
  get bucket() { return need('MEDIA_BUCKET'); },
  get region() { return need('MEDIA_REGION'); },
  get callbackSecret() { return need('MEDIA_CALLBACK_SECRET'); },
};
