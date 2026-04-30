import { useState } from "react";
import { useSkills } from "@/hooks/useQueries";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { SkeletonCard, EmptyState } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import type { Skill } from "@/lib/api";

const AUTONOMY_LEVELS = ["ask", "auto", "deny"] as const;
type Autonomy = typeof AUTONOMY_LEVELS[number];

function autonomyColor(level: string): "amber" | "cyan" | "red" | "default" {
  if (level === "auto") return "cyan";
  if (level === "deny") return "red";
  if (level === "ask") return "amber";
  return "default";
}

function SkillRow({ skill, onAutonomyChange }: { skill: Skill; onAutonomyChange: () => void }) {
  const [saving, setSaving] = useState(false);

  async function patch(level: Autonomy) {
    if (saving) return;
    setSaving(true);
    try {
      await api.updateSkillAutonomy(skill.name, level);
      onAutonomyChange();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-start gap-3 py-3 border-b border-border/40 last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-mono text-text truncate">{skill.name}</p>
        {skill.description && (
          <p className="text-xs text-text-subtle mt-0.5 line-clamp-2">{skill.description}</p>
        )}
      </div>
      <div className="flex gap-1 shrink-0">
        {AUTONOMY_LEVELS.map(level => (
          <button
            key={level}
            onClick={() => patch(level)}
            disabled={saving}
            className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${skill.autonomy_level === level
              ? `${level === "deny" ? "bg-status-red/20 text-status-red" : level === "auto" ? "bg-status-cyan/20 text-status-cyan" : "bg-status-amber/20 text-status-amber"}`
              : "text-text-subtle hover:text-text-dim"}`}
          >
            {level}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SkillsRegistry() {
  const { data, isLoading, refetch } = useSkills();
  const skills = data?.skills ?? [];

  if (isLoading) return <SkeletonCard />;

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Skills Registry</CardTitle>
          <button
            onClick={() => { api.syncSkills().then(() => refetch()); }}
            className="text-xs font-mono text-text-subtle hover:text-text-dim transition-colors"
          >
            sync
          </button>
        </div>
      </CardHeader>
      {skills.length === 0
        ? <EmptyState message="No skills found" detail="Skills are loaded from ~/.claude/ plugin directories." />
        : (
          <div>
            {skills.map(s => <SkillRow key={s.name} skill={s} onAutonomyChange={() => refetch()} />)}
          </div>
        )
      }
    </Card>
  );
}

export function SkillCostCard() {
  const { data, isLoading } = useSkills();
  if (isLoading) return <SkeletonCard />;
  const skills = data?.skills ?? [];
  const byAutonomy = skills.reduce((acc: Record<string, number>, s) => {
    acc[s.autonomy_level] = (acc[s.autonomy_level] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <Card className="h-full">
      <CardHeader><CardTitle>Skill Autonomy</CardTitle></CardHeader>
      {skills.length === 0
        ? <EmptyState message="No skills" />
        : (
          <div className="flex gap-4 mt-2">
            {AUTONOMY_LEVELS.map(level => (
              <div key={level} className="flex flex-col">
                <span className="kicker">{level}</span>
                <span className={`text-2xl font-bold font-mono ${level === "deny" ? "text-status-red" : level === "auto" ? "text-accent" : "text-status-amber"}`}>
                  {byAutonomy[level] ?? 0}
                </span>
              </div>
            ))}
            <div className="flex flex-col ml-auto text-right">
              <span className="kicker">total</span>
              <span className="text-2xl font-bold font-mono text-text">{skills.length}</span>
            </div>
          </div>
        )
      }
    </Card>
  );
}

export function ContextHealthCard() {
  const { data, isLoading } = useSkills();
  if (isLoading) return <SkeletonCard />;
  const skills = data?.skills ?? [];
  const withDesc = skills.filter(s => s.description).length;
  const withTrigger = skills.filter(s => s.user_invocable).length;
  const pct = skills.length > 0 ? Math.round((withDesc / skills.length) * 100) : 0;

  return (
    <Card className="h-full">
      <CardHeader><CardTitle>Context Health</CardTitle></CardHeader>
      {skills.length === 0
        ? <EmptyState message="No skills" />
        : (
          <div className="space-y-3 mt-2">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-text-subtle">Description coverage</span>
                <span className="font-mono text-text">{withDesc}/{skills.length}</span>
              </div>
              <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all ${pct >= 80 ? "bg-status-green" : pct >= 50 ? "bg-status-amber" : "bg-status-red"}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-text-subtle">Trigger phrases</span>
              <span className="font-mono text-text">{withTrigger}/{skills.length}</span>
            </div>
            {pct < 80 && (
              <p className="text-xs text-status-amber mt-1">
                {skills.length - withDesc} skill{skills.length - withDesc !== 1 ? "s" : ""} missing description — context quality may be lower.
              </p>
            )}
          </div>
        )
      }
    </Card>
  );
}
