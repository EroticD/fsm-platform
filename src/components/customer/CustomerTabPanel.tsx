import SectionCard from "@/components/SectionCard";

/** Felles fane-innpakning med tittel og beskrivelse. */
export default function CustomerTabPanel({
  title,
  description,
  children,
}: {
  title: React.ReactNode;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <SectionCard
      title={<span className="flex min-w-0 items-center gap-2">{title}</span>}
      description={description}
    >
      <div className="space-y-4">{children}</div>
    </SectionCard>
  );
}
