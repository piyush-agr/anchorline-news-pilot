import { Landing } from "@/components/landing";
import { NotReady } from "@/components/words";
import { getDashboard } from "@/lib/dashboard";

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getDashboard().catch(() => null);
  return data ? <Landing initial={data} /> : <NotReady what="The records could not be read" />;
}
