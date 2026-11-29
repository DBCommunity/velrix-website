import { ContactForm } from "@/components/Forms";
import { brand } from "@/lib/brand";
export const metadata = { title: "Contact" };
export default function Contact() {
  return (
    <div className="wrap prose">
      <h1>Contact us</h1>
      <p>We&apos;re a small team and we read every message. Email <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> or use the form below. We reply within one business day (Mon–Fri).</p>
      <ContactForm />
    </div>
  );
}
