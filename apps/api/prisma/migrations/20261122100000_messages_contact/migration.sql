-- CreateTable
CREATE TABLE "messages_contact" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "sujet" TEXT,
    "message" TEXT NOT NULL,
    "luLe" TIMESTAMP(3),
    "archiveLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_contact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "messages_contact_archiveLe_creeLe_idx" ON "messages_contact"("archiveLe", "creeLe");

-- CreateIndex
CREATE INDEX "messages_contact_luLe_idx" ON "messages_contact"("luLe");

