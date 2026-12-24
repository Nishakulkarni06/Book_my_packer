import { PrismaClient, SubscriptionStatus } from "@prisma/client";

const prisma = new PrismaClient();

function currentCycleMonth(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

const SERVICES = [
  {
    code: "SERVICE_1",
    name: "Service 1",
    description: "Home relocation & local shifting service package.",
  },
  {
    code: "SERVICE_2",
    name: "Service 2",
    description: "Commercial office & equipment moving service package.",
  },
  {
    code: "SERVICE_3",
    name: "Service 3",
    description: "Intercity vehicle transport & secure warehousing package.",
  },
] as const;

const PROVIDERS = [
  {
    code: "PROVIDER_1",
    name: "Provider 1",
    email: "provider1@prowider.example",
    services: ["SERVICE_1", "SERVICE_3"],
  },
  {
    code: "PROVIDER_2",
    name: "Provider 2",
    email: "provider2@prowider.example",
    services: ["SERVICE_1", "SERVICE_3"],
  },
  {
    code: "PROVIDER_3",
    name: "Provider 3",
    email: "provider3@prowider.example",
    services: ["SERVICE_1", "SERVICE_3"],
  },
  {
    code: "PROVIDER_4",
    name: "Provider 4",
    email: "provider4@prowider.example",
    services: ["SERVICE_1", "SERVICE_3"],
  },
  {
    code: "PROVIDER_5",
    name: "Provider 5",
    email: "provider5@prowider.example",
    services: ["SERVICE_2", "SERVICE_3"],
  },
  {
    code: "PROVIDER_6",
    name: "Provider 6",
    email: "provider6@prowider.example",
    services: ["SERVICE_2", "SERVICE_3"],
  },
  {
    code: "PROVIDER_7",
    name: "Provider 7",
    email: "provider7@prowider.example",
    services: ["SERVICE_2", "SERVICE_3"],
  },
  {
    code: "PROVIDER_8",
    name: "Provider 8",
    email: "provider8@prowider.example",
    services: ["SERVICE_2", "SERVICE_3"],
  },
] as const;

const ALLOCATION_RULES = [
  {
    serviceCode: "SERVICE_1",
    requiredTotal: 3,
    mandatoryProviderCodes: ["PROVIDER_1"],
    rotatingProviderCodes: ["PROVIDER_2", "PROVIDER_3", "PROVIDER_4"],
  },
  {
    serviceCode: "SERVICE_2",
    requiredTotal: 3,
    mandatoryProviderCodes: ["PROVIDER_5"],
    rotatingProviderCodes: ["PROVIDER_6", "PROVIDER_7", "PROVIDER_8"],
  },
  {
    serviceCode: "SERVICE_3",
    requiredTotal: 3,
    mandatoryProviderCodes: ["PROVIDER_1", "PROVIDER_4"],
    rotatingProviderCodes: [
      "PROVIDER_2",
      "PROVIDER_3",
      "PROVIDER_5",
      "PROVIDER_6",
      "PROVIDER_7",
      "PROVIDER_8",
    ],
  },
] as const;

async function main() {
  const cycleMonth = currentCycleMonth();
  console.log(`Seeding Prowider database (cycle ${cycleMonth})...`);

  // 1. Upsert services
  const serviceMap = new Map<string, string>();
  for (const svc of SERVICES) {
    const record = await prisma.service.upsert({
      where: { code: svc.code },
      update: { name: svc.name, description: svc.description },
      create: {
        code: svc.code,
        name: svc.name,
        description: svc.description,
      },
    });
    serviceMap.set(svc.code, record.id);
  }

  // 2. Upsert providers (idempotent: preserves existing quota usage & active state on re-seed)
  const providerMap = new Map<string, string>();
  for (const prov of PROVIDERS) {
    const record = await prisma.provider.upsert({
      where: { code: prov.code },
      update: {
        name: prov.name,
        email: prov.email,
      },
      create: {
        code: prov.code,
        name: prov.name,
        email: prov.email,
        isActive: true,
        monthlyQuota: 10,
        usedQuota: 0,
        quotaCycleMonth: cycleMonth,
        subscriptionStatus: SubscriptionStatus.ACTIVE,
      },
    });
    providerMap.set(prov.code, record.id);
  }

  // 3. Ensure provider <-> service mappings exist
  for (const prov of PROVIDERS) {
    const providerId = providerMap.get(prov.code)!;
    for (const serviceCode of prov.services) {
      const serviceId = serviceMap.get(serviceCode)!;
      await prisma.providerService.upsert({
        where: {
          unique_provider_service: {
            providerId,
            serviceId,
          },
        },
        update: {},
        create: {
          providerId,
          serviceId,
        },
      });
    }
  }

  // 4. Upsert allocation rules (preserves rotationCursor on re-seed!)
  for (const rule of ALLOCATION_RULES) {
    const serviceId = serviceMap.get(rule.serviceCode)!;
    await prisma.allocationRule.upsert({
      where: { serviceId },
      update: {
        requiredTotal: rule.requiredTotal,
        mandatoryProviderCodes: [...rule.mandatoryProviderCodes],
        rotatingProviderCodes: [...rule.rotatingProviderCodes],
      },
      create: {
        serviceId,
        requiredTotal: rule.requiredTotal,
        mandatoryProviderCodes: [...rule.mandatoryProviderCodes],
        rotatingProviderCodes: [...rule.rotatingProviderCodes],
        rotationCursor: 0,
      },
    });
  }

  // 5. Apply PostgreSQL CHECK constraints safely (idempotent)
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
    END $$;
  `);

  console.log("Seed complete: 3 services, 8 providers, mappings, allocation rules, and CHECK constraints ensured.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
