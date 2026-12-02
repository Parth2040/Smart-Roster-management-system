import { Compass } from "lucide-react";
import type { Metadata } from "next";
import { LinkButton } from "@/components/ui";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <Compass className="size-10 text-slate-400" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold text-slate-900">Page not found</h1>
      <p className="mt-1 max-w-sm text-sm text-slate-500">This page doesn&apos;t exist. It may have been moved, or the link is mistyped.</p>
      <div className="mt-5 flex gap-2">
        <LinkButton href="/" variant="primary">
          Go to overview
        </LinkButton>
        <LinkButton href="/roster">Open the roster</LinkButton>
      </div>
    </div>
  );
}
