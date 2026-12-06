"use client";

import { useState, useEffect, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { 
  Pin, 
  Trash2, 
  Move, 
  Plus, 
  Sparkles, 
  RotateCcw,
  Cpu,
  Share2,
  AlertTriangle,
  Eye
} from "lucide-react";
import { toast } from "sonner";
import type { BoardSaveResult } from "@/app/hub/page";

export interface GateNode {
  id: string;
  type: "AND" | "OR" | "NOT" | "XOR" | "NAND";
  x: number;
  y: number;
  label: string;
  color: string;
}

export interface WireConnection {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
}

export interface WhiteboardPinPayload {
  gates: GateNode[];
  pinnedAt: string;
  pinnedBy: string;
  title: string;
}

interface WhiteboardProps {
  initialGates?: GateNode[];
  serverVersion?: number;
  onPinToChat: (circuitData: WhiteboardPinPayload, baseVersion: number) => Promise<BoardSaveResult>;
  currentUser?: string;
}

const GATE_TYPES: { type: GateNode["type"]; label: string; color: string }[] = [
  { type: "AND", label: "AND Gate", color: "#10b981" },
  { type: "OR", label: "OR Gate", color: "#3b82f6" },
  { type: "XOR", label: "XOR Gate", color: "#8b5cf6" },
  { type: "NOT", label: "NOT Gate", color: "#f59e0b" },
  { type: "NAND", label: "NAND Gate", color: "#ef4444" },
];

export function Whiteboard({
  initialGates,
  serverVersion = 1,
  onPinToChat,
  currentUser = "You",
}: WhiteboardProps) {
  const [gates, setGates] = useState<GateNode[]>(
    initialGates ?? [
      { id: "g-1", type: "XOR", x: 120, y: 70, label: "Sum (A ⊕ B)", color: "#8b5cf6" },
      { id: "g-2", type: "AND", x: 120, y: 200, label: "Carry (A · B)", color: "#10b981" },
    ]
  );
  const isDirtyRef = useRef(false);
  const baseVersionRef = useRef(serverVersion);
  const hasConflictRef = useRef(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [showRemotePreview, setShowRemotePreview] = useState(false);
  const [inspectedVersion, setInspectedVersion] = useState<number | null>(null);
  const [inspectedRemoteGates, setInspectedRemoteGates] = useState<GateNode[]>(initialGates ?? []);

  const [activeTool, setActiveTool] = useState<"select" | "wire">("select");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedGate, setSelectedGate] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const gateCounterRef = useRef(0);

  const applyServerGates = (incoming: GateNode[], ver: number) => {
    const validIds = new Set(incoming.map((g) => g.id));
    setGates(incoming);
    setSelectedGate((sel) => (sel && validIds.has(sel) ? sel : null));
    setDraggingId(null);
    baseVersionRef.current = ver;
    isDirtyRef.current = false;
    hasConflictRef.current = false;
    setHasConflict(false);
  };

  useEffect(() => {
    if (!isDirtyRef.current && !isSaving && !isSavingRef.current && !hasConflictRef.current) {
      baseVersionRef.current = serverVersion;
      if (initialGates !== undefined) {
        queueMicrotask(() => {
          if (!isDirtyRef.current && !isSavingRef.current && !hasConflictRef.current) {
            const validIds = new Set(initialGates.map((g) => g.id));
            setGates(initialGates);
            setSelectedGate((sel) => (sel && validIds.has(sel) ? sel : null));
            setDraggingId(null);
          }
        });
      }
    }
  }, [initialGates, serverVersion, isSaving]);

  const handleAddGate = (type: GateNode["type"], color: string) => {
    if (isSavingRef.current) return;
    gateCounterRef.current += 1;
    const seq = gateCounterRef.current;
    const newGate: GateNode = {
      id: `gate-${seq}-${gates.length}`,
      type,
      x: 180 + ((seq * 23) % 60),
      y: 120 + ((seq * 31) % 60),
      label: `${type} Gate`,
      color,
    };
    isDirtyRef.current = true;
    setGates((prev) => [...prev, newGate]);
    toast.success(`Placed ${type} logic gate on whiteboard.`);
  };

  const handleMouseDown = (e: React.MouseEvent, gateId: string) => {
    e.stopPropagation();
    if (isSavingRef.current) return;
    const gate = gates.find((g) => g.id === gateId);
    if (!gate) return;

    setDraggingId(gateId);
    setSelectedGate(gateId);
    setDragOffset({
      x: e.clientX - gate.x,
      y: e.clientY - gate.y,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draggingId || isSavingRef.current) return;
    isDirtyRef.current = true;
    setGates((prev) =>
      prev.map((g) =>
        g.id === draggingId
          ? {
              ...g,
              x: Math.max(20, Math.min(600, e.clientX - dragOffset.x)),
              y: Math.max(20, Math.min(360, e.clientY - dragOffset.y)),
            }
          : g
      )
    );
  };

  const handleMouseUp = () => {
    setDraggingId(null);
  };

  const handleDeleteSelected = () => {
    if (!selectedGate || isSavingRef.current) return;
    isDirtyRef.current = true;
    setGates((prev) => prev.filter((g) => g.id !== selectedGate));
    setSelectedGate(null);
    toast.info("Deleted gate from circuit.");
  };

  const handleReset = () => {
    if (isSavingRef.current) return;
    isDirtyRef.current = true;
    setGates([]);
    setSelectedGate(null);
  };

  const handlePin = async () => {
    if (isSavingRef.current || hasConflictRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setDraggingId(null);
    try {
      const result = await onPinToChat(
        {
          gates,
          pinnedAt: new Date().toISOString(),
          pinnedBy: currentUser,
          title: "Shared Logic Gate Circuit",
        },
        baseVersionRef.current
      );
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
        // Protect unedited gates & baseVersionRef from being replaced by a concurrent refresh after failure
        isDirtyRef.current = true;
      }
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  // Render SVG Symbol for each logic gate
  const renderGateShape = (gate: GateNode) => {
    const isSelected = selectedGate === gate.id;

    return (
      <g
        key={gate.id}
        transform={`translate(${gate.x}, ${gate.y})`}
        onMouseDown={(e) => handleMouseDown(e, gate.id)}
        className="cursor-grab active:cursor-grabbing select-none"
      >
        {/* Selection glow */}
        {isSelected && (
          <rect
            x="-8"
            y="-8"
            width="116"
            height="76"
            rx="8"
            fill="none"
            stroke="#3b82f6"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}

        {/* Gate Background Box */}
        <rect
          x="0"
          y="0"
          width="100"
          height="60"
          rx="6"
          fill="hsl(var(--card))"
          stroke={gate.color}
          strokeWidth="2"
        />

        {/* Input Pins */}
        <line x1="-15" y1="18" x2="0" y2="18" stroke="#64748b" strokeWidth="2" />
        <circle cx="-15" cy="18" r="2.5" fill="#64748b" />
        <line x1="-15" y1="42" x2="0" y2="42" stroke="#64748b" strokeWidth="2" />
        <circle cx="-15" cy="42" r="2.5" fill="#64748b" />

        {/* Output Pin */}
        <line x1="100" y1="30" x2="115" y2="30" stroke="#64748b" strokeWidth="2" />
        <circle cx="115" cy="30" r="2.5" fill="#64748b" />

        {/* Gate Type Badge */}
        <text
          x="50"
          y="28"
          textAnchor="middle"
          fontSize="13"
          fontWeight="bold"
          fill={gate.color}
          className="font-mono"
        >
          {gate.type}
        </text>

        {/* Gate Subtitle / Expression */}
        <text
          x="50"
          y="46"
          textAnchor="middle"
          fontSize="9.5"
          fill="currentColor"
          className="text-muted-foreground font-mono"
        >
          {gate.label}
        </text>
      </g>
    );
  };

  return (
    <Card className="border flex flex-col h-full">
      <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Cpu className="w-4 h-4 text-primary" />
            Collaborative Logic Gate Whiteboard
          </CardTitle>
          <CardDescription className="text-xs">
            Sketch digital logic circuits live with your study group.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          {selectedGate && (
            <Button variant="ghost" size="sm" onClick={handleDeleteSelected} disabled={isSaving} className="text-xs text-destructive h-8">
              <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete Gate
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleReset} disabled={isSaving} className="text-xs h-8">
            <RotateCcw className="w-3.5 h-3.5 mr-1" /> Clear
          </Button>
          <Button size="sm" onClick={handlePin} disabled={isSaving || hasConflict} className="text-xs h-8 bg-blue-600 hover:bg-blue-700 text-white">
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
                ? `Whiteboard updated remotely to v${serverVersion}. Inspect Remote v${serverVersion} before keeping your draft.`
                : inspectedVersion !== serverVersion
                ? `Remote whiteboard advanced to v${serverVersion} (last reviewed v${inspectedVersion}). Inspect Remote v${serverVersion} before keeping your draft.`
                : `Inspected remote whiteboard v${serverVersion}. Your local draft is preserved.`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                onClick={() => {
                  setInspectedVersion(serverVersion);
                  setInspectedRemoteGates(initialGates ?? []);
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
                  setShowRemotePreview(false);
                  setInspectedVersion(null);
                  applyServerGates(initialGates ?? [], serverVersion);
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
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Remote Whiteboard (v{inspectedVersion})</DialogTitle>
              <DialogDescription>
                Read-only preview of the server gates. Your local draft remains untouched.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
              {inspectedRemoteGates.length === 0 ? (
                <p className="text-muted-foreground py-4 text-center">
                  Remote whiteboard has 0 gates.
                </p>
              ) : (
                inspectedRemoteGates.map((gate) => (
                  <div
                    key={gate.id}
                    className="flex items-center justify-between border rounded-md px-3 py-2 bg-muted/30"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{gate.type}</Badge>
                      <span className="font-medium">{gate.label}</span>
                    </div>
                    <span className="text-muted-foreground font-mono">
                      ({Math.round(gate.x)}, {Math.round(gate.y)})
                    </span>
                  </div>
                ))
              )}
            </div>
          </DialogContent>
        </Dialog>
        {/* Toolbar */}
        <div className="p-2 border-b bg-accent/20 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">Add Logic Gate:</span>
          {GATE_TYPES.map((g) => (
            <Button
              key={g.type}
              size="sm"
              variant="outline"
              disabled={isSaving}
              className="h-7 text-xs font-mono font-bold"
              style={{ borderColor: `${g.color}50`, color: g.color }}
              onClick={() => handleAddGate(g.type, g.color)}
            >
              <Plus className="w-3 h-3 mr-1" /> {g.type}
            </Button>
          ))}
          <Badge variant="outline" className="text-[10px] ml-auto text-muted-foreground">
            {gates.length} gates on board
          </Badge>
        </div>

        {/* SVG Drawing Canvas */}
        <div
          className="flex-1 min-h-[360px] relative bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:16px_16px]"
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          <svg className="w-full h-full min-h-[360px]">
            {/* Guide connection wires between first two gates if present */}
            {gates.length >= 2 && (
              <path
                d={`M ${gates[0].x + 100} ${gates[0].y + 30} C ${gates[0].x + 140} ${gates[0].y + 30}, ${
                  gates[1].x - 40
                } ${gates[1].y + 18}, ${gates[1].x} ${gates[1].y + 18}`}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2"
                strokeDasharray="4 2"
              />
            )}

            {gates.map(renderGateShape)}
          </svg>

          {gates.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-muted-foreground pointer-events-none">
              <Cpu className="w-10 h-10 mb-2 opacity-40" />
              <p className="text-sm font-medium">Whiteboard Canvas Empty</p>
              <p className="text-xs">Click any gate button above to place AND, OR, XOR, or NOT gates.</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
