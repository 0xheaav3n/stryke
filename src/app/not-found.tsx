import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <EmptyState icon={<SearchX className="size-4" />} title="Page ou match introuvable" className="mt-10">
      <Link href="/" className="text-ink-2 underline underline-offset-4">Retour au Dashboard</Link>
    </EmptyState>
  );
}
