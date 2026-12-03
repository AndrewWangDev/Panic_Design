-- CreateIndex for ChaosLog 180-day retention batch cleanup (PD-F08a)
CREATE INDEX IF NOT EXISTS "ChaosLog_executedAt_idx" ON "ChaosLog"("executedAt");
