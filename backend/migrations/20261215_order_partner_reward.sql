-- Выполнить до запуска backend с новой моделью. NULL означает «не указано».
BEGIN;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "partnerReward" NUMERIC(12, 2);
COMMIT;
