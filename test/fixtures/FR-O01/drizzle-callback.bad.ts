import { pgTable } from 'drizzle-orm/pg-core';

export const files = pgTable('files', (t) => ({
  id: t.uuid().primaryKey().defaultRandom(),
  key: t.text('key').notNull(),
  size: t.integer().notNull(),
}));
