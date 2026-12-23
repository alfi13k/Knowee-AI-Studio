import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import {
  article,
  material,
  ready,
  safeLink,
  normalized,
  type Catalog,
  type Texts,
} from "@kai/contracts";
import type { Prisma, createDatabase } from "@kai/database";
import { atomic, budget } from "./batches";
import { unit, localize, lang, texts } from "./language";
import { cap, daily, model, version } from "./prompts";

const input = z.object({
  item: z.uuid(),
  source: z.string(),
  locale: lang,
  revision: z.int().nonnegative(),
});
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ADD"), locale: lang }),
  input.extend({
    action: z.literal("GENERATE"),
    id: z.uuid(),
    confirmMicros: z.literal(cap),
  }),
  input.extend({
    action: z.literal("SAVE"),
    fields: texts,
    approved: z.boolean(),
    origin: z.enum(["HUMAN", "AI"]),
  }),
  z.object({ action: z.enum(["PREPARE", "CANCEL", "SEND"]), hash: z.string() }),
]);
type Tx = Prisma.TransactionClient;
async function collect(tx: Tx, topicId: string) {
  const t = await tx.studioTopic.findUniqueOrThrow({
    where: { id: topicId },
    include: {
      articles: { orderBy: { version: "desc" }, take: 1 },
      materials: {
        where: { state: { not: "ARCHIVED" } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  const current = t.articles[0],
    a = current ? article.parse(current.content) : undefined;
  const versions = await tx.localText.findMany({
    where: { topicId },
    orderBy: { revision: "desc" },
    distinct: ["item", "locale"],
  });
  const jobs = await tx.ideaBatch.findMany({
    where: { topicId, kind: "translate" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, input: true, result: true, state: true, note: true },
  });
  const pending = await tx.ideaBatch.count({
    where: { topicId, state: { in: ["RUNNING", "QUEUED", "PLANNED"] } },
  });
  const catalog = (await tx.catalog.findUnique({ where: { id: "active" } }))
    ?.data as Catalog | undefined;
  const issues: string[] = [],
    included: string[] = [],
    excluded: string[] = [];
  const items = a
    ? [
        unit(
          topicId,
          "articles",
          String(current.version),
          current.approved && current.topicRevision === t.revision,
          a,
        ),
        ...t.materials.map((m) =>
          unit(
            m.id,
            m.kind,
            current.version + "." + m.revision,
            m.baseVersion === current.version && m.state === "APPROVED",
            a,
            material.parse(m.content),
          ),
        ),
      ]
    : [];
  if (!a || !items[0]?.approved)
    issues.push("Zatwierdź aktualną wersję artykułu.");
  if (t.deletedAt || t.archived) issues.push("Przywróć temat z archiwum.");
  if (pending) issues.push("Poczekaj na zakończenie zleceń AI.");
  if (
    !catalog?.categories.some((c) => c.id === t.categoryId && c.isActive) ||
    t.tagIds.some((id) => !catalog?.tags.some((s) => s.id === id))
  )
    issues.push("Sprawdź kategorię i tagi w katalogu CMS.");
  const entries = items.map((u, i) => {
    const m = i ? material.parse(t.materials[i - 1].content) : undefined;
    const sources = [
      ...new Set(
        a!.sources
          .filter(
            (s) =>
              ready(s) &&
              (!m ||
                a!.blocks.some(
                  (b) => m.refs.includes(b.id) && b.sources.includes(s.id),
                )),
          )
          .map((s) => safeLink(s.url)),
      ),
    ];
    const variants = [];
    if (i && !u.approved)
      issues.push(
        "Sprawdź i zatwierdź lub zarchiwizuj materiał „" + u.title + "”.",
      );
    if (sources.length > 30)
      issues.push("CMS obsługuje maksymalnie 30 linków na pozycję.");
    for (const locale of new Set(["en", "pl", ...t.locales])) {
      const v = versions.find((x) => x.item === u.id && x.locale === locale);
      if (locale !== "en" && (!v?.approved || v.source !== u.source)) {
        if (locale === "pl")
          issues.push("Brak aktualnego zatwierdzenia PL · " + u.title);
        else excluded.push(locale.toUpperCase() + " · " + u.title);
        continue;
      }
      if (!u.approved) continue;
      try {
        const data = localize(
          u,
          v ? (v.fields as Texts) : u.fields,
          a!,
          m,
          locale,
        );
        variants.push({ locale, origin: v?.origin ?? "UNSET", data });
        included.push(locale.toUpperCase() + " · " + data.title);
      } catch (e) {
        issues.push(u.title + " · " + (e as Error).message);
      }
    }
    return { id: u.id, kind: u.kind, source: u.source, sources, variants };
  });
  const names =
    entries[0]?.variants
      .filter((v) => v.locale === "pl" || v.locale === "en")
      .map((v) => normalized(v.data.title)) ?? [];
  if (
    !t.cmsId &&
    catalog?.topics.some(
      (x) =>
        names.includes(normalized(x.title)) ||
        (x.article && names.includes(normalized(x.article.title))),
    )
  )
    issues.push(
      "W CMS jest już taki tytuł tematu lub artykułu. Sprawdź możliwy duplikat.",
    );
  const packet = {
    format: 1,
    sourceId: topicId,
    instance: catalog?.instanceId,
    categoryId: t.categoryId,
    tagIds: t.tagIds,
    revision: t.revision,
    entries,
  };
  const hash = createHash("sha256")
    .update(JSON.stringify(packet))
    .digest("hex");
  if (Buffer.byteLength(JSON.stringify(packet)) > 1900000)
    issues.push("Pakiet przekracza limit rozmiaru CMS.");
  const panel = {
    locales: t.locales,
    items,
    versions,
    jobs,
    shipment: t.shipment,
    exportId: t.exportId,
    cmsId: t.cmsId,
    acceptedAt: t.acceptedAt,
    hash,
    issues,
    included,
    excluded,
    spent: await budget(tx),
  };
  return { t, a, packet, panel };
}
export class Delivery {
  constructor(private db: ReturnType<typeof createDatabase>) {}
  async tools(id: string) {
    return atomic(this.db, async (tx) => {
      const { panel, t } = await collect(tx, id);
      const catalog = (
        await tx.catalog.findUniqueOrThrow({ where: { id: "active" } })
      ).data as Catalog;
      const logs = await tx.ideaBatch.findMany({
        where: { topicId: id, kind: { in: ["tags", "review", "translate"] } },
        orderBy: { createdAt: "desc" },
        select: {
          kind: true,
          state: true,
          note: true,
          label: true,
          input: true,
          result: true,
          createdAt: true,
        },
      });
      const jobs = logs.map((j) => {
        const x = j.input as {
          bulk?: boolean;
          locale?: string;
          item?: string;
          revision?: number;
          source?: string;
        };
        return {
          ...j,
          input: undefined,
          bulk: x.bulk,
          locale: x.locale,
          item: x.item,
          source: x.source,
          revision: x.revision,
          result: j.kind === "review" ? j.result : null,
        };
      });
      return {
        items: panel.items,
        versions: panel.versions,
        jobs,
        locales: t.locales,
        ideas: t.tagIdeas,
        tags: catalog.tags,
        names: catalog.tags
          .filter((x) => t.tagIds.includes(x.id))
          .map((x) => x.name),
        spent: panel.spent,
      };
    });
  }
  async plan(topicId: string, raw: unknown) {
    const result = z
      .object({
        action: z.enum(["review", "bulk", "tags", "stop"]),
        locales: z.array(lang).max(15).default([]),
        item: z.uuid().optional(),
        locale: z.union([lang, z.literal("en")]).default("en"),
        version: z.int(),
        count: z.int().nonnegative(),
        confirmMicros: z.int(),
      })
      .safeParse(raw);
    if (!result.success)
      throw new BadRequestException("Sprawdź zakres zlecenia.");
    const v = result.data;
    return atomic(this.db, async (tx) => {
      const { t, a, panel: p } = await collect(tx, topicId);
      if (v.action === "stop")
        return tx.ideaBatch.updateMany({
          where: { topicId, state: "PLANNED" },
          data: { state: "CANCELLED", usedMicros: 0, note: "Zatrzymano serię" },
        });
      if (
        !a ||
        t.deletedAt ||
        t.archived ||
        t.shipment !== "OPEN" ||
        t.articles[0].version !== v.version
      )
        throw new ConflictException(
          "Odśwież warsztat i sprawdź wersję artykułu.",
        );
      if (
        !process.env.ANTHROPIC_API_KEY ||
        v.confirmMicros !== cap ||
        p.spent + cap > daily
      )
        throw new BadRequestException("Sprawdź klucz i dzienny budżet.");
      if (
        await tx.ideaBatch.count({
          where: { topicId, state: { in: ["RUNNING", "QUEUED", "PLANNED"] } },
        })
      )
        throw new ConflictException("Poczekaj na zakończenie zadań.");
      const common = {
        categoryId: t.categoryId,
        topicId,
        model,
        brief: "",
        requested: 1,
        baseVersion: v.version,
        snapshotId: String(t.revision),
      };
      const jobs: Prisma.IdeaBatchCreateManyInput[] = [];
      const add = (
        kind: "review" | "translate" | "tags",
        label: string,
        data: object,
      ) => {
        if (Buffer.byteLength(JSON.stringify(JSON.stringify(data))) > 29500)
          throw new BadRequestException("Zbyt długi materiał · " + label);
        jobs.push({
          ...common,
          id: randomUUID(),
          label,
          kind,
          promptVersion: version(kind),
          input: JSON.parse(JSON.stringify(data)),
          state: jobs.length ? "PLANNED" : "QUEUED",
          reservedMicros: jobs.length ? 0 : cap,
        });
      };
      if (v.action === "bulk") {
        const locales = [...new Set(v.locales)];
        for (const locale of locales)
          for (const u of p.items) {
            const m = t.materials.find((x) => x.id === u.id);
            const old = p.versions.find(
              (x) => x.item === u.id && x.locale === locale,
            );
            if (old || !u.fields.title) continue;
            add("translate", locale + " · " + u.title, {
              bulk: true,
              item: u.id,
              locale,
              revision: 0,
              source: u.source,
              fields: u.fields,
              kind: u.kind,
              type: m ? material.parse(m.content).type : "article",
            });
          }
        if (!jobs.length || jobs.length !== v.count)
          throw new ConflictException(
            "Sprawdź liczbę brakujących tłumaczeń. Odśwież panel.",
          );
        await tx.studioTopic.update({
          where: { id: topicId },
          data: { locales: [...new Set([...t.locales, ...locales])] },
        });
      } else if (v.action === "tags") {
        const catalog = (
          await tx.catalog.findUniqueOrThrow({ where: { id: "active" } })
        ).data as Catalog;
        add("tags", t.title, {
          title: a.title,
          category: t.lastPath,
          article: a.blocks
            .map((b) => b.text)
            .join(" ")
            .slice(0, 10000),
          catalog: catalog.tags.map((t) => t.name).slice(0, 350),
        });
      } else {
        const u = p.items.find((x) => x.id === v.item);
        const old = p.versions.find(
          (x) => x.item === v.item && x.locale === v.locale,
        );
        if (!u || (v.locale !== "en" && (!old || old.source !== u.source)))
          throw new ConflictException("Wybierz aktualny zapisany przekład.");
        const m = t.materials.find((x) => x.id === u.id);
        const content = m ? material.parse(m.content) : undefined;
        add("review", v.locale + " · " + u.title, {
          item: u.id,
          source: u.source,
          locale: v.locale,
          revision: old?.revision ?? 0,
          original: u.fields,
          translation: old?.fields,
          material: content,
          blocks: a.blocks
            .filter((b) => !content || content.refs.includes(b.id))
            .map((b) => ({ id: b.id, refs: b.sources })),
          notes: a.sources
            .filter(ready)
            .map(({ id, claim, location, limitations }) => ({
              id,
              claim,
              location,
              limitations,
            })),
        });
      }
      return tx.ideaBatch.createMany({ data: jobs });
    });
  }
  async read(id: string) {
    return atomic(this.db, async (tx) => (await collect(tx, id)).panel);
  }
  async run(topicId: string, raw: unknown) {
    const parsed = command.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException("Sprawdź język, pola i wersję.");
    const v = parsed.data;
    const out = await atomic(this.db, async (tx) => {
      const { t, a, packet, panel: p } = await collect(tx, topicId);
      if (t.cmsId) return;
      const update = (
        shipment: string,
        exportId: string | null,
        packageHash: string | null,
      ) =>
        tx.studioTopic.update({
          where: { id: topicId, shipment: t.shipment },
          data: { shipment, exportId, packageHash },
        });
      if ("hash" in v) {
        if (
          v.action === "CANCEL" &&
          t.shipment === "READY" &&
          v.hash === t.packageHash
        ) {
          await update("OPEN", null, null);
          return;
        }
        if (v.hash !== p.hash || (p.issues.length && t.shipment !== "SENDING"))
          throw new ConflictException(
            "Dane zmieniły się lub pakiet ma braki. Odśwież widok.",
          );
        if (v.action === "PREPARE" && t.shipment === "OPEN") {
          await update("READY", randomUUID(), p.hash);
          return;
        }
        if (v.action !== "SEND" || !t.exportId || p.hash !== t.packageHash)
          throw new ConflictException("Zatwierdź ponownie pakiet.");
        if (!process.env.AI_STUDIO_WRITE_KEY)
          throw new BadRequestException(
            "Uruchom pnpm pair i zrestartuj obie aplikacje.",
          );
        await update("SENDING", t.exportId, p.hash);
        return { ...packet, exportId: t.exportId };
      }
      if (t.deletedAt || t.archived || t.shipment !== "OPEN")
        throw new ConflictException("Temat jest tylko do odczytu.");
      if (v.action === "ADD") {
        if (!t.locales.includes(v.locale))
          await tx.studioTopic.update({
            where: { id: topicId },
            data: { locales: { push: v.locale } },
          });
        return;
      }
      const u = p.items.find((i) => i.id === v.item);
      const old = p.versions.find(
        (x) => x.item === v.item && x.locale === v.locale,
      );
      if (
        !t.locales.includes(v.locale) ||
        !u ||
        !a ||
        u.source !== v.source ||
        (old?.revision ?? 0) !== v.revision
      )
        throw new ConflictException(
          "Oryginał lub tłumaczenie zmieniło się. Odśwież widok.",
        );
      const row = t.materials.find((m) => m.id === u.id);
      const m = row ? material.parse(row.content) : undefined;
      if (v.action === "GENERATE") {
        if (await tx.ideaBatch.findUnique({ where: { id: v.id } })) return;
        if (!process.env.ANTHROPIC_API_KEY || p.spent + cap > daily)
          throw new BadRequestException("Sprawdź klucz i dostępny budżet.");
        if (
          p.jobs.some((j) => ["QUEUED", "RUNNING", "PLANNED"].includes(j.state))
        )
          throw new ConflictException("Poczekaj na poprzednie tłumaczenie.");
        const data = {
          ...input.parse(v),
          fields: u.fields,
          kind: u.kind,
          type: m?.type ?? "article",
        };
        if (Buffer.byteLength(JSON.stringify(JSON.stringify(data))) > 29500)
          throw new BadRequestException(
            "Tekst przekracza limit jednego tłumaczenia. Przetłumacz ręcznie.",
          );
        await tx.ideaBatch.create({
          data: {
            id: v.id,
            topicId,
            categoryId: t.categoryId,
            kind: "translate",
            input: data,
            baseVersion: t.articles[0].version,
            requested: 1,
            label: v.locale + " · " + u.title,
            model,
            brief: "",
            promptVersion: version("translate"),
            snapshotId: u.source,
            state: "QUEUED",
            reservedMicros: cap,
          },
        });
        return;
      }
      if (Object.keys(v.fields).some((k) => !Object.hasOwn(u.fields, k)))
        throw new BadRequestException("Nieznane pola.");
      if (v.approved) localize(u, v.fields, a, m, v.locale);
      await tx.localText.create({
        data: {
          topicId,
          ...input.parse(v),
          revision: v.revision + 1,
          fields: v.fields,
          approved: v.approved,
          origin: v.origin,
        },
      });
    });
    if (out) {
      let response: Response;
      try {
        response = await fetch(
          "http://127.0.0.1:3001/api/v1/integrations/ai-studio/import",
          {
            method: "POST",
            headers: {
              Authorization: "Bearer " + process.env.AI_STUDIO_WRITE_KEY,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(out),
            redirect: "error",
            signal: AbortSignal.timeout(30000),
          },
        );
      } catch {
        throw new ServiceUnavailableException(
          "Brak potwierdzenia CMS. Ponów ten sam eksport.",
        );
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        if ([400, 401, 404, 413, 422].includes(response.status))
          await this.db.studioTopic.updateMany({
            where: { id: topicId, shipment: "SENDING", exportId: out.exportId },
            data: { shipment: "READY" },
          });
        throw new ConflictException(
          response.status === 401
            ? "Sprawdź konfigurację pnpm pair."
            : result?.message || "Brak potwierdzenia. Ponów eksport.",
        );
      }
      const ack = z
        .object({
          topicId: z.uuid(),
          sourceId: z.literal(topicId),
          exportId: z.literal(out.exportId),
          acceptedAt: z.iso.datetime(),
        })
        .safeParse(result);
      if (!ack.success)
        throw new ConflictException(
          "Nieprawidłowe potwierdzenie. Ponów eksport.",
        );
      await this.db.studioTopic.updateMany({
        where: { id: topicId, shipment: "SENDING", exportId: out.exportId },
        data: {
          shipment: "DONE",
          cmsId: ack.data.topicId,
          acceptedAt: new Date(ack.data.acceptedAt),
        },
      });
    }
    return this.read(topicId);
  }
}
