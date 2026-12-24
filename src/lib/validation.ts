import { z } from "zod";
import { normalizeMobile } from "./utils";

export const SERVICE_CODES = ["SERVICE_1", "SERVICE_2", "SERVICE_3"] as const;
export const PROVIDER_CODES = [
  "PROVIDER_1",
  "PROVIDER_2",
  "PROVIDER_3",
  "PROVIDER_4",
  "PROVIDER_5",
  "PROVIDER_6",
  "PROVIDER_7",
  "PROVIDER_8",
] as const;

export const createLeadSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(100, "Customer name must be under 100 characters."),
  mobile: z
    .string()
    .trim()
    .transform((val) => normalizeMobile(val))
    .refine((val) => /^[6-9]\d{9}$|^\d{10}$/.test(val), {
      message: "Enter a valid 10-digit mobile number.",
    }),
  city: z
    .string()
    .trim()
    .min(2, "City must be at least 2 characters.")
    .max(80, "City must be under 80 characters."),
  serviceCode: z.enum(SERVICE_CODES, {
    errorMap: () => ({ message: "Please select a service (Service 1, Service 2, or Service 3)." }),
  }),
  description: z
    .string()
    .trim()
    .min(10, "Please describe the requirement (at least 10 characters).")
    .max(1000, "Description must be under 1000 characters."),
  simulateNotificationFailure: z.boolean().optional(),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const subscribeSchema = z.object({
  providerCode: z.enum(PROVIDER_CODES, {
    errorMap: () => ({ message: "Select a valid provider (PROVIDER_1 to PROVIDER_8)." }),
  }),
  planName: z.string().trim().min(3).max(120).optional(),
  amountInPaise: z.number().int().min(100).max(100_000_000).optional(),
});

export const webhookEventSchema = z.object({
  eventId: z.string().trim().min(3).max(160),
  eventType: z.enum(["payment.succeeded", "payment.failed"]),
  orderReference: z.string().trim().min(3).max(160),
  gatewayPaymentId: z.string().trim().min(3).max(160).optional(),
  amountInPaise: z.number().int().positive().optional(),
  currency: z.string().trim().length(3).optional(),
  failureReason: z.string().trim().max(300).optional(),
  timestamp: z.string().optional(),
});

export type WebhookEventPayload = z.infer<typeof webhookEventSchema>;

export const simulateBatchSchema = z.object({
  count: z.number().int().min(1).max(25),
  serviceCode: z.enum(["RANDOM", ...SERVICE_CODES]).default("RANDOM"),
  simulateNotificationFailure: z.boolean().optional().default(false),
});

export const simulateWebhookActionSchema = z.object({
  action: z.enum(["SUCCESS", "FAILED", "DUPLICATE", "INVALID_SIGNATURE"]),
  providerCode: z.enum(PROVIDER_CODES).optional(),
  orderReference: z.string().trim().optional(),
  eventId: z.string().trim().optional(),
});

export const toggleProviderSchema = z.object({
  providerCode: z.enum(PROVIDER_CODES),
  isActive: z.boolean(),
});
