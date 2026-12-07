"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AlertTriangle, Eye } from "lucide-react";

interface BoardConflictBannerProps {
  boardLabel: string;
  serverVersion: number;
  inspectedVersion: number | null;
  showRemotePreview: boolean;
  onShowRemotePreviewChange: (open: boolean) => void;
  onInspectRemote: () => void;
  onLoadRemote: () => void;
  onKeepDraft: () => void;
  previewTitle: string;
  previewDescription: string;
  children: ReactNode;
}

export function BoardConflictBanner({
  boardLabel,
  serverVersion,
  inspectedVersion,
  showRemotePreview,
  onShowRemotePreviewChange,
  onInspectRemote,
  onLoadRemote,
  onKeepDraft,
  previewTitle,
  previewDescription,
  children,
}: BoardConflictBannerProps) {
  return (
    <>
      <div className="p-2.5 border-b bg-amber-500/10 border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {inspectedVersion === null
            ? `${boardLabel} updated remotely to v${serverVersion}. Inspect Remote v${serverVersion} before keeping your draft.`
            : inspectedVersion !== serverVersion
            ? `Remote ${boardLabel.toLowerCase()} advanced to v${serverVersion} (last reviewed v${inspectedVersion}). Inspect Remote v${serverVersion} before keeping your draft.`
            : `Inspected remote ${boardLabel.toLowerCase()} v${serverVersion}. Your local draft is preserved.`}
        </span>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={onInspectRemote}>
            <Eye className="w-3.5 h-3.5 mr-1" /> Inspect Remote v{serverVersion}
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onLoadRemote}>
            Load Remote v{serverVersion}
          </Button>
          <Button
            size="sm"
            variant="default"
            disabled={inspectedVersion !== serverVersion}
            className="h-7 text-xs"
            onClick={onKeepDraft}
          >
            {inspectedVersion !== null
              ? `Keep Draft (Re-sync v${inspectedVersion})`
              : "Keep Draft (Inspect First)"}
          </Button>
        </div>
      </div>

      <Dialog open={showRemotePreview} onOpenChange={onShowRemotePreviewChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{previewTitle}</DialogTitle>
            <DialogDescription>{previewDescription}</DialogDescription>
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
    </>
  );
}
