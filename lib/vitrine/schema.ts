import { query } from "../db";

let schemaPromise: Promise<void> | null = null;

/** Crée à la demande les tables de la vitrine publique et de la base documentaire. */
export async function ensureVitrineSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_settings (
          user_id text PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
          slug text NOT NULL UNIQUE,
          published boolean NOT NULL DEFAULT false,
          headline text NOT NULL DEFAULT '',
          description text NOT NULL DEFAULT '',
          hours text NOT NULL DEFAULT '',
          zone text NOT NULL DEFAULT '',
          contact_email text NOT NULL DEFAULT '',
          contact_phone text NOT NULL DEFAULT '',
          whatsapp text NOT NULL DEFAULT '',
          chatbot_enabled boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("ALTER TABLE vitrine_settings ADD COLUMN IF NOT EXISTS company_name text NOT NULL DEFAULT ''");
      await query("ALTER TABLE vitrine_settings ADD COLUMN IF NOT EXISTS activity text NOT NULL DEFAULT ''");
      await query("ALTER TABLE vitrine_settings ADD COLUMN IF NOT EXISTS offer text NOT NULL DEFAULT ''");
      await query("ALTER TABLE vitrine_settings ADD COLUMN IF NOT EXISTS value_props text NOT NULL DEFAULT ''");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_services (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          name text NOT NULL,
          description text NOT NULL DEFAULT '',
          price text NOT NULL DEFAULT '',
          duration text NOT NULL DEFAULT '',
          image_url text NOT NULL DEFAULT '',
          sort_order integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_services_user_idx ON vitrine_services (user_id, sort_order, id)");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_documents (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          title text NOT NULL,
          source_type text NOT NULL,
          source_url text NOT NULL DEFAULT '',
          filename text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'ready',
          char_count integer NOT NULL DEFAULT 0,
          chunk_count integer NOT NULL DEFAULT 0,
          error text NOT NULL DEFAULT '',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_documents_user_idx ON vitrine_documents (user_id, id DESC)");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_chunks (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          document_id bigint NOT NULL REFERENCES vitrine_documents(id) ON DELETE CASCADE,
          content text NOT NULL,
          position integer NOT NULL DEFAULT 0,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_chunks_user_idx ON vitrine_chunks (user_id, document_id, position)");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_chat_messages (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          session_id text NOT NULL,
          role text NOT NULL,
          content text NOT NULL,
          sources_json jsonb NOT NULL DEFAULT '[]'::jsonb,
          answered boolean NOT NULL DEFAULT true,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_chat_user_idx ON vitrine_chat_messages (user_id, created_at DESC)");
      await query("CREATE INDEX IF NOT EXISTS vitrine_chat_session_idx ON vitrine_chat_messages (session_id, created_at DESC)");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_requests (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          name text NOT NULL DEFAULT '',
          email text NOT NULL DEFAULT '',
          phone text NOT NULL DEFAULT '',
          message text NOT NULL,
          status text NOT NULL DEFAULT 'nouveau',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_requests_user_idx ON vitrine_requests (user_id, created_at DESC)");
      await query(`
        CREATE TABLE IF NOT EXISTS vitrine_events (
          id bigserial PRIMARY KEY,
          user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
          event_type text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await query("CREATE INDEX IF NOT EXISTS vitrine_events_user_idx ON vitrine_events (user_id, event_type, created_at DESC)");
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
}
