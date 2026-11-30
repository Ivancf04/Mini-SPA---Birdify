import crypto from "node:crypto";
import { badRequest, paymentRequired } from "../../lib/httpError.js";

/**
 * Isolated simulated payment gateway adapter.
 * Test cards:
 * - 4242 4242 4242 4242 (or any non-declined valid 16-digit card): Approved
 * - 4000 0000 0000 0002 (or ending in 0002): Declined (insufficient funds / issuer decline)
 * - 4000 0000 0000 9995: Declined (fraud check)
 */
export function createPaymentSimulator() {
  function charge(card, plan) {
    const digits = String(card?.number || "").replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19) {
      throw badRequest("INVALID_CARD_NUMBER", "El número de tarjeta debe contener entre 13 y 19 dígitos.");
    }

    const expMonth = Number(card?.expMonth);
    const expYear = Number(card?.expYear) < 100 ? 2000 + Number(card?.expYear) : Number(card?.expYear);
    const now = new Date();
    if (
      !Number.isInteger(expMonth) ||
      expMonth < 1 ||
      expMonth > 12 ||
      !Number.isInteger(expYear) ||
      expYear < now.getFullYear() ||
      (expYear === now.getFullYear() && expMonth < now.getMonth() + 1)
    ) {
      throw paymentRequired("CARD_EXPIRED", "La tarjeta ingresada está vencida o la fecha es inválida.");
    }

    const cvc = String(card?.cvc || "").trim();
    if (!/^\d{3,4}$/.test(cvc)) {
      throw badRequest("INVALID_CVC", "El código de seguridad (CVC) debe tener 3 o 4 dígitos.");
    }

    if (digits.endsWith("0002") || digits.endsWith("9995")) {
      throw paymentRequired(
        "PAYMENT_DECLINED",
        "El cargo simulado fue rechazado por el banco emisor (tarjeta de prueba de rechazo)."
      );
    }

    const brand = digits.startsWith("4") ? "visa" : digits.startsWith("5") ? "mastercard" : "card";
    return {
      approved: true,
      paymentRef: `SIM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      amountCents: plan.price_cents,
      currency: plan.currency,
      brand,
      last4: digits.slice(-4),
      processedAt: now.toISOString(),
    };
  }

  return { charge };
}
