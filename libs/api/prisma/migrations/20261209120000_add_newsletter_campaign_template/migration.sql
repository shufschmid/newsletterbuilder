-- AlterTable
ALTER TABLE "newsletter_campaigns" ADD COLUMN     "template" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "newsletter_campaigns_template_modifiedAt_idx" ON "newsletter_campaigns"("template", "modifiedAt" DESC);
