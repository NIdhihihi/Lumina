import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";

type Props = {
  notice?: string;
};

export function ContextAlert({ notice }: Props) {
  if (!notice) return null;

  return (
    <Card className="border-primary/20 bg-primary/5">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-primary" />
          Attendance & Exam Alert
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{notice}</p>
      </CardContent>
    </Card>
  );
}
