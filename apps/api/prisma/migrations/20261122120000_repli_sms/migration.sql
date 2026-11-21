-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "repliSmsLe" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "notifications_luLe_repliSmsLe_creeLe_idx" ON "notifications"("luLe", "repliSmsLe", "creeLe");

