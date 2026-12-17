-- 20261217100000_website_cms gave these columns database defaults that
-- schema.prisma does not declare (Prisma supplies the uuid and @updatedAt
-- itself), so `prisma migrate diff` reported drift. Drop them to match the
-- schema, as every other table here is. No data changes.
ALTER TABLE "site_settings" ALTER COLUMN "updated_at" DROP DEFAULT;
ALTER TABLE "website_inquiries" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "website_inquiries" ALTER COLUMN "updated_at" DROP DEFAULT;
