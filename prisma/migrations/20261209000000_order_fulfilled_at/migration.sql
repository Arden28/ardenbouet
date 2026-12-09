-- Orders remember when their receipt was sent (idempotent fulfillment).
-- "Order" was created with db push, not a migration: on a fresh database it does not exist yet and db push adds the column.
ALTER TABLE IF EXISTS "Order" ADD COLUMN IF NOT EXISTS "fulfilledAt" TIMESTAMP(3);
