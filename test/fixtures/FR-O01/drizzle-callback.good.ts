import { pgTable } from 'drizzle-orm/pg-core';

export const attachments = pgTable('attachments', (t) => ({
  id: t.uuid().primaryKey().defaultRandom(),
  storageKey: t.text('storage_key').notNull(),
  workspaceId: t.uuid('workspace_id').notNull(),
}));
