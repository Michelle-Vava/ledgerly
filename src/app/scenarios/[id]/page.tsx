import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ScenarioWorkbench } from "@/components/scenario-workbench";
import { getScenarioEditView } from "@/server/queries";

export const metadata: Metadata = { title: "Scenario" };

export default function ScenarioPage({ params }: PageProps<"/scenarios/[id]">) {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/scenarios" className="text-sm text-neutral-500 hover:underline">
        ← All scenarios
      </Link>
      <Suspense fallback={<div className="h-[40rem] animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Scenario params={params} />
      </Suspense>
    </div>
  );
}

async function Scenario({ params }: Pick<PageProps<"/scenarios/[id]">, "params">) {
  const { id } = await params;
  const view = await getScenarioEditView(id);
  if (!view) notFound();
  return <ScenarioWorkbench key={id} baseline={view.baseline} scenario={view.scenario} canWrite={view.canWrite} />;
}
