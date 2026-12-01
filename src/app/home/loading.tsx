import { ListSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div className="app">
      <main className="app-main">
        <ListSkeleton />
      </main>
    </div>
  );
}
