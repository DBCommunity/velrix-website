import { brand } from "./brand";

export const faqs: { q: string; a: string }[] = [
  { q: "How long does the battery last?", a: "Flow runs in motion-sensor mode when unplugged, so it only flows when your cat comes close. Battery life depends on how often your cat visits; most households recharge every few weeks. You can also keep it plugged in via USB-C for continuous flow." },
  { q: "How often should I change the filter?", a: "Every 3–4 weeks, or sooner with multiple cats. The Starter Kit includes 7 filters — roughly six months of fresh water." },
  { q: "Is it loud?", a: "Flow uses a low-noise pump designed for bedrooms and small apartments. You'll hear a soft trickle of water." },
  { q: "How do I clean it?", a: "Rinse the bowl and filter housing with warm water and mild soap once a week. The pump unit should be wiped, not submerged — full instructions are in the box." },
  { q: "Will my cat actually use it?", a: "Many cats are naturally drawn to moving water, but every cat is different. Some need a few days to get curious. If yours doesn't take to it, our happy-cat guarantee has you covered." },
  { q: "Is it safe for dogs too?", a: "Yes — Flow works for small dogs as well. For large dogs we recommend refilling more frequently." },
  { q: "When will my order ship?", a: `Orders are processed in ${brand.shipping.processingDays} and delivered in ${brand.shipping.deliveryDays} within the contiguous U.S. You'll get a tracking link by email.` },
  { q: "What's your return policy?", a: `Try it for ${brand.returnWindowDays} days. If it's not right for your cat, contact us for a return. See our Returns page for details.` },
];
