import { CosmosClient, type Container, type ItemDefinition, type SqlParameter } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { config } from './config.js';

export type Kind = 'project' | 'post' | 'media' | 'message' | 'setting';

export interface Doc {
  id: string;
  pk: Kind;
  [key: string]: unknown;
}

let container: Container | undefined;

/** Cosmos keys are disabled on the account: we authenticate with the function's managed identity. */
export function items(): Container {
  if (!container) {
    const client = new CosmosClient({ endpoint: config.cosmosEndpoint, aadCredentials: new DefaultAzureCredential() });
    container = client.database(config.cosmosDatabase).container(config.cosmosContainer);
  }
  return container;
}

export async function query<T = Doc>(kind: Kind, where: string, parameters: SqlParameter[] = [], extra = ''): Promise<T[]> {
  const { resources } = await items()
    .items.query<T>(
      { query: `SELECT * FROM c WHERE c.pk = @pk ${where ? `AND (${where})` : ''} ${extra}`, parameters: [{ name: '@pk', value: kind }, ...parameters] },
      { partitionKey: kind },
    )
    .fetchAll();
  return resources;
}

export async function get<T extends ItemDefinition = Doc>(kind: Kind, id: string): Promise<T | undefined> {
  try {
    const { resource } = await items().item(id, kind).read<T>();
    return resource ?? undefined;
  } catch (e) {
    if ((e as { code?: number }).code === 404) return undefined;
    throw e;
  }
}

export async function upsert<T extends Doc>(doc: T): Promise<T> {
  const { resource } = await items().items.upsert<T>(doc);
  return (resource ?? doc) as T;
}

export async function remove(kind: Kind, id: string): Promise<void> {
  await items().item(id, kind).delete();
}

/** Strip Cosmos system fields before sending a document to a browser. */
export const clean = <T extends object>(d: T): T => {
  const o = { ...d } as Record<string, unknown>;
  for (const k of ['_rid', '_self', '_etag', '_attachments', '_ts', 'pk']) delete o[k];
  return o as T;
};
