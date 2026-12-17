-- CreateIndex
CREATE INDEX "Audit_businessId_branchId_at_idx" ON "Audit"("businessId", "branchId", "at");

-- CreateIndex
CREATE INDEX "PlaySession_businessId_branchId_startedAt_idx" ON "PlaySession"("businessId", "branchId", "startedAt");

-- CreateIndex
CREATE INDEX "PlaySession_businessId_branchId_stoppedAt_idx" ON "PlaySession"("businessId", "branchId", "stoppedAt");

-- CreateIndex
CREATE INDEX "Receipt_businessId_branchId_issuedAt_idx" ON "Receipt"("businessId", "branchId", "issuedAt");

-- CreateIndex
CREATE INDEX "Receipt_businessId_branchId_refundedAt_idx" ON "Receipt"("businessId", "branchId", "refundedAt");

