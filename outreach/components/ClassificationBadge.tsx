import {
  CLASSIFICATION_COLORS,
  CLASSIFICATION_LABELS,
  type ContactClassification,
} from "@/lib/services/compliance/contact-classifier";

export function ClassificationBadge({ value, title }: { value: ContactClassification; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CLASSIFICATION_COLORS[value]}`}
    >
      {CLASSIFICATION_LABELS[value]}
    </span>
  );
}
