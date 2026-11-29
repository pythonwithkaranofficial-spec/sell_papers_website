import type { Metadata } from "next";
import { CartView } from "@/components/CartView";
import { CouponProvider } from "@/components/Coupon";
import { PaymentMethods } from "@/components/Trust";

export const metadata: Metadata = { title: "Your cart", robots: { index: false, follow: true } };

export default function CartPage() {
  return (
    <CouponProvider>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <p className="eyebrow">Checkout</p>
        <h1 className="font-display mt-2 text-4xl font-semibold">Your cart</h1>
        <p className="mt-2 text-sm text-muted">Pay for all your sets and bundles in one secure payment. Each item can be added once.</p>
        <div className="mt-8">
          <CartView />
        </div>
        <PaymentMethods className="mt-12 justify-center" />
      </div>
    </CouponProvider>
  );
}
