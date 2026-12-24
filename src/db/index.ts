import * as SQLite from 'expo-sqlite';
import { CURRENT_SCHEMA_VERSION, SCHEMA_V1_STATEMENTS } from './schema';
import { DEFAULT_CATEGORIES } from '../constants';

const DB_NAME = 'varavuselavu.db';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Gets or initializes the SQLite database instance.
 */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync(DB_NAME);

    // Enforce WAL mode and foreign keys on open
    await db.execAsync('PRAGMA journal_mode = WAL;');
    await db.execAsync('PRAGMA foreign_keys = ON;');

    await runMigrations(db);

    dbInstance = db;
    return db;
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

/**
 * Runs sequential transactional migrations using PRAGMA user_version.
 */
export async function runMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion > CURRENT_SCHEMA_VERSION) throw Error('Database requires a newer app');
  if (currentVersion < 1) {
    // Migration v1
    await db.withTransactionAsync(async () => {
      for (const statement of SCHEMA_V1_STATEMENTS) {
        await db.execAsync(statement);
      }
      await seedDefaultCategories(db);
      await db.execAsync(`PRAGMA user_version = 1;`);
    });
  }

  if (currentVersion < 2) {
    // Migration v2: add optional memory photo_uri column on transactions
    await db.withTransactionAsync(async () => {
      const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(transactions);');
      const hasPhotoUri = columns.some((c) => c.name === 'photo_uri');
      if (!hasPhotoUri) {
        await db.execAsync('ALTER TABLE transactions ADD COLUMN photo_uri TEXT;');
      }
      await db.execAsync(`PRAGMA user_version = 2;`);
    });
  }
  if (currentVersion < 3)
    await db.withTransactionAsync(async () => {
      await db.execAsync(`CREATE TABLE panda_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER UNIQUE NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      state TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE TABLE retired_photos(uri TEXT PRIMARY KEY);
    CREATE TRIGGER retire_panda_photo AFTER DELETE ON panda_actions
    WHEN OLD.state='committed' AND json_extract(OLD.payload,'$.kind')='delete'
    BEGIN
      INSERT OR IGNORE INTO retired_photos(uri)
      SELECT json_extract(OLD.payload,'$.before[0].photo_uri')
      WHERE json_extract(OLD.payload,'$.before[0].photo_uri') IS NOT NULL;
    END;
    PRAGMA user_version = 3;`);
    });
}

/**
 * Seeds default categories if categories table is empty.
 */
async function seedDefaultCategories(db: SQLite.SQLiteDatabase): Promise<void> {
  const existingCount = await db.getFirstAsync<{ count: number }>(
    'SELECT COUNT(*) as count FROM categories;',
  );

  if ((existingCount?.count ?? 0) === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await db.runAsync(
        `INSERT OR IGNORE INTO categories (name, type, icon, color, sort_order, hidden)
         VALUES (?, ?, ?, ?, ?, 0);`,
        cat.name,
        cat.type,
        cat.icon,
        cat.color,
        cat.sortOrder,
      );
    }
  }
}
