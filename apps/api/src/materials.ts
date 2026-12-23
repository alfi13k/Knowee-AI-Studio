import { BadRequestException, ConflictException } from "@nestjs/common";
import {
  article,
  ready,
  section,
  material,
  issue,
  normalized,
} from "@kai/contracts";
import { z } from "zod";
import type { createDatabase } from "@kai/database";
import { atomic, budget } from "./batches";
import { settings } from "./derive";
import { cap, daily, version, model } from "./prompts";
const command = z
  .object({ kind: section, baseVersion: z.int().positive() })
  .and(
    z.discriminatedUnion("action", [
      settings.extend({
        action: z.literal("GENERATE"),
        id: z.uuid(),
        brief: z.string().max(500),
        confirmMicros: z.int(),
      }),
      z.object({
        action: z.enum(["SAVE", "APPROVE", "ARCHIVE", "RESTORE"]),
        id: z.uuid().optional(),
        revision: z.int().positive().optional(),
        content: material,
        checked: z.boolean().default(false),
      }),
    ]),
  );
type DB = ReturnType<typeof createDatabase>;
export class Materials {
  constructor(private db: DB) {}
  async list(topicId: string) {
    const items = await this.db.material.findMany({
      where: { topicId },
      include: { versions: { orderBy: { revision: "desc" } } },
      orderBy: { createdAt: "desc" },
    });
    const jobs = await this.db.ideaBatch.findMany({
      where: { topicId, kind: { in: ["facts", "cards", "questions"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        kind: true,
        state: true,
        note: true,
        baseVersion: true,
        usedMicros: true,
      },
    });
    return { items, jobs, spent: await budget(this.db) };
  }
  async save(topicId: string, body: unknown) {
    const result = command.safeParse(body);
    if (!result.success)
      throw new BadRequestException(
        "Sprawdź wymagane pola, ich długość i typ.",
      );
    const v = result.data;
    return atomic(this.db, async (tx) => {
      const topic = await tx.studioTopic.findUniqueOrThrow({
        where: { id: topicId },
      });
      const current = await tx.articleVersion.findFirst({
        where: { topicId },
        orderBy: { version: "desc" },
      });
      if (
        topic.deletedAt ||
        topic.archived ||
        topic.shipment !== "OPEN" ||
        !current?.approved ||
        current.version !== v.baseVersion ||
        current.topicRevision !== topic.revision
      )
        throw new ConflictException(
          "Potrzebna jest aktualna zatwierdzona wersja artykułu. Odśwież warsztat.",
        );
      const { kind, baseVersion, action } = v;
      const base = article.parse(current.content);
      const active = await tx.material.findMany({
        where: { topicId, kind, state: { not: "ARCHIVED" } },
      });
      const titles = active.map((m) => material.parse(m.content).title);
      if (v.action === "GENERATE") {
        if (!process.env.ANTHROPIC_API_KEY || v.confirmMicros !== cap)
          throw new BadRequestException("Sprawdź klucz i rezerwację.");
        const existing = await tx.ideaBatch.findUnique({ where: { id: v.id } });
        if (existing?.topicId === topicId) return { id: v.id };
        if ((await budget(tx)) + cap > daily)
          throw new ConflictException("Brak dostępnego budżetu na dziś.");
        if (
          await tx.ideaBatch.count({
            where: { topicId, state: { in: ["RUNNING", "QUEUED"] } },
          })
        )
          throw new ConflictException("Poczekaj na poprzednie zadanie.");
        const blocks = base.blocks.flatMap((b, i) =>
          b.type === "heading" || !b.checked
            ? []
            : [{ number: i + 1, text: b.text, refs: b.sources }],
        );
        const sources = base.sources
          .filter((s) => ready(s) && blocks.some((b) => b.refs.includes(s.id)))
          .map(({ id, claim, location, limitations }) => ({
            id,
            claim,
            location,
            limitations,
          }));
        if (!blocks.length || !sources.length)
          throw new BadRequestException(
            "Brakuje sprawdzonych bloków i źródeł.",
          );
        const input = {
          title: base.title,
          blocks,
          sources,
          existing: active.slice(-40).map((x) => {
            const c = material.parse(x.content);
            return [
              c.title.slice(0, 120),
              (c.body || c.explanation).slice(0, 110),
            ];
          }),
          brief: v.brief,
          ...settings.parse(v),
        };
        if (Buffer.byteLength(JSON.stringify(JSON.stringify(input))) > 23500)
          throw new BadRequestException(
            "Skróć tekst lub notatki. Materiał przekracza limit danych zlecenia.",
          );
        await tx.ideaBatch.create({
          data: {
            id: v.id,
            topicId,
            baseVersion,
            kind,
            categoryId: topic.categoryId,
            label: topic.title,
            model,
            brief: v.brief,
            promptVersion: version(kind),
            snapshotId: String(topic.revision),
            input,
            requested: v.count,
            state: "QUEUED",
            reservedMicros: cap,
          },
        });
        return { id: v.id };
      }
      if (
        !!v.id !== !!v.revision ||
        (!v.id && ["ARCHIVE", "RESTORE"].includes(action))
      )
        throw new BadRequestException();
      const old = v.id
        ? await tx.material.findUniqueOrThrow({
            where: { id: v.id, topicId, kind, revision: v.revision },
          })
        : null;
      if (old && (old.state === "ARCHIVED") !== (action === "RESTORE"))
        throw new ConflictException("Przywróć pozycję z archiwum.");
      const content =
        old && ["ARCHIVE", "RESTORE"].includes(action)
          ? material.parse(old.content)
          : v.content;
      if (!content.title)
        throw new BadRequestException("Wpisz tytuł lub pytanie.");
      if (action === "APPROVE") {
        const problem = issue(kind, content, base);
        if (problem || !v.checked)
          throw new BadRequestException(
            problem || "Potwierdź zgodność ze źródłami.",
          );
        if (
          active.some(
            (m, i) =>
              m.id !== v.id &&
              normalized(titles[i]) === normalized(content.title),
          )
        )
          throw new ConflictException(
            "Taki tytuł już istnieje. Zmień go lub zarchiwizuj duplikat.",
          );
      }
      const state =
        action === "APPROVE"
          ? "APPROVED"
          : action === "ARCHIVE"
            ? "ARCHIVED"
            : "DRAFT";
      const revision = (old?.revision ?? 0) + 1;
      const data = { baseVersion, state, revision, content };
      const row = old
        ? await tx.material.update({
            where: { id: old.id, revision: v.revision },
            data,
          })
        : await tx.material.create({ data: { ...data, topicId, kind } });
      await tx.materialVersion.create({
        data: { ...data, materialId: row.id, action },
      });
      return { id: row.id };
    });
  }
}
