import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'providers_used_quota_bounds'
      ) THEN
        ALTER TABLE "providers"
        ADD CONSTRAINT "providers_used_quota_bounds"
        CHECK ("usedQuota" >= 0 AND "usedQuota" <= "monthlyQuota");
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'providers_monthly_quota_positive'
      ) THEN
        ALTER TABLE "providers"
        ADD CONSTRAINT "providers_monthly_quota_positive"
        CHECK ("monthlyQuota" > 0);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'allocation_rules_cursor_non_negative'
      ) THEN
        ALTER TABLE "allocation_rules"
        ADD CONSTRAINT "allocation_rules_cursor_non_negative"
        CHECK ("rotationCursor" >= 0);
      END IF;
    END $$;
  `);

  console.log("PostgreSQL CHECK constraints verified/applied.");
}

main()
  .catch((err) => {
    console.error("Failed to apply constraints:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
