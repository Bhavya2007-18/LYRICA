import { Suspense } from "react";
import { VisualizerWorkspace } from "@/features/visualizer/VisualizerWorkspace";

export default function VisualizerPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen w-screen items-center justify-center bg-[#050506] text-xs uppercase tracking-[0.24em] text-[#9e988f]">
          Initializing Botanical Stage...
        </div>
      }
    >
      <VisualizerWorkspace />
    </Suspense>
  );
}
