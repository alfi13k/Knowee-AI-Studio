import { matchTags } from "./editor";
import { atomic, budget } from "./batches";
import { daily } from "./prompts";
import { Delivery } from "./delivery";
import { Materials } from "./materials";
import { registry } from "./prompts";
import { Workshop } from "./workshop";
import { findSources } from "./writing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Batches } from "./batches";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Headers,
  Body,
  Module,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { z } from "zod";
import { form, path, normalized, type Catalog } from "@kai/contracts";
import { createDatabase } from "@kai/database";
import { download } from "./sync";
const db = createDatabase(z.string().url().parse(process.env.DATABASE_URL));
const where = { id: "active" };
function guard(key: string) {
  if (key !== "studio") throw new ForbiddenException();
}
@Controller()
class Studio {
  @Get("costs") async costs() {
    const data = (await db.catalog.findUnique({ where }))?.data as
      Catalog | undefined;
    const names = new Map(
      data?.categories.map((c) => [c.id, path(data.categories, c.id)]),
    );
    const rows = await db.ideaBatch.findMany({
      where: { model: { not: "manual" } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        kind: true,
        topicId: true,
        topic: { select: { title: true } },
        categoryId: true,
        promptVersion: true,
        createdAt: true,
        model: true,
        label: true,
        usedMicros: true,
        reservedMicros: true,
        state: true,
      },
    });
    return {
      daily,
      spent: await budget(db),
      rows: rows.map((r) => ({
        ...r,
        category: names.get(r.categoryId) ?? r.categoryId,
        task: r.kind ?? r.promptVersion.split("-")[0],
      })),
    };
  }
  @Get("topics/:id/tools") tools(@Param("id") id: string) {
    return this.delivery.tools(this.uuid(id));
  }
  @Post("topics/:id/tools") plan(
    @Param("id") id: string,
    @Headers("x-studio") k: string,
    @Body() raw: unknown,
  ) {
    guard(k);
    return this.delivery.plan(this.uuid(id), raw);
  }
  @Post("topics/:id/add-tag") async addTag(
    @Param("id") id: string,
    @Headers("x-studio") k: string,
    @Body() raw: unknown,
  ) {
    guard(k);
    const v = z
      .object({
        name: z.string().min(2).max(80),
        parentId: z.uuid().nullable(),
      })
      .safeParse(raw);
    const key = process.env.AI_STUDIO_WRITE_KEY;
    if (!v.success || !key)
      throw new BadRequestException(
        "Sprawdź nazwę tagu i konfigurację pnpm pair.",
      );
    const t = await db.studioTopic.findUnique({
      where: {
        id: this.uuid(id),
        archived: false,
        deletedAt: null,
        shipment: "OPEN",
      },
    });
    if (!t?.tagIdeas.includes(v.data.name))
      throw new ConflictException("Odśwież propozycje tagów.");
    const catalog = await db.catalog.findUniqueOrThrow({ where });
    const response = await fetch(
      "http://127.0.0.1:3001/api/v1/integrations/ai-studio/tags",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...v.data, instance: catalog.instanceId }),
        signal: AbortSignal.timeout(10000),
        redirect: "error",
      },
    ).catch(() => null);
    if (!response?.ok)
      throw new ConflictException(
        "Nie zapisano tagu. Sprawdź połączenie z aktualnym CMS oraz nazwę.",
      );
    const tag = z.object({ id: z.uuid() }).parse(await response.json());
    await this.sync();
    await atomic(db, async (tx) => {
      const d = (await tx.catalog.findUniqueOrThrow({ where })).data as Catalog;
      if (!d.tags.some((x) => x.id === tag.id))
        throw new ConflictException(
          "Tag zapisany w CMS. Zsynchronizuj katalog i ponów przypisanie.",
        );
      const now = await tx.studioTopic.findUniqueOrThrow({
        where: { id, shipment: "OPEN", archived: false, deletedAt: null },
      });
      await matchTags(tx, id, now.tagIdeas, now.tagIds, "", [tag.id]);
    });
    return tag;
  }

  private delivery = new Delivery(db);
  @Get("topics/:id/local") local(@Param("id") id: string) {
    return this.delivery.read(this.uuid(id));
  }
  @Post("topics/:id/local") changeLocal(
    @Param("id") id: string,
    @Headers("x-studio") k: string,
    @Body() body: unknown,
  ) {
    guard(k);
    return this.delivery.run(this.uuid(id), body);
  }
  private materials = new Materials(db);
  @Get("prompts") async prompts() {
    return {
      ...registry(),
      runs: await db.ideaBatch.findMany({
        where: { model: { startsWith: "claude-" } },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          label: true,
          createdAt: true,
          promptVersion: true,
          state: true,
          model: true,
          usedMicros: true,
        },
      }),
    };
  }
  @Get("prompts/:id") async prompt(@Param("id") id: string) {
    const row = await db.ideaBatch.findUnique({
      where: { id: this.uuid(id) },
      select: { requestBody: true, usage: true },
    });
    if (!row) throw new NotFoundException();
    return row;
  }
  @Get("topics/:id/materials") materialsList(@Param("id") id: string) {
    return this.materials.list(this.uuid(id));
  }
  @Post("topics/:id/materials") material(
    @Headers("x-studio") k: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    guard(k);
    return this.materials.save(this.uuid(id), b);
  }
  private workshop = new Workshop(db);
  @Post("sources/search") sources(
    @Headers("x-studio") k: string,
    @Body("query") query: unknown,
  ) {
    guard(k);
    return findSources(query);
  }
  @Get("topics/:id/article") article(@Param("id") id: string) {
    return this.workshop.read(this.uuid(id));
  }
  @Get("topics/:id/article/:version") previous(
    @Param("id") id: string,
    @Param("version") version: string,
  ) {
    return this.workshop.previous(this.uuid(id), Number(version));
  }
  @Post("topics/:id/article") saveArticle(
    @Headers("x-studio") k: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    guard(k);
    return this.workshop.save(this.uuid(id), body);
  }
  private batches = new Batches(db);
  @Get("batches") batchesList() {
    return this.batches.list();
  }
  @Post("batches") async submit(
    @Headers("x-studio") k: string,
    @Body() body: unknown,
  ) {
    guard(k);
    await this.fresh();
    return this.batches.submit(body);
  }
  @Post("batches/:id/cancel") cancel(
    @Headers("x-studio") k: string,
    @Param("id") id: string,
  ) {
    guard(k);
    return this.batches.cancel(this.uuid(id));
  }
  @Post("proposals/:id") async decide(
    @Headers("x-studio") k: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    guard(k);
    if ((body as { action?: string })?.action === "ACCEPT") await this.fresh();
    return this.batches.decide(this.uuid(id), body);
  }
  private async fresh() {
    await this.sync();
    if (this.error) throw new ConflictException(this.error);
  }
  private running?: Promise<void>;
  private error = "";
  private timer?: NodeJS.Timeout;
  onModuleInit() {
    this.batches.start();
    void this.sync();
    this.timer = setInterval(() => void this.sync(), 900000);
  }
  async onModuleDestroy() {
    this.batches.stop();
    clearInterval(this.timer);
    await db.$disconnect();
  }
  private sync() {
    return (this.running ??= this.refresh()
      .catch(() => {
        this.error =
          "Brak aktualizacji. Sprawdź CMS, połączenie i klucz parowania. Zachowano ostatni poprawny katalog.";
      })
      .finally(() => {
        this.running = undefined;
      }));
  }
  private async refresh() {
    const prev = await db.catalog.findUnique({ where });
    const data = await download(prev);
    if (data) {
      const state = {
        snapshotId: data.snapshotId,
        instanceId: data.instanceId,
        data,
      };
      await db.catalog.upsert({
        where,
        create: { ...where, ...state },
        update: state,
      });
    } else await db.catalog.update({ where, data: { syncedAt: new Date() } });
    this.error = "";
  }
  @Get("catalog") async catalog() {
    await this.running;
    const row = await db.catalog.findUnique({ where });
    return {
      data: row?.data ?? null,
      syncedAt: row?.syncedAt ?? null,
      error: this.error,
    };
  }
  @Post("catalog/refresh") async reload(@Headers("x-studio") k: string) {
    guard(k);
    await this.sync();
    return this.catalog();
  }
  @Post("topics/:id/trash") async trash(
    @Headers("x-studio") k: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    guard(k);
    const v = z
      .object({ restore: z.boolean(), revision: z.int() })
      .safeParse(raw);
    if (!v.success) throw new BadRequestException();
    const r = await db.studioTopic.updateMany({
      where: {
        id: this.uuid(id),
        revision: v.data.revision,
        shipment: "OPEN",
        deletedAt: v.data.restore ? { not: null } : null,
        tasks: { none: { state: { in: ["RUNNING", "QUEUED", "PLANNED"] } } },
      },
      data: { deletedAt: v.data.restore ? null : new Date() },
    });
    if (!r.count)
      throw new ConflictException(
        "Temat zablokowany lub zmieniony. Poczekaj na zakończenie zadań i odśwież listę.",
      );
    return { id };
  }
  @Get("topics") async list(
    @Query("categoryId") categoryId?: string,
    @Query("q") q?: string,
  ) {
    const rows = await db.studioTopic.findMany({
      include: {
        articles: {
          orderBy: { version: "desc" },
          take: 1,
          select: { content: true, approved: true, topicRevision: true },
        },
      },
      where: {
        categoryId: categoryId ? this.uuid(categoryId) : undefined,
        title: { contains: q, mode: "insensitive" },
      },
      orderBy: { updatedAt: "desc" },
    });
    return rows.map(({ articles, ...row }) => {
      const a = articles[0]?.content as
        | {
            title: string;
            lead: string;
            blocks: { type: string; text: string }[];
          }
        | undefined;
      return {
        ...row,
        articles: articles.map(({ approved, topicRevision }) => ({
          approved,
          topicRevision,
        })),
        articleTitle: a?.title,
        preview: (
          a?.blocks
            .filter((b) => ["paragraph", "info", "quote"].includes(b.type))
            .map((b) => b.text)
            .join(" ") ||
          a?.lead ||
          ""
        ).slice(0, 500),
      };
    });
  }
  private uuid(id: string) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException();
    return id;
  }
  @Get("topics/:id") async one(@Param("id") id: string) {
    const topic = await db.studioTopic.findUnique({
      where: { id: this.uuid(id) },
    });
    if (!topic) throw new NotFoundException();
    return topic;
  }
  @Post("topics") create(@Headers("x-studio") k: string, @Body() b: unknown) {
    guard(k);
    return this.save(b);
  }
  @Patch("topics/:id") update(
    @Headers("x-studio") k: string,
    @Body() b: unknown,
    @Param("id") id: string,
  ) {
    guard(k);
    return this.save(b, this.uuid(id));
  }
  private async save(body: unknown, id?: string) {
    const v = form.safeParse(body);
    if (!v.success || !!id !== !!v.data.revision)
      throw new BadRequestException(
        "Sprawdź tytuł, zakres, kategorię i wersję.",
      );
    const { revision, ...values } = v.data;
    const title = normalized(values.title),
      scope = normalized(values.scope);
    if (!title || !scope)
      throw new BadRequestException("Wpisz tytuł i zakres.");
    const identity = createHash("sha256")
      .update(JSON.stringify(["pl", title, scope]))
      .digest("hex");
    try {
      return await db.$transaction(async (tx) => {
        const data = (await tx.catalog.findUnique({ where }))?.data as
          Catalog | undefined;
        if (
          !data?.categories.some(
            (c) => c.id === values.categoryId && c.isActive,
          ) ||
          values.tagIds.some((t) => !data.tags.some((n) => n.id === t))
        )
          throw new BadRequestException("Wybierz aktualną kategorię i tagi.");
        if (
          !values.archived &&
          data.topics.some(
            (t) =>
              [t.title, t.article?.title ?? ""].some(
                (s) => normalized(s) === title,
              ) && normalized(t.scope) === scope,
          )
        )
          throw new ConflictException("Taki tytuł i zakres są już w CMS.");
        const fields = {
          ...values,
          identity,
          lastPath: path(data.categories, values.categoryId),
        };
        const row = id
          ? await tx.studioTopic.update({
              where: { id, revision, shipment: "OPEN", deletedAt: null },
              data: { ...fields, revision: { increment: 1 } },
            })
          : await tx.studioTopic.create({ data: fields });
        await tx.auditEvent.create({
          data: { topicId: row.id, revision: row.revision, data: fields },
        });
        return row;
      });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "P2002")
        throw new ConflictException(
          "Taki pomysł już istnieje. Sprawdź również archiwum i kosz.",
        );
      if (code === "P2025")
        throw new ConflictException(
          "Pomysł zmieniono w innym oknie. Odśwież stronę.",
        );
      throw e;
    }
  }
}
@Module({ controllers: [Studio] })
class App {}
async function start() {
  const app = await NestFactory.create<NestExpressApplication>(App);
  app.useBodyParser("json", { limit: "1mb" });
  app.setGlobalPrefix("api/v1");
  app.enableShutdownHooks();
  await app.listen(3101, "127.0.0.1");
}
void start();
