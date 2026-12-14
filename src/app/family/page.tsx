import { Family } from "@/components/family";
import { NotReady } from "@/components/words";
import { getDashboard } from "@/lib/dashboard";

export const metadata = { title: "Family" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getDashboard().catch(() => null);
  return data ? <Family initial={data} /> : <NotReady what="The records could not be read" />;
}
