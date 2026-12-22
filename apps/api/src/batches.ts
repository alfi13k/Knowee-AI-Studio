import { translate } from "./language";
import { write } from "./writing";
import { article } from "@kai/contracts";
import { BadRequestException, ConflictException } from "@nestjs/common";
import {
  series,
  decision,
  path,
  normalized,
  type Catalog,
  type Dashboard,
} from "@kai/contracts";
import type { Prisma, createDatabase } from "@kai/database";
import { hash, compare, corpus, generate } from "./ideas";
import { model, cap, daily } from "./prompts";
import { derive } from "./derive";
type Db = ReturnType<typeof createDatabase>;
const active = { id: "active" };
export async function budget(tx: Prisma.TransactionClient) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const rows = await tx.ideaBatch.findMany({
    where: {
      OR: [
        { createdAt: { gte: today } },
        { state: { in: ["RUNNING", "QUEUED"] } },
      ],
    },
    select: { usedMicros: true, reservedMicros: true },
  });
  return rows.reduce((v, r) => v + (r.usedMicros ?? r.reservedMicros), 0);
}
async function catalog(tx: Prisma.TransactionClient) {
  const c = await tx.catalog.findUnique({ where: active });
  if (!c) throw new ConflictException("Najpierw pobierz katalog CMS.");
  return c.data as Catalog;
}
export async function atomic<T>(
  db: Db,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  try {
    return await db.$transaction(fn, {
      isolationLevel: "Serializable",
      timeout: 12000,
    });
  } catch (e) {
    if (
      ["P2002", "P2034", "P2025"].includes((e as { code?: string }).code ?? "")
    )
      throw new ConflictException(
        "Konflikt zapisu lub duplikat. Odśwież serię.",
      );
    throw e;
  }
}
export class Batches {
  constructor(private db: Db) {}
  private timer?: NodeJS.Timeout;
  private working = false;
  private pending?: { id: string; controller: AbortController };
  start() {
    this.timer = setInterval(
      () =>
        void this.tick().catch(() =>
          console.warn("Kolejka Studio chwilowo niedostępna"),
        ),
      3000,
    );
  }
  stop() {
    clearInterval(this.timer);
    this.pending?.controller.abort();
  }
  async list(): Promise<Dashboard> {
    const data = await catalog(this.db),
      pool = await corpus(this.db, data);
    const rows = await this.db.ideaBatch.findMany({
      where: { topicId: null },
      orderBy: { createdAt: "desc" },
      include: {
        proposals: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    });
    return {
      enabled: !!process.env.ANTHROPIC_API_KEY,
      model,
      cap,
      daily,
      spent: await budget(this.db),
      batches: rows.map((b) => ({
        ...b,
        createdAt: b.createdAt.toISOString(),
        proposals: b.proposals.map((p) => ({ ...p, ...compare(p, pool) })),
      })),
    };
  }
  async submit(body: unknown) {
    const result = series.safeParse(body);
    if (!result.success)
      throw new BadRequestException(
        "Sprawdź kategorię, liczbę i treść propozycji.",
      );
    const { id, brief, categoryId, count, manual, confirmMicros } = result.data;
    if (!manual && (!process.env.ANTHROPIC_API_KEY || confirmMicros !== cap))
      throw new BadRequestException("Skonfiguruj klucz i potwierdź limit.");
    return atomic(this.db, async (tx) => {
      const old = await tx.ideaBatch.findUnique({ where: { id } });
      if (old) return { id };
      const data = await catalog(tx);
      if (!data.categories.some((c) => c.id === categoryId && c.isActive))
        throw new ConflictException("Kategoria niedostępna.");
      if (!manual && (await budget(tx)) + cap > daily)
        throw new ConflictException("Dzienny limit Studio został osiągnięty.");
      await tx.ideaBatch.create({
        data: {
          id,
          brief,
          categoryId,
          label: path(data.categories, categoryId),
          snapshotId: data.snapshotId,
          requested: manual?.length ?? count,
          model: manual ? "manual" : model,
          promptVersion: "ideas-en-1",
          reservedMicros: manual ? 0 : cap,
          usedMicros: manual ? 0 : null,
          state: manual ? "DONE" : "QUEUED",
          proposals: manual
            ? { create: manual.map((v) => ({ ...v, semantic: [] })) }
            : undefined,
        },
      });
      return { id };
    });
  }
  async cancel(id: string) {
    const queued = await this.db.ideaBatch.updateMany({
      where: { id, state: "QUEUED" },
      data: { state: "CANCELLED", usedMicros: 0 },
    });
    if (!queued.count) {
      const r = await this.db.ideaBatch.updateMany({
        where: { id, state: "RUNNING" },
        data: {
          state: "CANCELLED",
          note: "Przerwano. Koszt może zostać naliczony.",
        },
      });
      if (!r.count) throw new ConflictException("Zadanie już zakończone.");
      if (this.pending?.id === id) this.pending.controller.abort();
    }
    return { id };
  }
  private async tick() {
    if (this.working) return;
    this.working = true;
    try {
      const b = this.db.ideaBatch;
      await b.updateMany({
        where: { state: "RUNNING", leaseUntil: { lt: new Date() } },
        data: {
          state: "UNKNOWN",
          note: "Utracono połączenie. Sprawdź użycie w Anthropic przed kolejną serią.",
        },
      });
      const job = await b.findFirst({
        where: { state: "QUEUED" },
        orderBy: { createdAt: "asc" },
      });
      if (!job) return;
      const data = await catalog(this.db);
      if (
        job.model !== model ||
        !job.promptVersion.endsWith("-en-1") ||
        !process.env.ANTHROPIC_API_KEY ||
        (!job.topicId && job.snapshotId !== data.snapshotId)
      ) {
        await b.updateMany({
          where: { id: job.id, state: "QUEUED" },
          data: {
            state: "FAILED",
            usedMicros: 0,
            note: "Zmieniony model, katalog lub brak klucza. Utwórz nową serię.",
          },
        });
        return;
      }
      const pool = job.topicId ? [] : await corpus(this.db, data);
      const claim = await b.updateMany({
        where: { id: job.id, state: "QUEUED" },
        data: { state: "RUNNING", leaseUntil: new Date(Date.now() + 120000) },
      });
      if (!claim.count) return;
      const controller = new AbortController();
      this.pending = { id: job.id, controller };
      const where = { id: job.id, state: "RUNNING" };
      const record = async (request: object) => {
        await b.update({
          where,
          data: { requestBody: JSON.parse(JSON.stringify(request)) },
        });
      };
      try {
        if (job.topicId && job.baseVersion) {
          const base = await this.db.articleVersion.findUniqueOrThrow({
            where: {
              topicId_version: {
                topicId: job.topicId,
                version: job.baseVersion,
              },
            },
          });
          if (job.kind === "translate") {
            const result = await translate(
              job.input,
              AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
              record,
            );
            await b.update({ where, data: result });
            return;
          }
          if (job.kind) {
            const result = await derive(
              job,
              article.parse(base.content),
              AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
              record,
            );
            const { items, ...receipt } = result;
            await b.update({
              where,
              data: {
                ...receipt,
                materials: {
                  create: items.map((content) => ({
                    topicId: job.topicId!,
                    kind: job.kind!,
                    baseVersion: job.baseVersion!,
                    content,
                    state: "DRAFT",
                    versions: {
                      create: {
                        revision: 1,
                        baseVersion: job.baseVersion!,
                        content,
                        state: "DRAFT",
                        action: "AI",
                      },
                    },
                  })),
                },
              },
            });
            return;
          }
          const result = await write(
            job,
            article.parse(base.content),
            AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
            record,
          );
          await b.update({ where, data: result });
          return;
        }
        const { proposals, ...receipt } = await generate(
          job,
          pool,
          AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
          record,
        );
        await b.update({
          where,
          data: {
            ...receipt,
            state: proposals.length ? "DONE" : "FAILED",
            proposals: { create: proposals },
          },
        });
      } catch (e) {
        const code = (e as Error).message;
        const refused = [
          "oversize",
          "400",
          "401",
          "403",
          "404",
          "429",
        ].includes(code);
        await b.updateMany({
          where,
          data: refused
            ? {
                state: "FAILED",
                usedMicros: 0,
                note:
                  code === "oversize"
                    ? "Skróć materiały wejściowe. Nie wysłano żądania."
                    : "Anthropic HTTP " +
                      code +
                      " · sprawdź klucz, dostęp i limity.",
              }
            : {
                state: "UNKNOWN",
                note: "Nie potwierdzono kosztu. Sprawdź użycie w Anthropic. Bez automatycznej ponownej próby.",
              },
        });
      }
    } finally {
      this.working = false;
      this.pending = undefined;
    }
  }
  async decide(id: string, body: unknown) {
    const result = decision.safeParse(body);
    if (!result.success)
      throw new BadRequestException("Uzupełnij tytuł i zakres.");
    const { revision, action, reason, signature, title, scope } = result.data;
    return atomic(this.db, async (tx) => {
      const p = await tx.proposal.findUniqueOrThrow({
        where: { id, revision },
        include: { batch: true },
      });
      if (p.status !== (action === "REOPEN" ? "REJECTED" : "PENDING"))
        throw new ConflictException("Ta propozycja ma już decyzję.");
      const { categoryId } = p.batch,
        data = await catalog(tx);
      const changed = p.title !== title || p.scope !== scope;
      if (changed && action !== "EDIT")
        throw new ConflictException("Zapisz korektę przed decyzją.");
      const current = compare({ ...p, title, scope }, await corpus(tx, data));
      let topicId: string | undefined;
      if (action === "ACCEPT") {
        if (signature !== current.signature)
          throw new ConflictException(
            "Zmieniły się porównania. Odśwież serię.",
          );
        if (
          current.matches.some(
            (m) =>
              m.exact &&
              (!m.key.startsWith("proposal:") || m.origin === "Odrzucone"),
          )
        )
          throw new ConflictException("Taki temat już istnieje.");
        if (current.matches.length && !reason)
          throw new BadRequestException("Uzasadnij odrębny zakres.");
        if (!data.categories.some((c) => c.isActive && c.id === categoryId))
          throw new ConflictException("Kategoria niedostępna.");
        const fields = {
          title,
          scope,
          categoryId,
          lastPath: path(data.categories, categoryId),
          tagIds: [],
          identity: hash(["pl", normalized(title), normalized(scope)]),
        };
        const row = await tx.studioTopic.create({ data: fields });
        topicId = row.id;
        await tx.auditEvent.create({
          data: { topicId, revision: 1, data: { ...fields, proposalId: id } },
        });
      }
      await tx.duplicateDecision.create({
        data: {
          proposalId: id,
          revision,
          action,
          reason,
          compared: { ...current, previous: [p.title, p.scope], title, scope },
        },
      });
      return tx.proposal.update({
        where: { id, revision },
        data: {
          title,
          scope,
          revision: { increment: 1 },
          status: topicId
            ? "ACCEPTED"
            : action === "REJECT"
              ? "REJECTED"
              : "PENDING",
          topicId,
        },
      });
    });
  }
}
