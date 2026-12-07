"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { BookOpen, UploadCloud, CheckCircle2, ShieldCheck, Loader2 } from "lucide-react";
import { extractPagesFromPDF, pagesToNoteAttachments, type ExtractedPage } from "@/lib/ai/rag/textbook-parser";
import { toast } from "sonner";

interface TextbookUploadDialogProps {
  onSuccess: () => void;
}

export function TextbookUploadDialog({ onSuccess }: TextbookUploadDialogProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [extractedPages, setExtractedPages] = useState<ExtractedPage[]>([]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Please upload a valid PDF document.");
      return;
    }

    setFile(selected);
    setTitle(selected.name.replace(/\.pdf$/i, "").replace(/[-_]/g, " "));
    setIsProcessing(true);
    setProgress(30);

    try {
      const pages = await extractPagesFromPDF(selected);
      setExtractedPages(pages);
      setProgress(100);
      toast.success(`Extracted ${pages.length} page(s) on-device from ${selected.name}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to parse PDF on device.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSave = async () => {
    if (!file || extractedPages.length === 0) return;
    setIsProcessing(true);

    try {
      const attachments = pagesToNoteAttachments(file.name, extractedPages);
      const notePayload = {
        title: title.trim() || file.name,
        content: `Indexed PDF: ${file.name} (${extractedPages.length} pages). Ready for local keyword-hash retrieval.`,
        attachments,
      };

      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(notePayload),
      });

      if (!res.ok) throw new Error("Failed to save note");

      await fetch("/api/ai/index", { method: "POST" });

      toast.success("PDF indexed locally for study search.");
      setOpen(false);
      resetState();
      onSuccess();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error saving textbook note.");
    } finally {
      setIsProcessing(false);
    }
  };

  const resetState = () => {
    setFile(null);
    setTitle("");
    setProgress(0);
    setExtractedPages([]);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="border-primary/30 hover:border-primary">
          <BookOpen className="w-4 h-4 mr-2 text-primary" />
          Upload PDF
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <BookOpen className="w-5 h-5 text-primary" />
            Local Textbook &amp; PDF Ingestion
          </DialogTitle>
          <DialogDescription className="text-xs">
            Extract text from lecture slides or textbooks on-device for local RAG search.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="border-2 border-dashed rounded-lg p-6 text-center hover:bg-accent/40 transition-colors cursor-pointer relative">
            <input
              type="file"
              accept=".pdf"
              onChange={handleFileChange}
              disabled={isProcessing}
              aria-label="Upload PDF file"
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            />
            <div className="flex flex-col items-center justify-center space-y-2">
              <UploadCloud className="w-10 h-10 text-muted-foreground" />
              <div className="text-sm font-medium">
                {file ? file.name : "Drop textbook PDF here or browse"}
              </div>
              <p className="text-xs text-muted-foreground">
                Supports syllabi, lab manuals, and chapter PDFs. Parsed locally in your browser.
              </p>
            </div>
          </div>

          {isProcessing && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Extracting pages and indexing locally...</span>
                <span>{progress}%</span>
              </div>
              <Progress value={progress} />
            </div>
          )}

          {extractedPages.length > 0 && (
            <div className="space-y-3 bg-accent/20 p-3 rounded-lg border">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  {extractedPages.length} pages ready for local indexing
                </span>
              </div>
              <div className="space-y-2">
                <Label htmlFor="book-title" className="text-xs">Document Title</Label>
                <Input
                  id="book-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter document title"
                  className="h-8 text-sm"
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={isProcessing}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={!file || extractedPages.length === 0 || isProcessing}
            className="gap-2"
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            Save &amp; Index Locally
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
