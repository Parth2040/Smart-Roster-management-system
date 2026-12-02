"use client";

import { Printer } from "lucide-react";
import { Button } from "./ui";

/** Print the current roster view (print styles show the full grid and hide the app's controls). */
export function PrintButton() {
  return (
    <Button size="sm" variant="ghost" onClick={() => window.print()} className="no-print">
      <Printer className="size-3.5" aria-hidden /> Print
    </Button>
  );
}
