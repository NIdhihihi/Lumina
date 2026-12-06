"use client";

import { useState, useEffect, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Code2, Pin, Copy, Check, FileCode, AlertTriangle, Eye } from "lucide-react";
import { toast } from "sonner";
import type { BoardSaveResult } from "@/app/hub/page";

export interface PasteboardSnippet {
  id: string;
  title: string;
  language: string;
  code: string;
  lastEditedBy: string;
  updatedAt: string;
  isPinned: boolean;
}

interface PasteboardProps {
  initialSnippet?: PasteboardSnippet | null;
  serverVersion?: number;
  onPinSnippet: (snippet: PasteboardSnippet, baseVersion: number) => Promise<BoardSaveResult>;
  currentUser?: string;
}

const LANGUAGES = [
  { value: "verilog", label: "Verilog HDL" },
  { value: "cpp", label: "C++ (Data Structures)" },
  { value: "python", label: "Python (AI / Scripting)" },
  { value: "java", label: "Java (OOP)" },
  { value: "typescript", label: "TypeScript / JS" },
];

function createDefaultSnippet(currentUser: string): PasteboardSnippet {
  return {
    id: "snippet-1",
    title: "half_adder.v",
    language: "verilog",
    code: `// 1-bit Half Adder Circuit in Verilog
module half_adder (
    input  wire a,
    input  wire b,
    output wire sum,
    output wire carry
);
    // Continuous logic assignments
    assign sum   = a ^ b;
    assign carry = a & b;
endmodule`,
    lastEditedBy: currentUser,
    updatedAt: new Date().toISOString(),
    isPinned: true,
  };
}

