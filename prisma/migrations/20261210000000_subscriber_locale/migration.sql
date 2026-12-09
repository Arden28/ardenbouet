-- Newsletter subscribers remember the language they signed up in.
ALTER TABLE "Subscriber" ADD COLUMN IF NOT EXISTS "locale" TEXT NOT NULL DEFAULT 'en';
