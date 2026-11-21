-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "notifEmail" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifSms" BOOLEAN NOT NULL DEFAULT true;