export function Pasteboard({
  initialSnippet,
  serverVersion = 1,
  onPinSnippet,
  currentUser = "You",
}: PasteboardProps) {
  const [snippet, setSnippet] = useState<PasteboardSnippet>(
    () => initialSnippet ?? createDefaultSnippet(currentUser)
  );
  const isDirtyRef = useRef(false);
  const baseVersionRef = useRef(serverVersion);
  const hasConflictRef = useRef(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [showRemotePreview, setShowRemotePreview] = useState(false);
  const [inspectedVersion, setInspectedVersion] = useState<number | null>(null);
  const [inspectedRemoteSnippet, setInspectedRemoteSnippet] = useState<PasteboardSnippet | null>(
    initialSnippet ?? null
  );
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  useEffect(() => {
    if (!isDirtyRef.current && !isSaving && !isSavingRef.current && !hasConflictRef.current) {
      baseVersionRef.current = serverVersion;
      if (initialSnippet !== undefined) {
        queueMicrotask(() => {
          if (!isDirtyRef.current && !isSavingRef.current && !hasConflictRef.current) {
            setSnippet(initialSnippet ?? createDefaultSnippet(currentUser));
          }
        });
      }
    }
  }, [initialSnippet, serverVersion, currentUser, isSaving]);

  const handleCodeChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (isSavingRef.current) return;
    isDirtyRef.current = true;
    setSnippet((prev) => ({
      ...prev,
      code: e.target.value,
      lastEditedBy: currentUser,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isSavingRef.current) return;
    isDirtyRef.current = true;
    setSnippet((prev) => ({ ...prev, title: e.target.value }));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(snippet.code);
    setCopied(true);
    toast.success("Snippet copied to clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePin = async () => {
    if (isSavingRef.current || hasConflictRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    try {
      const updated = {
        ...snippet,
        lastEditedBy: currentUser,
        updatedAt: new Date().toISOString(),
        isPinned: true,
      };
      const result = await onPinSnippet(updated, baseVersionRef.current);
      if (result.ok) {
        if (result.appliedToBoard) {
          baseVersionRef.current = result.version;
        }
        isDirtyRef.current = false;
        hasConflictRef.current = false;
        setHasConflict(false);
        setInspectedVersion(null);
      } else if (result.conflict) {
        hasConflictRef.current = true;
        setHasConflict(true);
        setInspectedVersion(null);
        setShowRemotePreview(false);
      } else {
        // Protect unedited snippet & baseVersionRef from being replaced by a concurrent refresh after failure
        isDirtyRef.current = true;
      }
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const lineCount = snippet.code.split("\n").length;

  return (
    <Card className="border flex flex-col h-full">
      <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Code2 className="w-4 h-4 text-primary" />
            Shared Code Pasteboard
          </CardTitle>
          <CardDescription className="text-xs">
            Pinned code workspace for group labs & algorithm assignments.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleCopy} className="text-xs h-8">
            {copied ? <Check className="w-3.5 h-3.5 mr-1 text-green-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            size="sm"
            onClick={handlePin}
            disabled={isSaving || hasConflict}
            className="text-xs h-8 bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Pin className="w-3.5 h-3.5 mr-1" /> {isSaving ? "Saving..." : "Pin to Chat"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-0 flex-1 flex flex-col">
        {hasConflict && (
          <div className="p-2.5 border-b bg-amber-500/10 border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {inspectedVersion === null
                ? `Pasteboard updated remotely to v${serverVersion}. Inspect Remote v${serverVersion} before keeping your draft.`
                : inspectedVersion !== serverVersion
                ? `Remote pasteboard advanced to v${serverVersion} (last reviewed v${inspectedVersion}). Inspect Remote v${serverVersion} before keeping your draft.`
                : `Inspected remote pasteboard v${serverVersion}. Your draft is preserved.`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                onClick={() => {
                  setInspectedVersion(serverVersion);
                  setInspectedRemoteSnippet(initialSnippet ?? null);
                  setShowRemotePreview(true);
                }}
              >
                <Eye className="w-3.5 h-3.5 mr-1" /> Inspect Remote v{serverVersion}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => {
                  setSnippet(initialSnippet ?? createDefaultSnippet(currentUser));
                  baseVersionRef.current = serverVersion;
                  isDirtyRef.current = false;
                  hasConflictRef.current = false;
                  setHasConflict(false);
                  setInspectedVersion(null);
                  setShowRemotePreview(false);
                }}
              >
                Load Remote v{serverVersion}
              </Button>
              <Button
                size="sm"
                variant="default"
                disabled={inspectedVersion !== serverVersion}
                className="h-7 text-xs"
                onClick={() => {
                  if (inspectedVersion !== serverVersion) return;
                  baseVersionRef.current = inspectedVersion;
                  isDirtyRef.current = true;
                  hasConflictRef.current = false;
                  setHasConflict(false);
                  setInspectedVersion(null);
                  setShowRemotePreview(false);
                  toast.info(`Draft kept (synced to v${inspectedVersion}). Click Pin to Chat again to save.`);
                }}
              >
                {inspectedVersion !== null
                  ? `Keep Draft (Re-sync v${inspectedVersion})`
                  : "Keep Draft (Inspect First)"}
              </Button>
            </div>
          </div>
        )}
        <Dialog open={showRemotePreview && hasConflict} onOpenChange={setShowRemotePreview}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                Remote Pasteboard (v{inspectedVersion})
                {inspectedRemoteSnippet?.title ? ` — ${inspectedRemoteSnippet.title}` : ""}
              </DialogTitle>
              <DialogDescription>
                Read-only preview ({inspectedRemoteSnippet?.language ?? "default"}
                {inspectedRemoteSnippet?.lastEditedBy
                  ? ` · by ${inspectedRemoteSnippet.lastEditedBy}`
                  : ""}
                ). Your local draft remains untouched.
              </DialogDescription>
            </DialogHeader>
            <pre className="max-h-80 overflow-auto rounded-md border bg-muted/40 p-3 text-xs font-mono whitespace-pre-wrap">
              {(inspectedRemoteSnippet ?? createDefaultSnippet(currentUser)).code}
            </pre>
          </DialogContent>
        </Dialog>
        {/* Subheader bar with title and language selector */}
        <div className="p-2 border-b bg-accent/20 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-1">
            <FileCode className="w-4 h-4 text-muted-foreground" />
            <Input
              value={snippet.title}
              onChange={handleTitleChange}
              disabled={isSaving}
              placeholder="Snippet title (e.g. half_adder.v)"
              className="h-7 text-xs font-semibold bg-background max-w-[240px]"
            />
          </div>

          <div className="flex items-center gap-2">
            <Select
              value={snippet.language}
              disabled={isSaving}
              onValueChange={(val) => {
                if (isSavingRef.current) return;
                isDirtyRef.current = true;
                setSnippet((prev) => ({ ...prev, language: val }));
              }}
            >
              <SelectTrigger className="h-7 text-xs w-36 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map((lang) => (
                  <SelectItem key={lang.value} value={lang.value}>
                    {lang.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              Edited by <strong className="text-foreground">{snippet.lastEditedBy}</strong>
            </span>
          </div>
        </div>

        {/* Code Editor Area with Line Numbers */}
        <div className="flex-1 flex min-h-[340px] font-mono text-xs bg-muted/40">
          <div className="w-10 p-3 select-none text-right text-muted-foreground/60 border-r border-border font-mono text-[11px] leading-relaxed">
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i + 1}>{i + 1}</div>
            ))}
          </div>
          <textarea
            value={snippet.code}
            onChange={handleCodeChange}
            disabled={isSaving}
            spellCheck={false}
            className="flex-1 p-3 bg-transparent resize-none outline-none font-mono text-xs leading-relaxed text-foreground disabled:opacity-60"
            placeholder="Type or drop code snippet here..."
          />
        </div>
      </CardContent>
    </Card>
  );
}
