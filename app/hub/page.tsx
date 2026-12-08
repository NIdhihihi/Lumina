"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { MessageSquare, Cpu, Code2, Users, RefreshCw } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GroupChat, type ChatMessage } from "@/components/collaboration/group-chat";
import { Whiteboard, type GateNode, type WhiteboardPinPayload } from "@/components/collaboration/whiteboard";
import { Pasteboard, type PasteboardSnippet } from "@/components/collaboration/pasteboard";
import { useLuminaStore } from "@/hooks/use-lumina-store";
import { toast } from "sonner";

export type BoardSaveResult =
  | { ok: true; version: number; appliedToBoard: boolean }
  | { ok: false; conflict?: boolean; latestVersion?: number };

function mergeSortedMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[]
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of existing) {
    if (m && typeof m.id === "string") byId.set(m.id, m);
  }
  for (const m of incoming) {
    if (m && typeof m.id === "string") byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const ta = Date.parse(a.timestamp || "") || 0;
    const tb = Date.parse(b.timestamp || "") || 0;
    return ta - tb;
  });
}

export default function DiscussionHubPage() {
  const { profile } = useLuminaStore();
  const primaryName = profile.name || "You";
  const [activeTab, setActiveTab] = useState<"chat" | "whiteboard" | "pasteboard">("chat");
  const [currentUser, setCurrentUser] = useState(primaryName);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [whiteboardGates, setWhiteboardGates] = useState<GateNode[] | undefined>(undefined);
  const [pinnedSnippet, setPinnedSnippet] = useState<PasteboardSnippet | null>(null);
  const [whiteboardVersion, setWhiteboardVersion] = useState<number>(1);
  const [pasteboardVersion, setPasteboardVersion] = useState<number>(1);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedSnapshot, setHasLoadedSnapshot] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const activeTabRef = useRef(activeTab);
  const hasSelectedUserRef = useRef(false);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    if (!hasSelectedUserRef.current && profile.name) {
      queueMicrotask(() => setCurrentUser(profile.name));
    }
  }, [profile.name]);
  const latestWbVersionRef = useRef<number>(0);
  const latestPbVersionRef = useRef<number>(0);
  const loadRequestIdRef = useRef(0);
  const hasLoadedSnapshotRef = useRef(false);
  const pendingMutationIdsRef = useRef<
    Record<
      string,
      {
        mutationId: string;
        payloadSignature: string;
        announcementSignature: string;
        expectedVersion: number;
      }
    >
  >({});

  const appendUniqueMessage = (prev: ChatMessage[], incoming: ChatMessage): ChatMessage[] =>
    prev.some((m) => m.id === incoming.id) ? prev : mergeSortedMessages(prev, [incoming]);

  const applySnapshot = useCallback((data: {
    messages?: ChatMessage[];
    whiteboardElements?: GateNode[];
    pinnedSnippet?: PasteboardSnippet | null;
    version?: number;
    whiteboardVersion?: number;
    pasteboardVersion?: number;
  }) => {
    const incomingMessages = Array.isArray(data.messages) ? data.messages : [];
    const fallbackVersion = typeof data.version === "number" ? data.version : 1;
    const incomingWb =
      typeof data.whiteboardVersion === "number" ? data.whiteboardVersion : fallbackVersion;
    const incomingPb =
      typeof data.pasteboardVersion === "number" ? data.pasteboardVersion : fallbackVersion;

    // Merge messages in chronological server order regardless of board freshness
    setMessages((prev) => mergeSortedMessages(prev, incomingMessages));

    if (incomingWb > latestWbVersionRef.current) {
      latestWbVersionRef.current = incomingWb;
      setWhiteboardVersion(incomingWb);
      setWhiteboardGates(Array.isArray(data.whiteboardElements) ? data.whiteboardElements : []);
    }

    if (incomingPb > latestPbVersionRef.current) {
      latestPbVersionRef.current = incomingPb;
      setPasteboardVersion(incomingPb);
      setPinnedSnippet(data.pinnedSnippet || null);
    }
  }, []);

  // Fetch collaboration state from shared JSON API
  const loadCollaborationState = useCallback(async () => {
    const requestId = ++loadRequestIdRef.current;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    if (!hasLoadedSnapshotRef.current) {
      setIsLoading(true);
    }
    setLoadError(false);
    try {
      const res = await fetch("/api/collaboration", { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      applySnapshot(data);
      if (requestId === loadRequestIdRef.current) {
        setLoadError(false);
      }
      hasLoadedSnapshotRef.current = true;
      setHasLoadedSnapshot(true);
    } catch {
      if (requestId !== loadRequestIdRef.current) return;
      setLoadError(true);
      toast.error("Failed to load collaboration data");
    } finally {
      clearTimeout(timeoutId);
      if (requestId === loadRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [applySnapshot]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadCollaborationState();
    });
  }, [loadCollaborationState]);

  const handleSendMessage = async (content: string, senderName: string, avatar: string) => {
    const payload = {
      senderId: senderName.toLowerCase(),
      senderName,
      senderAvatar: avatar,
      content,
    };

    try {
      const res = await fetch("/api/collaboration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_message", payload }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.message) {
          setMessages((prev) => appendUniqueMessage(prev, data.message));
        }
      }
    } catch {
      toast.error("Failed to post message");
    }
  };

  const commitBoardMutation = async (
    action: "update_whiteboard" | "update_pasteboard",
    originTab: "whiteboard" | "pasteboard",
    versionKey: "whiteboardVersion" | "pasteboardVersion",
    latestRef: React.MutableRefObject<number>,
    expectedVersion: number,
    payload: unknown,
    announcement: Record<string, unknown>,
    onAccepted: (acknowledgedVersion: number, serverData: Record<string, unknown>) => void,
    successMessage: string,
    errorMessage: string
  ): Promise<BoardSaveResult> => {
    const signaturePayload =
      action === "update_pasteboard" && typeof payload === "object" && payload !== null
        ? { ...(payload as Record<string, unknown>), updatedAt: undefined }
        : payload;
    const payloadSignature = JSON.stringify(signaturePayload);
    const announcementSignature = JSON.stringify({
      senderId: announcement.senderId,
      senderName: announcement.senderName,
      content: announcement.content,
      pinnedType: announcement.pinnedType,
      pinnedTitle: announcement.pinnedTitle,
    });
    const existingPending = pendingMutationIdsRef.current[action];
    const isUnchangedRetry =
      existingPending !== undefined &&
      existingPending.expectedVersion === expectedVersion &&
      existingPending.payloadSignature === payloadSignature &&
      existingPending.announcementSignature === announcementSignature;
    const mutationId = isUnchangedRetry
      ? existingPending.mutationId
      : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `mut-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const submitExpectedVersion = expectedVersion;
    pendingMutationIdsRef.current[action] = {
      mutationId,
      payloadSignature,
      announcementSignature,
      expectedVersion: submitExpectedVersion,
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch("/api/collaboration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          action,
          expectedVersion: submitExpectedVersion,
          mutationId,
          payload,
          announcement,
        }),
      });
      const data = await res.json();

      if (res.status === 409 && data.latest) {
        delete pendingMutationIdsRef.current[action];
        // Update server snapshot props without wiping user's dirty draft; UI banner lets them resolve
        applySnapshot(data.latest);
        const remoteVersion =
          typeof data.latest[versionKey] === "number"
            ? data.latest[versionKey]
            : data.latest.version || submitExpectedVersion;
        toast.warning(data.error || "Conflict detected. Resolve in the banner above.");
        return { ok: false, conflict: true, latestVersion: remoteVersion };
      }
      if (!res.ok) {
        if (res.status < 500) {
          delete pendingMutationIdsRef.current[action];
        }
        throw new Error(data.error || errorMessage);
      }

      delete pendingMutationIdsRef.current[action];
      const acknowledgedVersion =
        typeof data[versionKey] === "number" ? data[versionKey] : submitExpectedVersion + 1;
      const committedVersion =
        typeof data.committedVersion === "number" ? data.committedVersion : acknowledgedVersion;
      const shouldApplyBoard = acknowledgedVersion >= latestRef.current;
      const boardStillHasOurPin = shouldApplyBoard && committedVersion === acknowledgedVersion;

      if (shouldApplyBoard) {
        latestRef.current = acknowledgedVersion;
        onAccepted(acknowledgedVersion, data);
      }

      if (boardStillHasOurPin) {
        toast.success(successMessage);
      } else {
        toast.info("Saved your pin, while preserving newer remote board changes.");
      }

      if (data.announcementMessage) {
        setMessages((prev) => appendUniqueMessage(prev, data.announcementMessage));
      }

      if (activeTabRef.current === originTab) {
        setActiveTab("chat");
      }

      return { ok: true, version: acknowledgedVersion, appliedToBoard: boardStillHasOurPin };
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === "AbortError";
      if (isTimeout) {
        // Reconcile with server in case the pin committed before the timeout
        const reconcileController = new AbortController();
        const reconcileTimeout = setTimeout(() => reconcileController.abort(), 8000);
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            const syncRes = await fetch("/api/collaboration", {
              signal: reconcileController.signal,
            });
            if (!syncRes.ok) {
              break;
            }
            const syncData = await syncRes.json();
            const snapshotVersion =
              typeof syncData[versionKey] === "number"
                ? syncData[versionKey]
                : syncData.version || submitExpectedVersion;
            const receipt = Array.isArray(syncData.recentMutations)
              ? syncData.recentMutations.find(
                  (r: { id?: string; board?: string; version?: number }) =>
                    r?.id === mutationId && r?.board === versionKey
                )
              : undefined;

            if (receipt) {
              delete pendingMutationIdsRef.current[action];
              applySnapshot(syncData);
              const currentBoardVersion = latestRef.current;
              const appliedToBoard = currentBoardVersion === receipt.version;
              if (appliedToBoard) {
                toast.success(successMessage);
              } else {
                toast.info("Saved your pin, while preserving newer remote board changes.");
              }
              if (activeTabRef.current === originTab) {
                setActiveTab("chat");
              }
              return { ok: true, version: currentBoardVersion, appliedToBoard };
            }

            const knownLatestVersion = Math.max(snapshotVersion, latestRef.current);
            if (snapshotVersion >= latestRef.current) {
              applySnapshot(syncData);
            }
            if (snapshotVersion > submitExpectedVersion) {
              delete pendingMutationIdsRef.current[action];
              toast.warning(
                "Save timed out, and the server version advanced. Use Inspect Remote above to compare against your draft."
              );
              return { ok: false, conflict: true, latestVersion: knownLatestVersion };
            }
            if (attempt === 0 && !reconcileController.signal.aborted) {
              await new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 350);
                reconcileController.signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(timer);
                    resolve();
                  },
                  { once: true }
                );
              });
            }
          }
        } catch {
          // Best-effort reconciliation; draft & mutationId remain intact for retry
        } finally {
          clearTimeout(reconcileTimeout);
        }
        toast.error("Save request timed out. Your local draft is preserved.");
        return { ok: false };
      }
      toast.error(errorMessage);
      return { ok: false };
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const handlePinCircuit = async (
    circuitData: WhiteboardPinPayload,
    baseVersion: number
  ): Promise<BoardSaveResult> => {
    const chatAnnouncement = {
      senderId: currentUser.toLowerCase(),
      senderName: currentUser,
      senderAvatar: currentUser === primaryName ? "👤" : "👨‍💻",
      content: `${currentUser} updated and pinned the logic circuit diagram on the Whiteboard!`,
      pinnedType: "whiteboard",
      pinnedTitle: circuitData.title || "Logic Gate Circuit",
    };

    return commitBoardMutation(
      "update_whiteboard",
      "whiteboard",
      "whiteboardVersion",
      latestWbVersionRef,
      baseVersion,
      { elements: circuitData.gates },
      chatAnnouncement,
      (ver, serverData) => {
        setWhiteboardVersion(ver);
        setWhiteboardGates(
          Array.isArray(serverData.whiteboardElements)
            ? (serverData.whiteboardElements as GateNode[])
            : circuitData.gates
        );
      },
      "Logic Gate circuit pinned to group discussion!",
      "Failed to pin whiteboard circuit"
    );
  };

  const handlePinSnippet = async (
    snippet: PasteboardSnippet,
    baseVersion: number
  ): Promise<BoardSaveResult> => {
    const chatAnnouncement = {
      senderId: currentUser.toLowerCase(),
      senderName: currentUser,
      senderAvatar: currentUser === primaryName ? "👤" : "👨‍💻",
      content: `${currentUser} dropped a code snippet into the Pasteboard: ${snippet.title}`,
      pinnedType: "code",
      pinnedTitle: snippet.title,
    };

    return commitBoardMutation(
      "update_pasteboard",
      "pasteboard",
      "pasteboardVersion",
      latestPbVersionRef,
      baseVersion,
      snippet,
      chatAnnouncement,
      (ver, serverData) => {
        setPasteboardVersion(ver);
        setPinnedSnippet((serverData.pinnedSnippet as PasteboardSnippet | undefined) ?? snippet);
      },
      `Pinned "${snippet.title}" to group chat discussion!`,
      "Failed to pin code snippet"
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-3xl font-bold tracking-tight">Group Discussion Hub</h2>
            <Badge
              variant="outline"
              className={
                hasLoadedSnapshot
                  ? loadError
                    ? "text-xs text-amber-600 dark:text-amber-400 border-amber-500/40"
                    : "text-xs text-blue-500 border-blue-500/30"
                  : loadError
                  ? "text-xs text-destructive border-destructive/40"
                  : "text-xs text-muted-foreground"
              }
            >
              {hasLoadedSnapshot
                ? loadError
                  ? `Refresh Failed · Last Known (WB v${whiteboardVersion} · PB v${pasteboardVersion})`
                  : `HTTP JSON Synced (WB v${whiteboardVersion} · PB v${pasteboardVersion})`
                : isLoading
                ? "Loading Workspace..."
                : "Sync Unavailable"}
            </Badge>
          </div>
          <p className="text-muted-foreground">
            Shared team Whiteboard &amp; Pasteboard synced via HTTP JSON with per-board version checks.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadCollaborationState} className="text-xs">
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Refresh
          </Button>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-card text-xs">
            <Users className="w-4 h-4 text-primary" />
            <span className="font-semibold">
              {(() => {
                const count = new Set([primaryName, ...messages.map((m) => m.senderName)]).size;
                return `${count} Participant${count === 1 ? "" : "s"}`;
              })()}
            </span>
          </div>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as "chat" | "whiteboard" | "pasteboard")}
        className="space-y-4"
      >
        <TabsList className="grid w-full grid-cols-3 max-w-lg">
          <TabsTrigger value="chat" className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4" /> Discussion Chat
          </TabsTrigger>
          <TabsTrigger value="whiteboard" className="flex items-center gap-2">
            <Cpu className="w-4 h-4" /> Logic Whiteboard
          </TabsTrigger>
          <TabsTrigger value="pasteboard" className="flex items-center gap-2">
            <Code2 className="w-4 h-4" /> Code Pasteboard
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chat" className="min-h-[550px]">
          <GroupChat
            messages={messages}
            pinnedSnippet={pinnedSnippet}
            onSendMessage={handleSendMessage}
            onSelectTab={setActiveTab}
            currentUser={currentUser}
            primaryUserName={primaryName}
            onSwitchUser={(user) => {
              hasSelectedUserRef.current = true;
              setCurrentUser(user);
            }}
          />
        </TabsContent>

        <TabsContent value="whiteboard" forceMount className="min-h-[550px] data-[state=inactive]:hidden">
          {hasLoadedSnapshot ? (
            <Whiteboard
              initialGates={whiteboardGates}
              serverVersion={whiteboardVersion}
              onPinToChat={handlePinCircuit}
              currentUser={currentUser}
            />
          ) : (
            <div className="min-h-[420px] border rounded-xl flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              {isLoading ? (
                <span>Loading latest whiteboard snapshot...</span>
              ) : loadError ? (
                <>
                  <span>Could not load whiteboard state from server.</span>
                  <Button size="sm" variant="outline" onClick={loadCollaborationState}>
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Retry Load
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </TabsContent>

        <TabsContent value="pasteboard" forceMount className="min-h-[550px] data-[state=inactive]:hidden">
          {hasLoadedSnapshot ? (
            <Pasteboard
              initialSnippet={pinnedSnippet}
              serverVersion={pasteboardVersion}
              onPinSnippet={handlePinSnippet}
              currentUser={currentUser}
            />
          ) : (
            <div className="min-h-[420px] border rounded-xl flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
              {isLoading ? (
                <span>Loading latest pasteboard snapshot...</span>
              ) : loadError ? (
                <>
                  <span>Could not load pasteboard state from server.</span>
                  <Button size="sm" variant="outline" onClick={loadCollaborationState}>
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Retry Load
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
