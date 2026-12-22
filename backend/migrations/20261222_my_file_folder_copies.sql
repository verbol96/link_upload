ALTER TABLE "myFileFolders"
    ADD COLUMN IF NOT EXISTS copies integer NOT NULL DEFAULT 1
        CHECK (copies BETWEEN 1 AND 999);
