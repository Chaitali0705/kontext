-- Drift fix: Decision.timeSavedHours has been declared in schema.prisma but was
-- never written by any prior migration (the metrics field predates the migration
-- history). Add it so the database matches the schema. Nullable, so existing rows
-- are unaffected and manual/auto entry is never broken.
ALTER TABLE "Decision" ADD COLUMN "timeSavedHours" INTEGER;
