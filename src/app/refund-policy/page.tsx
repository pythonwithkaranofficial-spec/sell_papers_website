import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { site } from "@/lib/site";

export const metadata: Metadata = { title: "Refund & Cancellation Policy" };

export default function Refund() {
  return (
    <LegalPage title="Refund & Cancellation Policy" updated="29 November 2026">
      <div className="rounded-2xl border border-line bg-gold-soft p-5">
        <p className="!m-0 font-semibold !text-ink">All sales are final.</p>
        <p className="!mb-0">
          Our products are digital files that are delivered instantly. Once your payment is successful, the order cannot be cancelled
          or refunded — whether or not you have downloaded the files. Please check the class, subject, set number and price carefully
          before you pay.
        </p>
      </div>

      <h2>Why we do not offer refunds</h2>
      <p>
        A digital file cannot be returned. Once a paper has been delivered to your account it can be downloaded, copied and printed, so
        we are unable to take it back. For this reason, change of mind, buying the wrong class, subject or set by mistake, not needing
        the paper any more, or any similar reason are <strong>not</strong> grounds for a refund.
      </p>

      <h2>Cancellation</h2>
      <p>
        You can cancel only <em>before</em> paying, by closing the payment window. After a successful payment the order is complete and
        cannot be cancelled.
      </p>

      <h2>The only exceptions — payment or delivery problems</h2>
      <p>We will always fix these first. A refund is given only if we cannot fix the problem:</p>
      <ul>
        <li>
          <strong>Charged but not delivered:</strong> the payment succeeded but the papers did not appear in{" "}
          <Link href="/account">My papers</Link>, and we cannot deliver them within 48 hours of you contacting us.
        </li>
        <li>
          <strong>Charged twice:</strong> you were charged more than once for the same product. The extra payment is refunded.
        </li>
        <li>
          <strong>Faulty file:</strong> a file is corrupted or will not open, and we cannot give you a working replacement within 72 hours
          of you contacting us.
        </li>
      </ul>

      <h2>Failed or unfinished payments</h2>
      <p>
        A payment that fails or is not completed is not a purchase, and we do not receive that money. If an amount was deducted from
        your account, it is reversed automatically by your bank, UPI app or the payment gateway, usually within 5–7 working days. As we
        never receive these amounts, we cannot refund them ourselves. If the money has not come back within 7 working days, please
        contact your bank or UPI app with the transaction reference. We are happy to share the payment details from our side to help —
        write to us at {site.supportEmail}.
      </p>

      <h2>How to report a problem</h2>
      <p>
        Email {site.supportEmail} within 7 days of the payment, with the email address of your account and the payment / transaction ID.
        Where a refund is approved under the exceptions above, it is credited to the original payment method within 5–7 working days.
      </p>
    </LegalPage>
  );
}
