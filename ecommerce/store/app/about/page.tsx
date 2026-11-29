import { brand } from "@/lib/brand";
export const metadata = { title: "Our story" };
export default function About() {
  return (
    <div className="wrap prose">
      <h1>Our story</h1>
      <p>{brand.name} started with a simple observation: cats ignore the water bowl, then drink from the dripping faucet. They like water that moves, and they like it where <em>they</em> spend time — not wherever the nearest outlet happens to be.</p>
      <p>Most fountains solve the first problem and create a new one: a cord across the floor. So we built around a cordless fountain that runs on a rechargeable battery and only flows when your cat comes close.</p>
      <h2>What we care about</h2>
      <ul>
        <li><strong>Honest products.</strong> We describe what our products do — no miracle claims.</li>
        <li><strong>Easy care.</strong> If it&apos;s a hassle to clean, it won&apos;t get cleaned. We design for real routines.</li>
        <li><strong>Real support.</strong> Questions go to real people. Email {brand.supportEmail} anytime.</li>
      </ul>
    </div>
  );
}
