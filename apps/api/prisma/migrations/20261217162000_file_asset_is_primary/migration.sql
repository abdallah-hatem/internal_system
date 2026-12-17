-- Add is_primary flag to file_assets so partners can choose a product's main photo
ALTER TABLE "file_assets" ADD COLUMN "is_primary" BOOLEAN NOT NULL DEFAULT false;
