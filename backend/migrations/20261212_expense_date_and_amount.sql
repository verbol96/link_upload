-- Выполнить вручную после резервного копирования и согласования, ДО запуска обновлённого backend.
-- Дата старых расходов сохраняется как календарный день создания по времени Минска.
-- FLOAT переводится в NUMERIC(12,2) с округлением до копеек. Журнал и заказы не удаляются.
BEGIN;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM expenses
        WHERE amount::text IN ('NaN', 'Infinity', '-Infinity') OR amount <= 0
            OR amount::numeric > 9999999999.99 OR ROUND(amount::numeric, 2) <= 0
    ) THEN
        RAISE EXCEPTION 'Есть некорректные суммы расходов. Проверьте их отдельно до миграции.';
    END IF;
END $$;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS "expenseDate" DATE;
UPDATE expenses
SET "expenseDate" = ("createdAt" AT TIME ZONE 'Europe/Minsk')::date
WHERE "expenseDate" IS NULL;
ALTER TABLE expenses ALTER COLUMN "expenseDate" SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Minsk')::date;
ALTER TABLE expenses ALTER COLUMN "expenseDate" SET NOT NULL;
ALTER TABLE expenses ALTER COLUMN amount TYPE NUMERIC(12,2) USING ROUND(amount::numeric, 2);
CREATE INDEX IF NOT EXISTS expenses_expense_date_idx ON expenses ("expenseDate");

COMMIT;
