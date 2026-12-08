"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, ShieldAlert, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext) return "/";
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/login")) {
    return "/";
  }
  return trimmed;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));

  const [mode, setMode] = useState<"secret" | "basic">("secret");
  const [secret, setSecret] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [credentialsConfigured, setCredentialsConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean; authRequired?: boolean; credentialsConfigured?: boolean } | null) => {
        if (cancelled || !data) return;
        setCredentialsConfigured(Boolean(data.credentialsConfigured));
        if (data.authenticated) {
          router.replace(nextPath);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [nextPath, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const payload =
        mode === "secret"
          ? { secret }
          : { username, password };

      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        return;
      }

      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-md border shadow-md">
      <CardHeader className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-primary/10 text-primary">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <CardTitle className="text-xl">Sign in to Lumina</CardTitle>
            <CardDescription className="text-xs">
              Self-hosted workspace access requires valid server credentials.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {credentialsConfigured === false && (
          <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs space-y-1">
            <div className="font-semibold text-amber-500 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Credentials not configured on server
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Set <code>LUMINA_API_SECRET</code>, <code>LUMINA_ADMIN_SECRET</code>, or{" "}
              <code>LUMINA_BASIC_AUTH</code> in your environment and restart the server to sign in.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("secret");
              setError(null);
            }}
            className={`py-1.5 rounded-md font-medium transition-colors ${
              mode === "secret"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Access Secret
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("basic");
              setError(null);
            }}
            className={`py-1.5 rounded-md font-medium transition-colors ${
              mode === "basic"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Username &amp; Password
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "secret" ? (
            <div className="space-y-1.5">
              <Label htmlFor="lumina-secret" className="text-xs">
                Workspace or Admin Secret
              </Label>
              <Input
                id="lumina-secret"
                name="secret"
                type="password"
                autoComplete="current-password"
                placeholder="Enter LUMINA_API_SECRET or LUMINA_ADMIN_SECRET"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                required
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="lumina-username" className="text-xs">
                  Username
                </Label>
                <Input
                  id="lumina-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder="Username from LUMINA_BASIC_AUTH"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lumina-password" className="text-xs">
                  Password
                </Label>
                <Input
                  id="lumina-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-destructive font-medium" role="alert">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting || credentialsConfigured === false}>
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Signing in...
              </>
            ) : (
              "Sign in"
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading sign in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
