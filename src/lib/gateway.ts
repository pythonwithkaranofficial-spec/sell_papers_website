import "server-only";
import { isCashfreeConfigured } from "./cashfree";

export type Gateway = "cashfree";

/**
 * The shop's payment gateway: Cashfree, when its keys are set. (Razorpay was used earlier and has been removed.)
 * Single-item orders keep Cashfree's order id in orders.razorpay_order_id — the column name is historical.
 */
export function activeGateway(): Gateway | null {
  return isCashfreeConfigured ? "cashfree" : null;
}
