-- Run once against your Neon/Vercel Postgres database.
-- psql "$DATABASE_URL" -f src/lib/schema.sql

CREATE TABLE IF NOT EXISTS subscribers (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','unsubscribed')),
  unsubscribe_token TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent backfill for existing tables
ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS unsubscribe_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscribers_token ON subscribers (unsubscribe_token);

CREATE TABLE IF NOT EXISTS newsletter_posts (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  cover_image_url TEXT,
  sent_at TIMESTAMPTZ,
  recipients_count INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent column add for already-existing tables
ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

CREATE TABLE IF NOT EXISTS admin_codes (
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (email, created_at)
);

CREATE INDEX IF NOT EXISTS idx_admin_codes_email_expires
  ON admin_codes (email, expires_at DESC);

-- Ajustes editables desde /admin (p. ej. el mensaje de bienvenida).
-- La app también la crea sola la primera vez que se guarda.
CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Nombre y apellidos del suscriptor (los pide el formulario desde el 18-nov-2026).
ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS last_name TEXT;

-- Newsletter programada (9-dic-2026): hora de envío y «reserva» del envío.
ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS sending_started_at TIMESTAMPTZ;

-- Bienvenida programada (9-dic-2026): versiones que pasan a ser la bienvenida desde starts_at.
CREATE TABLE IF NOT EXISTS welcome_schedule (
  id SERIAL PRIMARY KEY,
  starts_at TIMESTAMPTZ NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  applied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Registro por destinatario (15-dic-2026): los envíos cortados a medias se retoman sin repetir.
CREATE TABLE IF NOT EXISTS newsletter_deliveries (
  post_id INTEGER NOT NULL,
  email TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  tries INTEGER NOT NULL DEFAULT 1,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, email)
);
ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS delivery_log BOOLEAN NOT NULL DEFAULT false;

-- Medición anónima de la newsletter (31-dic-2026): ver src/lib/newsletter-stats.ts
ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS tracked BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS newsletter_events (
  post_id INTEGER NOT NULL,
  reader TEXT NOT NULL,
  kind TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, reader, kind, link)
);
