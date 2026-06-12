-- AlterTable
ALTER TABLE "household_members" ADD COLUMN     "birthday" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "role" TEXT;

-- AlterTable
ALTER TABLE "vendors" ADD COLUMN     "preferred" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "household_profile" (
    "id" TEXT NOT NULL DEFAULT 'household',
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "zip" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "household_profile_pkey" PRIMARY KEY ("id")
);
