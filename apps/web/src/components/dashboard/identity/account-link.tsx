import { Link } from "@/i18n/navigation";

/** Name of an account, opening its page. */
export function AccountLink({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <Link href={`/dashboard/accounts/${id}`} className="font-medium underline-offset-4 hover:underline active:opacity-60">
      {children}
    </Link>
  );
}
