import { pgTable, text, uuid, integer } from 'drizzle-orm/pg-core';

export const files = pgTable('files', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull(),
  size: integer('size').notNull(),
});
