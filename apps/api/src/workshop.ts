import { matchTags } from "./editor";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import {
  article,
  command,
  check,
  ready,
  type Article,
  type Catalog,
} from "@kai/contracts";
import type { createDatabase } from "@kai/database";
import { budget, atomic } from "./batches";
import { cap, daily, model } from "./prompts";
import { prepare } from "./writing";

type DB = ReturnType<typeof createDatabase>;
export class Workshop {
  constructor(private db: DB) {}
  async read(topicId: string) {
    const topic = await this.db.studioTopic.findUnique({
      where: { id: topicId },
    });
    if (!topic) throw new NotFoundException("Brak tematu.");
    const current = await this.db.articleVersion.findFirst({
      where: { topicId },
      orderBy: { version: "desc" },
    });
    const history = await this.db.articleVersion.findMany({
      where: { topicId },
      orderBy: { version: "desc" },
      omit: { content: true },
    });
    const jobs = await this.db.ideaBatch.findMany({
      where: { topicId, kind: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        promptVersion: true,
        baseVersion: true,
        state: true,
        note: true,
        usedMicros: true,
        result: true,
      },
    });
    const cached = await this.db.catalog.findUnique({
      where: { id: "active" },
    });
    const catalog = cached?.data as Catalog | undefined;
    const tagNames = topic.tagIds.map(
      (id) => catalog?.tags.find((t) => t.id === id)?.name ?? "Usunięty tag",
    );
    return {
      topic,
      tagNames,
      current,
      history,
      jobs,
      enabled: !!process.env.ANTHROPIC_API_KEY,
      cap,
      daily,
      spent: await budget(this.db),
    };
  }
  async previous(topicId: string, version: number) {
    if (!Number.isSafeInteger(version) || version < 1)
      throw new BadRequestException();
    const v = await this.db.articleVersion.findUnique({
      where: { topicId_version: { topicId, version } },
    });
    if (!v) throw new NotFoundException();
    return v;
  }
  async save(topicId: string, body: unknown) {
    const parsed = command.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        "Sprawdź długości pól i odnośniki do źródeł.",
      );
    const v = parsed.data;
    return atomic(this.db, async (tx) => {
      const topic = await tx.studioTopic.findUniqueOrThrow({
        where: { id: topicId, revision: v.topicRevision },
      });
      if (topic.shipment !== "OPEN")
        throw new ConflictException("Pakiet jest zablokowany.");
      if (topic.deletedAt || topic.archived)
        throw new ConflictException("Przywróć temat z archiwum.");
      const current = await tx.articleVersion.findFirst({
        where: { topicId },
        orderBy: { version: "desc" },
      });
      if ((current?.version ?? 0) !== v.version)
        throw new ConflictException(
          "Tekst zmienił się w innym oknie. Skopiuj swoje poprawki przed odświeżeniem.",
        );
      let content: Article,
        origin = "Redakcja",
        action: string = v.action;
      if ("confirmMicros" in v) {
        if (!current || current.topicRevision !== topic.revision)
          throw new ConflictException(
            "Najpierw zapisz wersję dla bieżącego zakresu.",
          );
        if (!process.env.ANTHROPIC_API_KEY || v.confirmMicros !== cap)
          throw new BadRequestException("Sprawdź klucz i rezerwację.");
        const existing = await tx.ideaBatch.findUnique({ where: { id: v.id } });
        if (existing?.topicId === topicId) return { id: v.id };
        if ((await budget(tx)) + cap > daily)
          throw new ConflictException(
            "Dzienny limit Studio został osiągnięty.",
          );
        if (
          await tx.ideaBatch.count({
            where: { topicId, state: { in: ["RUNNING", "QUEUED"] } },
          })
        )
          throw new ConflictException("Poczekaj na zakończenie zadania.");
        const input = prepare(
          topic.title,
          topic.scope,
          article.parse(current.content),
          v.brief,
        );
        await tx.ideaBatch.create({
          data: {
            id: v.id,
            topicId,
            baseVersion: v.version,
            input,
            brief: v.brief,
            model,
            categoryId: topic.categoryId,
            label: topic.title,
            promptVersion:
              v.action === "WRITE" ? "article-en-2" : "outline-en-1",
            snapshotId: String(topic.revision),
            state: "QUEUED",
            requested: 1,
            reservedMicros: cap,
          },
        });
        return { id: v.id };
      }
      if (v.action === "RESTORE") {
        const old = await tx.articleVersion.findUniqueOrThrow({
          where: { topicId_version: { topicId, version: v.from } },
        });
        content = article.parse(old.content);
        origin = old.origin;
        action = "Przywrócono v" + v.from;
      } else if (v.action === "APPLY") {
        const job = await tx.ideaBatch.findUniqueOrThrow({
          where: { id: v.job, topicId, kind: null, state: "DONE" },
        });
        if (
          job.baseVersion !== v.version ||
          job.snapshotId !== String(topic.revision)
        )
          throw new ConflictException(
            "Wynik dotyczy starszej wersji. Porównaj i przenieś wybrane fragmenty ręcznie.",
          );
        content = article.parse((job.result as { content: unknown }).content);
        origin = "AI";
        if (!job.promptVersion.startsWith("outline"))
          await matchTags(
            tx,
            topicId,
            (job.result as { tags: string[] }).tags ?? [],
            topic.tagIds,
            [
              content.title,
              content.lead,
              ...content.blocks.map((b) => b.text),
            ].join(" "),
          );
        action = job.promptVersion.startsWith("outline")
          ? "Plan AI"
          : "Tekst AI";
      } else {
        content = v.content;
        for (const s of content.sources)
          if (s.verified && !ready(s))
            throw new BadRequestException(
              "Sprawdzone źródło wymaga tytułu, adresu HTTP(S), daty dostępu, twierdzenia i miejsca w publikacji.",
            );
        if (v.action === "APPROVE") {
          const issue = check(content).issues[0];
          if (issue) throw new BadRequestException(issue);
        }
      }
      if (Buffer.byteLength(JSON.stringify(content)) > 750000)
        throw new BadRequestException("Szkic przekracza 750 KB.");
      return tx.articleVersion.create({
        data: {
          topicId,
          topicRevision: topic.revision,
          content,
          version: v.version + 1,
          action,
          origin,
          approved: v.action === "APPROVE",
        },
        select: { version: true },
      });
    });
  }
}
