import { z } from 'zod';

export const BACKUP_FILE_NAME = 'varavuselavu-backup.json';
export const BACKUP_PREV_FILE_NAME = 'varavuselavu-backup-prev.json';

// Zod Validation Schema for backup files
export const BackupDataSchema = z
  .object({
    app: z.literal('varavuselavu'),
    schema_version: z.number().int().min(1).max(3),
    exported_at: z.number(),
    categories: z.array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        type: z.enum(['in', 'out']),
        icon: z.string(),
        color: z.string(),
        sort_order: z.number().default(0),
        hidden: z.number().int().min(0).max(1).default(0),
      }),
    ),
    transactions: z.array(
      z.object({
        id: z.number().int().positive().optional(),
        type: z.enum(['in', 'out']),
        amount: z.number().int().positive(),
        category_id: z.number().int().positive(),
        note: z.string().default(''),
        date: z.iso.date(),
        photo_uri: z.string().nullable().optional(),
        created_at: z.number().optional(),
        updated_at: z.number().optional(),
      }),
    ),
    chats: z
      .array(
        z.object({
          id: z.number().int().positive(),
          title: z.string(),
          created_at: z.number(),
          updated_at: z.number(),
        }),
      )
      .default([]),
    messages: z
      .array(
        z.object({
          id: z.number().int().positive().optional(),
          chat_id: z.number().int().positive(),
          role: z.enum(['user', 'assistant']),
          content: z.string(),
          chart_json: z.string().nullable().optional(),
          created_at: z.number(),
        }),
      )
      .default([]),
    settings: z.object({ theme: z.string().optional() }).optional(),
    actions: z
      .array(
        z.strictObject({
          message_id: z.number().int().positive(),
          id: z.number().int().positive(),
          state: z.enum(['pending', 'committed', 'cancelled', 'reversed', 'archived']),
          kind: z.enum(['create', 'delete', 'update']),
        }),
      )
      .max(100)
      .optional(),
    photos: z.record(z.string(), z.string().regex(/^[A-Za-z0-9+/]+=*$/)).optional(),
  })
  .refine((b) => {
    const cats = new Map(b.categories.map((c) => [c.id, c.type]));
    const chats = new Set(b.chats.map((c) => c.id));
    const messages = new Set(b.messages.map((m) => m.id));
    const unique = (rows: { id?: number }[]) => {
      const ids = rows.map((r) => r.id).filter((n) => n !== undefined);
      return new Set(ids).size === ids.length;
    };
    return (
      [b.categories, b.transactions, b.chats, b.messages].every(unique) &&
      b.transactions.every(
        (t) =>
          cats.get(t.category_id) === t.type &&
          (!t.photo_uri ||
            (/^file:\/\/[^?#]+\/memories\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(t.photo_uri) &&
              !t.photo_uri.includes('..'))),
      ) &&
      b.messages.every((m) => chats.has(m.chat_id)) &&
      (!b.actions || b.actions.every((a) => messages.has(a.message_id)))
    );
  }, 'Invalid identifier, reference or photo path');

export type BackupData = z.infer<typeof BackupDataSchema>;
