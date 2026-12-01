"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cartKey } from "@/lib/cart-shared";
import { addToCart, coveredBy, useCart, type StoredItem } from "./cart-store";
import { Icon } from "./Icon";

/** "Add to cart" for one set or a whole bundle. Each item can be in the cart only once. */
export function AddToCartButton({
  item,
  className = "btn btn-outline w-full",
  compact = false,
}: {
  item: StoredItem;
  className?: string;
  compact?: boolean;
}) {
  const cart = useCart();
  const inCart = cart.some((i) => cartKey(i) === cartKey(item));
  const cover = coveredBy(cart, item);
  const coveredByBundle = !!cover;
  const [full, setFull] = useState(false);

  if (inCart || coveredByBundle) {
    return (
      <Link
        href="/cart"
        className={`${className} !border-teal/40 !bg-teal-soft !text-teal`}
        title={coveredByBundle ? `Included in the ${cover?.kind === "subject" ? "bundle" : cover?.kind === "combo" ? "combo" : "pack"} in your cart` : "Already in your cart"}
      >
        <Icon name="check" className="h-4 w-4" />
        {compact ? "In cart" : coveredByBundle ? `In cart (${cover?.kind === "subject" ? "bundle" : cover?.kind === "combo" ? "combo" : "pack"})` : "In cart — view"}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={() => setFull(addToCart(item).reason === "full")}
      title={full ? "Your cart is full — check out first" : item.kind === "subject" ? "Add the whole bundle to your cart" : item.kind === "pack" ? "Add this pack to your cart" : "Add this set to your cart"}
      aria-label={item.kind === "subject" ? "Add bundle to cart" : item.kind === "pack" ? "Add pack to cart" : item.kind === "combo" ? "Add combo to cart" : "Add set to cart"}
    >
      <Icon name="cart" className="h-4 w-4" />
      {full ? "Cart full" : compact ? "Add" : "Add to cart"}
    </button>
  );
}

/** Header cart icon with the number of items, plus a short "Added to cart" note. */
export function CartLink() {
  const cart = useCart();
  const pathname = usePathname();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAdded = (e: Event) => {
      const d = (e as CustomEvent<{ kind: string; replaced: number }>).detail;
      setToast(
        d.replaced > 0
          ? `${d.kind === "pack" ? "Pack" : d.kind === "combo" ? "Combo" : "Bundle"} added. ${d.replaced} ${d.replaced === 1 ? "item was" : "items were"} removed — the ${d.kind === "pack" ? "pack" : d.kind === "combo" ? "combo" : "bundle"} already includes ${d.replaced === 1 ? "it" : "them"}.`
          : d.kind === "subject"
            ? "Bundle added to your cart."
            : d.kind === "pack"
              ? "Pack added to your cart."
              : d.kind === "combo"
                ? "Combo added to your cart."
                : "Set added to your cart.",
      );
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 4000);
    };
    window.addEventListener("cbse-cart-added", onAdded);
    return () => {
      window.removeEventListener("cbse-cart-added", onAdded);
      clearTimeout(timer);
    };
  }, []);

  const n = cart.length;
  return (
    <>
      <Link
        href="/cart"
        className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-white transition hover:border-ink ${
          pathname === "/cart" ? "border-ink" : "border-line"
        }`}
        aria-label={n ? `Cart, ${n} ${n === 1 ? "item" : "items"}` : "Cart, empty"}
      >
        <Icon name="cart" className="h-5 w-5" />
        {n > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-bold leading-none text-white">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </Link>
      {toast && pathname !== "/cart" && (
        <div className="fixed inset-x-3 bottom-20 z-[55] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink-deep px-4 py-3 text-sm text-white shadow-xl sm:inset-x-auto sm:right-5" role="status" aria-live="polite">
          <Icon name="checkCircle" className="h-5 w-5 shrink-0 text-gold-bright" />
          <span className="flex-1">{toast}</span>
          <Link href="/cart" className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-gold-bright" onClick={() => setToast(null)}>
            View cart
          </Link>
        </div>
      )}
    </>
  );
}
