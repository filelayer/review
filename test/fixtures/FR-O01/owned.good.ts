import { pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const uploads = pgTable('uploads', {
  id: uuid('id').primaryKey(),
  storageKey: text('storage_key').notNull(),
  orgId: uuid('org_id').notNull(),
});
