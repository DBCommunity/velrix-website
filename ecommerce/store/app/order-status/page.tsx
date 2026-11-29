import { OrderStatusForm } from "@/components/Forms";
export const metadata = { title: "Order status" };
export default function OrderStatus() {
  return (
    <div className="wrap prose">
      <h1>Track your order</h1>
      <p>Enter the order number from your confirmation email and the email address you used at checkout.</p>
      <OrderStatusForm />
    </div>
  );
}
