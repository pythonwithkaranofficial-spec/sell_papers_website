"use client";
import { usePathname } from "next/navigation";
import { site, whatsappLink } from "@/lib/site";

/** Floating "Chat on WhatsApp" button, bottom-right on every page (not in the admin panel or while paying). */
export function WhatsAppButton() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin") || !/\d{10}/.test(site.supportPhone.replace(/\D/g, ""))) return null;
  const text = `Hi! I have a question about ${site.name}${pathname && pathname !== "/" ? ` (page: ${site.url}${pathname})` : ""}.`;
  return (
    <a
      href={whatsappLink(text)}
      target="_blank"
      rel="noopener noreferrer"
      className="group fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full bg-[#25d366] p-3 text-white shadow-lg shadow-black/20 transition hover:bg-[#1ebe5a] sm:bottom-5 sm:right-5 sm:px-4"
      aria-label="Chat with us on WhatsApp"
      title="Chat with us on WhatsApp"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
        <path d="M12 2.2a9.8 9.8 0 0 0-8.4 14.8L2.3 21.8l4.9-1.3A9.8 9.8 0 1 0 12 2.2zm0 17.8a8 8 0 0 1-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.7-1.7c-.2-.4-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3z" />
      </svg>
      <span className="hidden text-sm font-semibold sm:inline">Chat on WhatsApp</span>
    </a>
  );
}
