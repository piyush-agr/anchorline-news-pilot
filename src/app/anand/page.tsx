import { Anand } from "@/components/anand";
import { NotReady } from "@/components/words";
import { getDashboard } from "@/lib/dashboard";

export const metadata = { title: "Owner" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getDashboard().catch(() => null);
  return data ? <Anand initial={data} /> : <NotReady what="The records could not be read" />;
}
