import {
  findSurprise,
  proposal,
  idea,
  choice,
  discover,
  type Article,
} from "./discovery.ts";
import type { SearchProvider } from "./contracts.ts";
import { OnlineSearch } from "./search.ts";
import { binary, type Attachment } from "./media.ts";
import { Gateway, ApiError, models } from "./gateway.ts";
import { makeTurn, isQuiet } from "./rhythm.ts";
import { localTime } from "./hinata.ts";

type Row = { id: string; content: string; due: number; created: number };
export class Conversation {
  gateway: Gateway;
  processing = false;
  private discovering = false;
  typingUntil = 0;
  provider: SearchProvider;
  constructor(
    gateway: Gateway,
    now = Date.now(),
    provider: SearchProvider = new OnlineSearch(),
  ) {
    this.provider = provider;
    this.gateway = gateway;
    this.db.exec(
      "update inbox set stage='failed',error='INTERRUPTED' where stage='running'",
    );
    this.db.prepare("delete from outbox where due<?").run(now - 120000);
  }
  get e() {
    return this.gateway.engine;
  }
  get db() {
    return this.e.db;
  }
  get waiting() {
    return !!this.db
      .prepare("select 1 from inbox where stage='waiting' limit 1")
      .get();
  }
  get autoDiscovery() {
    const model = models.parse(this.e.get("model"));
    return (
      !model.startsWith("mock-") &&
      this.e.get("discoveryConsent") === model &&
      this.gateway.connection(model).enabled
    );
  }
  discoveryDay(now: number) {
    const local = localTime(this.e.profile().profile, new Date(now));
    return local
      ? new Intl.DateTimeFormat("sv-SE", { timeZone: local.zone }).format(now)
      : null;
  }
  status(now = Date.now()) {
    const next = this.db
      .prepare("select due,later from outbox order by due limit 1")
      .get();
    const error = this.db
      .prepare("select error from inbox order by rowid desc limit 1")
      .get()?.error;
    return {
      pending: this.processing || this.waiting || !!next,
      typing: this.processing || (!!next && Number(next.due) - now < 1700),
      error: error || null,
      discovery: this.autoDiscovery,
      followups: this.e.get("followups") !== "off",
      last: this.db
        .prepare("select id from messages order by rowid desc limit 1")
        .get()?.id,
    };
  }
  enqueue(
    content: string,
    reply: string | null,
    key: string,
    now = Date.now(),
    attachment?: Attachment,
  ) {
    if (this.db.prepare("select 1 from request_keys where key=?").get(key))
      throw new ApiError(409, "REQUEST_CONFLICT");
    const seen = this.db
      .prepare(
        "select content,reply from inbox join events using(id) join messages using(id) where requestKey=?",
      )
      .get(key);
    if (seen) {
      if (seen.content !== content || seen.reply !== reply)
        throw new ApiError(409, "REQUEST_CONFLICT");
      return;
    }
    if (
      reply &&
      !this.db.prepare("select 1 from messages where id=?").get(reply)
    )
      throw new ApiError(404, "MESSAGE_NOT_FOUND");
    this.e.atomic(() => {
      this.db.exec("delete from outbox");
      const { id, e } = this.e.message("user", content, reply);
      if (attachment) {
        this.db
          .prepare("update messages set medium=? where id=?")
          .run(attachment.kind, id);
        if (attachment.kind === "lookup")
          this.db.prepare("update messages set lookup=? where id=?").run(
            JSON.stringify({
              query: attachment.query,
              source: attachment.source ?? "wiki",
            }),
            id,
          );
        const blob = binary(attachment);
        if (blob)
          this.db
            .prepare("insert into attachments values(?,?,?,?)")
            .run(
              id,
              blob.mime,
              blob.bytes,
              Number(attachment.kind === "image" && attachment.vision),
            );
      }
      if (!["web", "image", "lookup"].includes(attachment?.kind || ""))
        this.e.memory.extract(e, id);
      this.db
        .prepare(
          "insert into inbox(id,requestKey,due,stage) values(?,?,?,'waiting')",
        )
        .run(id, key, now + (attachment?.kind === "call" ? 0 : 1850));
    });
    this.typingUntil = 0;
  }
  typing(now = Date.now()) {
    this.typingUntil = now + 2800;
    this.db.exec("delete from outbox where later=1");
  }
  attach(id: string, article: Article) {
    this.db
      .prepare("update messages set medium='web',article=? where id=?")
      .run(JSON.stringify(article), id);
  }
  // Reserve one attempt per character day before network I/O. Never backfill.
  async surprise(now = Date.now()) {
    const local = localTime(this.e.profile().profile, new Date(now));
    if (
      !local ||
      !(
        (local.time >= "12:10" && local.time < "14:00") ||
        (local.time >= "18:45" && local.time < "22:30")
      )
    )
      return;
    const day = this.discoveryDay(now)!;
    if (this.e.get("discoveryDay") === day) return;
    const idle = () => {
      if (
        !this.autoDiscovery ||
        this.typingUntil > now ||
        this.status(now).pending
      )
        return false;
      const last = this.db
        .prepare(
          "select content,created from events where actor='user' and source='chat' order by rowid desc limit 1",
        )
        .get();
      return (
        !!last &&
        now - Number(last.created) > 600000 &&
        !(
          isQuiet(String(last.content)) &&
          now - Number(last.created) < 12 * 3600000
        ) &&
        now -
          Number(
            this.db.prepare("select lastLater from dialogue").get()?.lastLater,
          ) >
          3600000
      );
    };
    if (!idle() || this.discovering) return;
    return this.shareDiscovery(idle, { day, now });
  }
  async discoverNow() {
    const available = () => !this.status().pending;
    if (this.discovering || !available()) throw new ApiError(409, "BUSY");
    return this.shareDiscovery(available);
  }
  private async shareDiscovery(
    available: () => boolean,
    scheduled?: { day: string; now: number; topic?: typeof proposal._output },
  ) {
    const model = models.parse(this.e.get("model"));
    if (model.startsWith("mock-")) throw new ApiError(403, "DISCOVERY_MODEL");
    if (
      scheduled &&
      (!this.autoDiscovery || this.e.get("discoveryDay") === scheduled.day)
    )
      return;
    const outcome = (code: string) =>
      this.e.set(
        "lastDiscovery",
        JSON.stringify({ code, at: Date.now(), manual: !scheduled }),
      );
    this.discovering = true;
    try {
      const before = this.status().last;
      const version = this.e.profile().version;
      const current = () =>
        available() &&
        before === this.status().last &&
        this.e.get("model") === model &&
        this.e.profile().version === version &&
        (!scheduled || this.autoDiscovery);
      if (scheduled) this.e.set("discoveryDay", scheduled.day);
      const previous = this.db
        .prepare(
          "select json_extract(article,'$.url') url,json_extract(article,'$.title') title from messages where article is not null order by rowid desc",
        )
        .all();
      const seen = new Set(previous.map((row) => String(row.url)));
      const request: typeof idea._output =
        scheduled?.topic ??
        (await this.gateway.explore(
          model,
          idea,
          {
            recent: previous.slice(0, 12).map((row) => String(row.title)),
          },
          !scheduled,
        ));
      const requests: (typeof proposal._output)[] = [];
      if (request.query !== null) {
        requests.push({ source: request.source, query: request.query });
        if (
          !scheduled &&
          request.backup &&
          (request.backup.query !== request.query ||
            request.backup.source !== request.source)
        )
          requests.push(request.backup);
      }
      const result = requests.length
        ? await findSurprise(
            this.provider,
            requests,
            seen,
            current,
            (query, articles) =>
              this.gateway.explore(
                model,
                choice,
                { query, articles },
                !scheduled,
              ),
          )
        : { reason: "NO_IDEA" };
      const found = "found" in result ? result.found : undefined;
      if (!current() || !found) {
        const reason = !current() ? "BUSY" : (result.reason ?? "NO_RESULTS");
        if (!scheduled && reason === "DECLINED_SHARE" && "preview" in result) {
          outcome(reason);
          return result.preview;
        }
        if (!scheduled)
          throw new ApiError(
            reason === "BUSY" ? 409 : reason === "SEARCH_FAILED" ? 502 : 404,
            reason,
          );
        outcome(reason);
        return;
      }
      this.e.atomic(() => {
        const sent = this.e.bilingual(found);
        this.attach(sent.id, found.article);
        if (found.article.source === "music") {
          const song = found.article;
          this.e.db
            .prepare(
              "insert into media_items(id,kind,title,url,mode,actor,created) values(?,'music',?,?,'external','hinata',?) on conflict(kind,url) do nothing",
            )
            .run(
              crypto.randomUUID(),
              song.title + " · " + song.snippet.split(" · ")[0],
              song.url,
              Date.now(),
            );
          const note = {
            actor: "hinata",
            scope: "private" as const,
            source: "media" as const,
            content: "翔陽分享咗《" + song.title + "》：" + found.zh,
          };
          this.e.memory.add(note, this.e.memory.record(note), "翔陽的選曲", 6);
        }
        if (scheduled)
          this.db.prepare("update dialogue set lastLater=?").run(scheduled.now);
      });
      outcome("SHARED");
    } catch (error) {
      outcome(error instanceof ApiError ? error.message : "SERVER_ERROR");
      throw error;
    } finally {
      this.discovering = false;
    }
  }
  async tick(now = Date.now()) {
    if (this.processing) return;
    const first = this.db
      .prepare(
        "select due from inbox where stage='waiting' order by rowid limit 1",
      )
      .get();
    if (!first) {
      const next = this.db
        .prepare("select * from outbox where due<=? order by due limit 1")
        .get(now);
      if (!next || this.typingUntil > now) return;
      if (next.topic) {
        // Consume once before any external request. Stale legacy preset jobs are ignored.
        this.db.prepare("delete from outbox where id=?").run(next.id);
        const topic = proposal.safeParse(
          next.ja === "" ? JSON.parse(String(next.topic)) : null,
        );
        const day = this.discoveryDay(now);
        const available = () =>
          this.typingUntil <= now &&
          !this.status(now).pending &&
          this.e.get("followups") !== "off";
        if (
          day &&
          topic.success &&
          next.ja === "" &&
          !this.discovering &&
          available() &&
          now - Number(next.due) <= 120000 &&
          localTime(this.e.profile().profile, new Date(now))?.period !== "深夜"
        ) {
          await this.shareDiscovery(available, { day, now, topic: topic.data });
        }
        return;
      }
      this.e.atomic(() => {
        if (
          !this.db.prepare("delete from outbox where id=?").run(next.id).changes
        )
          return;
        if (
          now - Number(next.due) > 120000 ||
          (next.later &&
            (this.e.get("followups") === "off" ||
              localTime(this.e.profile().profile, new Date(now))?.period ===
                "深夜"))
        )
          return;
        this.e.bilingual({
          ja: String(next.ja),
          zh: String(next.zh),
        });

        if (next.later)
          this.db.prepare("update dialogue set lastLater=?").run(now);
      });
      return;
    }
    const deadline = Number(first.due) + 11500;
    if (
      now < deadline &&
      (this.typingUntil > now ||
        this.db
          .prepare("select 1 from inbox where stage='waiting' and due>?")
          .get(now))
    )
      return;
    const batch = this.db
      .prepare(
        "select i.id,e.content,i.due,e.created from inbox i join events e using(id) where stage='waiting' order by i.rowid limit 16",
      )
      .all() as Row[];
    const stop = batch.findIndex(
      (item) =>
        this.db.prepare("select lookup from messages where id=?").get(item.id)
          ?.lookup,
    );
    if (stop >= 0) batch.splice(stop + 1);
    this.processing = true;
    try {
      this.e.atomic(() => {
        for (const item of batch)
          this.db
            .prepare("update inbox set stage='running' where id=?")
            .run(item.id);
      });
      if (now - Number(first.due) > 120000)
        throw new ApiError(409, "INTERRUPTED");
      const model = models.parse(this.e.get("model"));
      const { version } = this.e.profile();
      const extracted = this.db
        .prepare(
          "select content from memories where event=? and kind!='對話片段' and replaced is null",
        )
        .get(batch.at(-1)!.id);
      const turn = makeTurn(
        this.e,
        batch.map((x) => x.content),
        extracted ? String(extracted.content) : undefined,
        now,
      );
      const mode = String(
        this.db
          .prepare("select medium from messages where id=?")
          .get(batch.at(-1)!.id)!.medium,
      );
      turn.medium = mode;
      turn.canSearch = mode === "text" && this.autoDiscovery;
      if (mode === "voice" || mode === "call") turn.allowLater = false;
      turn.images = [];
      for (const row of batch) {
        const photo = this.db
          .prepare("select bytes from attachments where id=? and vision=1")
          .get(row.id);
        if (photo && model === "deepseek-flash")
          turn.images.push(
            Buffer.from(photo.bytes as Uint8Array).toString("base64"),
          );
      }
      const lookup = this.db
        .prepare("select lookup from messages where id=?")
        .get(batch.at(-1)!.id)?.lookup;
      if (lookup) {
        turn.allowLater = false;
        const request = String(lookup).startsWith('{"query":')
          ? JSON.parse(String(lookup))
          : { query: String(lookup), source: "wiki" };
        turn.article = await discover(
          this.provider,
          request.query,
          request.source,
        );
        if (!turn.article) {
          this.e.atomic(() => {
            this.e.bilingual({
              ja: "うーん、今はちゃんと確かめられる記事が見つからなかった。",
              zh: "唔……暫時搵唔到可以確認嘅條目。",
            });
            this.db.exec("update inbox set stage='done' where stage='running'");
          });
          return;
        }
      }
      const start = performance.now();
      let { output, hkd, inputChars, elapsed } = await this.gateway.compose(
        model,
        turn,
      );
      if (turn.canSearch && !turn.article) {
        const request = proposal.safeParse(output.search);
        if (request.success) {
          turn.article = await discover(
            this.provider,
            request.data.query,
            request.data.source,
          );
          if (turn.article) {
            const informed = await this.gateway.compose(model, turn);
            output = informed.output;
            hkd += informed.hkd;
            inputChars += informed.inputChars;
            elapsed += informed.elapsed;
          }
        }
      }
      const finished = now + Math.round(performance.now() - start);
      this.e.atomic(() => {
        const newer = this.waiting;
        const quiet = isQuiet(turn.texts.join(" "));
        const unique = output.messages.filter(
          (m, i, a) => a.findIndex((x) => x.ja === m.ja) === i,
        );
        const spoken = mode === "voice" || mode === "call";
        const firstReply = this.e.bilingual(
          spoken
            ? {
                ja: unique.map((x) => x.ja).join(" "),
                zh: unique.map((x) => x.zh).join(" "),
              }
            : unique[0],
        );
        if (turn.article) this.attach(firstReply.id, turn.article);
        if (spoken)
          this.db
            .prepare("update messages set medium=? where id=?")
            .run(mode, firstReply.id);
        this.db
          .prepare(
            "insert into usage(event,model,version,inputChars,outputChars,elapsed,hkd,created) values(?,?,?,?,?,?,?,?)",
          )
          .run(
            firstReply.id,
            model,
            version,
            inputChars,
            JSON.stringify(output).length,
            elapsed,
            hkd,
            finished,
          );
        this.db.exec("update inbox set stage='done' where stage='running'");
        if (newer || quiet || spoken) return;
        let due = finished;
        for (const m of unique.slice(1)) {
          due += Math.min(3400, 1050 + m.ja.length * 48);
          this.db
            .prepare("insert into outbox(due,ja,zh) values(?,?,?)")
            .run(due, m.ja, m.zh);
        }
        const topic = proposal.safeParse(output.search);
        if (
          turn.canSearch &&
          !turn.article &&
          this.autoDiscovery &&
          this.typingUntil <= finished &&
          this.e.get("followups") !== "off" &&
          topic.success
        ) {
          this.db
            .prepare(
              "insert into outbox(due,ja,zh,later,topic)values(?,'','',1,?)",
            )
            .run(due + 18000, JSON.stringify(topic.data));
          return;
        }
        if (
          this.typingUntil <= finished &&
          this.e.get("followups") !== "off" &&
          turn.allowLater &&
          output.later &&
          !unique.some((m) => m.ja === output.later?.ja)
        ) {
          this.db
            .prepare("insert into outbox(due,ja,zh,later) values(?,?,?,1)")
            .run(due + 60000, output.later.ja, output.later.zh);
        }
      });
    } catch (err) {
      this.db
        .prepare(
          "update inbox set stage='failed',error=? where stage='running'",
        )
        .run(err instanceof ApiError ? err.message : "SERVER_ERROR");
    } finally {
      this.processing = false;
    }
  }
}
