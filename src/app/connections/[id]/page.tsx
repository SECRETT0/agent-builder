import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader } from "@/components/page-header";
import { ConnectionForm } from "../connection-form";

export const dynamic = "force-dynamic";

export default async function EditConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const connection = repo.getConnection(getDb(), id);
  if (!connection) notFound();
  return (
    <>
      <PageHeader title={`Edit ${connection.name}`} intro="Saving drops any running server process for this connection; the next chat or Test reconnects." />
      <div className="max-w-xl"><ConnectionForm connection={connection} /></div>
    </>
  );
}
