-- Выполнить до запуска backend с новой моделью. Существующие даты не заполняются.
BEGIN;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastSettlementDate" DATE;
COMMIT;
