-- CreateEnum
CREATE TYPE "public"."LinkPrecedence" AS ENUM ('primary', 'secondary');

-- CreateTable
CREATE TABLE "public"."Contact" (
    "id" SERIAL NOT NULL,
    "email" VARCHAR(320),
    "phone" VARCHAR(60),
    "linkPrecedence" "public"."LinkPrecedence" NOT NULL,
    "linkedId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Contact_email_idx" ON "public"."Contact"("email");

-- CreateIndex
CREATE INDEX "Contact_phone_idx" ON "public"."Contact"("phone");

-- CreateIndex
CREATE INDEX "Contact_linkedId_idx" ON "public"."Contact"("linkedId");

-- CreateIndex
CREATE INDEX "Contact_createdAt_idx" ON "public"."Contact"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "uniq_email_phone_pair" ON "public"."Contact"("email", "phone");

-- AddForeignKey
ALTER TABLE "public"."Contact" ADD CONSTRAINT "Contact_linkedId_fkey" FOREIGN KEY ("linkedId") REFERENCES "public"."Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
