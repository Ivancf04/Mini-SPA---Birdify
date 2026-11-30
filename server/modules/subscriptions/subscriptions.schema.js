import { z } from "zod";

export const checkoutBodySchema = z.object({
  planId: z.enum(["premium_monthly", "premium_yearly"]),
  card: z.object({
    holderName: z.string().trim().min(2, "Ingresa el nombre del titular."),
    number: z.string().min(13).max(25),
    expMonth: z.coerce.number().int().min(1).max(12),
    expYear: z.coerce.number().int().min(24).max(2100),
    cvc: z.string().trim().min(3).max(4),
  }),
});

export const cancelBodySchema = z.object({
  immediate: z.boolean().optional().default(false),
});
