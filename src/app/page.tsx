import { redirect } from "next/navigation";

/** The overview dashboard arrives with reports; until then, start at accounts. */
export default function Home() {
  redirect("/accounts");
}
