import { brand } from "@/lib/brand";
export const metadata = { title: "Privacy policy" };
export default function Privacy() {
  return (
    <div className="wrap prose">
      <h1>Privacy policy</h1>
      <p className="note">Draft — must be reviewed (incl. CCPA/CPRA and other U.S. state privacy laws) before launch.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Order details: name, email, phone, shipping address and what you bought.</li>
        <li>Payment is processed by Stripe. We never see or store your full card number.</li>
        <li>Basic site analytics (pages visited, device type) to improve the store.</li>
        <li>Messages you send to support.</li>
      </ul>
      <h2>How we use it</h2>
      <p>To fulfill and ship your order, provide support, prevent fraud and — only if you opt in — send marketing emails. You can unsubscribe from marketing at any time.</p>
      <h2>Who we share it with</h2>
      <p>Only service providers needed to run the store: payment processing (Stripe), fulfillment and shipping partners, email delivery, hosting and analytics. We do not sell your personal information.</p>
      <h2>Your rights</h2>
      <p>You can ask us to access, correct or delete your personal information by emailing {brand.supportEmail}. Depending on your state, you may have additional rights; we will honor them.</p>
      <h2>Retention</h2><p>We keep order records as long as required for tax and accounting purposes, and other data only as long as needed.</p>
      <h2>Contact</h2><p>{brand.supportEmail}</p>
    </div>
  );
}
