import { Karthik } from "@/components/karthik";
import { NotReady } from "@/components/words";
import { getDashboard } from "@/lib/dashboard";

export const metadata = { title: "Investment head" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getDashboard().catch(() => null);
  return data ? <Karthik initial={data} /> : <NotReady what="The records could not be read" />;
}
